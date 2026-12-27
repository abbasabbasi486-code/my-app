import zlib from 'zlib';

export interface ZkBackupUser {
  userId: string;
  name: string;
}

export interface ZkBackupAttendance {
  userId: string;
  punchDate: string; // YYYY-MM-DD
  punchTime: string; // HH:MM:SS
  punchDatetime: string; // YYYY-MM-DD HH:MM:SS
  verifyType?: number;
  punchState?: number;
  workCode?: number;
  recoveredDeleted?: boolean;
}

export interface ZkBackupParseResult {
  deviceSerial: string;
  backupTimestamp: string;
  users: ZkBackupUser[];
  liveLogs: ZkBackupAttendance[];
  deletedLogs: ZkBackupAttendance[];
  totalAvailableLogs: number;
  liveMinDate: string;
  liveMaxDate: string;
  deletedMinDate: string;
  deletedMaxDate: string;
  freelistPages: number;
}

const ZK_BACKUP_MAGIC = Buffer.from('ZK format', 'ascii');
const GZIP_MAGIC = Buffer.from([0x1f, 0x8b, 0x08]);
const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'ascii');

export function isZkBackupBuffer(buf: Buffer): boolean {
  return buf.length >= 16 && buf.subarray(0, ZK_BACKUP_MAGIC.length).equals(ZK_BACKUP_MAGIC);
}

function readCleanAsciiZ(buf: Buffer, start: number, maxLen: number): string {
  const slice = buf.subarray(start, Math.min(buf.length, start + maxLen));
  const nul = slice.indexOf(0);
  const trimmed = nul >= 0 ? slice.subarray(0, nul) : slice;
  return trimmed.toString('utf8').replace(/[\u0000-\u001f]/g, '').trim();
}

function extractTarFile(tarBuf: Buffer, matchName: (name: string) => boolean): Buffer | null {
  let offset = 0;
  while (offset + 512 <= tarBuf.length) {
    const hdr = tarBuf.subarray(offset, offset + 512);
    if (hdr.every((b) => b === 0)) break;
    const name = readCleanAsciiZ(hdr, 0, 100);
    const sizeOctal = readCleanAsciiZ(hdr, 124, 12).replace(/[^0-7]/g, '');
    const size = sizeOctal ? parseInt(sizeOctal, 8) : 0;
    const typeFlag = hdr[156];
    const dataStart = offset + 512;
    const paddedSize = Math.ceil(size / 512) * 512;
    if (dataStart + size > tarBuf.length) break;
    if ((typeFlag === 0 || typeFlag === 0x30) && matchName(name)) {
      return tarBuf.subarray(dataStart, dataStart + size);
    }
    offset = dataStart + paddedSize;
  }
  return null;
}

function readVarint(buf: Buffer, pos: number): { value: number; next: number } | null {
  let value = 0;
  for (let i = 0; i < 9; i++) {
    if (pos >= buf.length) return null;
    const b = buf[pos++];
    if (i === 8) {
      value = value * 256 + b;
      return { value, next: pos };
    }
    value = value * 128 + (b & 0x7f);
    if ((b & 0x80) === 0) {
      return { value, next: pos };
    }
  }
  return null;
}

function serialTypeSize(st: number): number {
  if (st <= 4) return st;
  if (st === 5) return 6;
  if (st === 6 || st === 7) return 8;
  if (st === 8 || st === 9) return 0;
  if (st >= 12) return st % 2 === 0 ? (st - 12) / 2 : (st - 13) / 2;
  return 0;
}

function decodeSerialInt(st: number, data: Buffer): number {
  if (st === 0) return 0;
  if (st === 8) return 0;
  if (st === 9) return 1;
  if (st === 1) return data.readInt8(0);
  if (st === 2) return data.readInt16BE(0);
  if (st === 3) return (data[0] << 16) | (data[1] << 8) | data[2];
  if (st === 4) return data.readInt32BE(0);
  if (st === 5) return data.readIntBE(0, 6);
  if (st === 6) return Number(data.readBigInt64BE(0));
  return 0;
}

type SqlValue = number | string | null | Buffer;

function decodeSqliteRecord(payload: Buffer): SqlValue[] | null {
  const hdrLenV = readVarint(payload, 0);
  if (!hdrLenV || hdrLenV.value < 1 || hdrLenV.value > payload.length) return null;
  const hdrEnd = hdrLenV.value;
  let pos = hdrLenV.next;
  const serialTypes: number[] = [];
  while (pos < hdrEnd) {
    const stV = readVarint(payload, pos);
    if (!stV) return null;
    serialTypes.push(stV.value);
    pos = stV.next;
  }
  const values: SqlValue[] = [];
  let dataPos = hdrEnd;
  for (const st of serialTypes) {
    const sz = serialTypeSize(st);
    if (dataPos + sz > payload.length) return null;
    const slice = payload.subarray(dataPos, dataPos + sz);
    dataPos += sz;
    if (st === 0) {
      values.push(null);
    } else if ((st >= 1 && st <= 6) || st === 8 || st === 9) {
      values.push(decodeSerialInt(st, slice));
    } else if (st === 7) {
      values.push(slice.readDoubleBE(0));
    } else if (st >= 13 && st % 2 === 1) {
      values.push(slice.toString('utf8'));
    } else {
      values.push(slice);
    }
  }
  return values;
}

function getSqlitePageParams(db: Buffer): {
  pageSize: number;
  usableSize: number;
  freelistPages: number;
} {
  if (db.length < 100 || !db.subarray(0, SQLITE_MAGIC.length).equals(SQLITE_MAGIC)) {
    throw new Error('دیتابیس داخلی فایل بکاپ (ZKDB.db) معتبر نیست.');
  }
  const rawPageSize = db.readUInt16BE(16);
  const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
  const reserved = db[20];
  const usableSize = pageSize - reserved;
  const freelistPages = db.readUInt32BE(36);
  return { pageSize, usableSize, freelistPages };
}

function readCellPayload(
  db: Buffer,
  pageSize: number,
  usableSize: number,
  cellStart: number,
  payloadLen: number
): Buffer | null {
  const maxLocal = usableSize - 35;
  const minLocal = Math.floor(((usableSize - 12) * 32) / 255) - 23;
  let localLen = payloadLen;
  if (payloadLen > maxLocal) {
    const k = minLocal + ((payloadLen - minLocal) % (usableSize - 4));
    localLen = k <= maxLocal ? k : minLocal;
  }
  if (cellStart + localLen > db.length) return null;
  if (localLen === payloadLen) {
    return db.subarray(cellStart, cellStart + localLen);
  }
  const chunks: Buffer[] = [db.subarray(cellStart, cellStart + localLen)];
  let remaining = payloadLen - localLen;
  if (cellStart + localLen + 4 > db.length) return null;
  let nextOverflow = db.readUInt32BE(cellStart + localLen);
  let guard = 0;
  while (remaining > 0 && nextOverflow > 0 && guard++ < 4096) {
    const off = (nextOverflow - 1) * pageSize;
    if (off + usableSize > db.length) return null;
    nextOverflow = db.readUInt32BE(off);
    const take = Math.min(remaining, usableSize - 4);
    chunks.push(db.subarray(off + 4, off + 4 + take));
    remaining -= take;
  }
  return Buffer.concat(chunks);
}

function walkTableBTree(
  db: Buffer,
  pageSize: number,
  usableSize: number,
  rootPage: number,
  onRow: (rowId: number, values: SqlValue[]) => void
): void {
  const visited = new Set<number>();
  const stack = [rootPage];
  const totalPages = Math.floor(db.length / pageSize);

  while (stack.length > 0) {
    const pageNum = stack.pop()!;
    if (pageNum < 1 || pageNum > totalPages || visited.has(pageNum)) continue;
    visited.add(pageNum);

    const pageOff = (pageNum - 1) * pageSize;
    const hdrOff = pageNum === 1 ? 100 : 0;
    const pageType = db[pageOff + hdrOff];
    const cellCount = db.readUInt16BE(pageOff + hdrOff + 3);

    if (pageType === 0x05) {
      // Interior table B-tree page
      const rightMost = db.readUInt32BE(pageOff + hdrOff + 8);
      const ptrStart = pageOff + hdrOff + 12;
      const children: number[] = [];
      for (let i = 0; i < cellCount; i++) {
        if (ptrStart + (i + 1) * 2 > db.length) break;
        const cellRel = db.readUInt16BE(ptrStart + i * 2);
        const childOff = pageOff + cellRel;
        if (childOff + 4 <= db.length) {
          children.push(db.readUInt32BE(childOff));
        }
      }
      if (rightMost > 0) stack.push(rightMost);
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push(children[i]);
      }
    } else if (pageType === 0x0d) {
      // Leaf table B-tree page
      const ptrStart = pageOff + hdrOff + 8;
      for (let i = 0; i < cellCount; i++) {
        if (ptrStart + (i + 1) * 2 > db.length) break;
        const cellRel = db.readUInt16BE(ptrStart + i * 2);
        const cellOff = pageOff + cellRel;
        const payloadLenV = readVarint(db, cellOff);
        if (!payloadLenV) continue;
        const rowIdV = readVarint(db, payloadLenV.next);
        if (!rowIdV) continue;
        const payload = readCellPayload(db, pageSize, usableSize, rowIdV.next, payloadLenV.value);
        if (!payload) continue;
        const values = decodeSqliteRecord(payload);
        if (values) onRow(rowIdV.value, values);
      }
    }
  }
}

function normalizeIsoTimestamp(raw: string): {
  punchDate: string;
  punchTime: string;
  punchDatetime: string;
} | null {
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const [, yy, mm, dd, hh, mi, ss] = m;
  const y = Number(yy);
  const mo = Number(mm);
  const d = Number(dd);
  const h = Number(hh);
  const min = Number(mi);
  const s = Number(ss);
  if (y < 2000 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (h > 23 || min > 59 || s > 59) return null;
  const punchDate = `${yy}-${mm}-${dd}`;
  const punchTime = `${hh}:${mi}:${ss}`;
  return { punchDate, punchTime, punchDatetime: `${punchDate} ${punchTime}` };
}

function scanDeletedAttLogRecords(
  db: Buffer,
  pageSize: number,
  knownPins: Set<string>,
  opTimestamps: Set<string>,
  liveKeys: Set<string>
): ZkBackupAttendance[] {
  const found = new Map<string, ZkBackupAttendance>();
  const totalPages = Math.floor(db.length / pageSize);

  for (let pg = 0; pg < totalPages; pg++) {
    const page = db.subarray(pg * pageSize, (pg + 1) * pageSize);
    let idx = 0;
    while (idx < page.length) {
      const hit = page.indexOf(0x33, idx); // serial type 51 = 19-char ASCII timestamp
      if (hit === -1) break;
      idx = hit + 1;

      for (const back of [4, 5]) {
        const stOff = hit - back;
        if (stOff < 0 || stOff >= page.length) continue;
        const hdrLenV = readVarint(page, stOff);
        if (!hdrLenV || hdrLenV.value < 11 || hdrLenV.value > 30) continue;
        const hdrEnd = stOff + hdrLenV.value;
        if (hdrEnd > page.length) continue;

        let p = hdrLenV.next;
        const serials: number[] = [];
        let ok = true;
        while (p < hdrEnd) {
          const stV = readVarint(page, p);
          if (!stV) {
            ok = false;
            break;
          }
          serials.push(stV.value);
          p = stV.next;
        }
        if (!ok || serials.length !== 11) continue;
        if (serials[0] !== 0 || serials[3] !== 51) continue;
        if (serials[1] < 13 || serials[1] % 2 === 0) continue;
        const pinLen = (serials[1] - 13) / 2;
        if (pinLen < 1 || pinLen > 16) continue;
        if (![0, 1, 2, 3, 4, 8, 9].includes(serials[2])) continue;

        let dataPos = hdrEnd;
        const slices: Buffer[] = [];
        for (const st of serials) {
          const sz = serialTypeSize(st);
          if (dataPos + sz > page.length) {
            ok = false;
            break;
          }
          slices.push(page.subarray(dataPos, dataPos + sz));
          dataPos += sz;
        }
        if (!ok) continue;

        const pin = slices[1].toString('ascii').trim();
        if (!/^[A-Za-z0-9_-]+$/.test(pin)) continue;
        if (knownPins.size > 0 && !knownPins.has(pin)) continue;

        const rawTs = slices[3].toString('ascii');
        if (opTimestamps.has(rawTs)) continue;
        const norm = normalizeIsoTimestamp(rawTs);
        if (!norm) continue;

        const key = `${pin}|${norm.punchDatetime}`;
        if (liveKeys.has(key) || found.has(key)) continue;

        const verifyType = decodeSerialInt(serials[2], slices[2]);
        const rawState =
          serials[4] !== 0 && serials[4] !== 7 && (serials[4] <= 6 || serials[4] === 8 || serials[4] === 9)
            ? decodeSerialInt(serials[4], slices[4])
            : undefined;
        const punchState =
          rawState !== undefined && Number.isFinite(rawState) && rawState >= 0 && rawState !== 255 && rawState <= 63
            ? rawState
            : undefined;
        const rawWorkCode =
          serials[5] !== 0 && (serials[5] <= 6 || serials[5] === 8 || serials[5] === 9)
            ? decodeSerialInt(serials[5], slices[5])
            : undefined;
        const workCode =
          rawWorkCode !== undefined && Number.isFinite(rawWorkCode) && rawWorkCode > 0
            ? rawWorkCode
            : undefined;

        found.set(key, {
          userId: pin,
          ...norm,
          verifyType,
          punchState,
          workCode,
          recoveredDeleted: true,
        });
      }
    }
  }

  return Array.from(found.values()).sort((a, b) =>
    a.punchDatetime.localeCompare(b.punchDatetime)
  );
}

/**
 * Parses a ZKTeco ST-Face 130 `backupdata.dat` file (ZK format 1.0.0.0 header + gzip + tar + ZKDB.db)
 * with zero native dependencies so it works identically on Windows, Linux, and macOS.
 */
export function parseZkBackupFile(backupBuf: Buffer): ZkBackupParseResult {
  if (!isZkBackupBuffer(backupBuf)) {
    throw new Error('فرمت فایل بکاپ دستگاه معتبر نیست (باید با ZK format شروع شود).');
  }

  const deviceSerial = readCleanAsciiZ(backupBuf, 32, 32);
  const backupTimestamp = readCleanAsciiZ(backupBuf, 160, 32);

  const gzipOff = backupBuf.indexOf(GZIP_MAGIC, 256);
  if (gzipOff === -1) {
    throw new Error('محتوای فشرده gzip داخل فایل بکاپ یافت نشد یا فایل رمزگذاری شده است.');
  }

  let tarBuf: Buffer;
  try {
    tarBuf = zlib.gunzipSync(backupBuf.subarray(gzipOff));
  } catch {
    throw new Error('بازکردن آرشیو فشرده فایل بکاپ ناموفق بود (ممکن است فایل ناقص یا رمزگذاری شده باشد).');
  }

  const dbBuf = extractTarFile(tarBuf, (name) => name.toLowerCase().endsWith('zkdb.db'));
  if (!dbBuf) {
    throw new Error('فایل پایگاه داده ZKDB.db داخل این بکاپ یافت نشد.');
  }

  const { pageSize, usableSize, freelistPages } = getSqlitePageParams(dbBuf);
  const tableRoots = new Map<string, number>();

  walkTableBTree(dbBuf, pageSize, usableSize, 1, (_rowId, vals) => {
    const type = vals[0];
    const name = vals[1];
    const rootPage = vals[3];
    if (type === 'table' && typeof name === 'string' && typeof rootPage === 'number' && rootPage > 0) {
      tableRoots.set(name.toUpperCase(), rootPage);
    }
  });

  const users: ZkBackupUser[] = [];
  const knownPins = new Set<string>();
  const userRoot = tableRoots.get('USER_INFO');
  if (userRoot) {
    walkTableBTree(dbBuf, pageSize, usableSize, userRoot, (_rowId, vals) => {
      const pin = typeof vals[1] === 'string' ? vals[1].trim() : vals[1] != null ? String(vals[1]).trim() : '';
      if (!pin || knownPins.has(pin)) return;
      knownPins.add(pin);
      const rawName = typeof vals[3] === 'string' ? vals[3].trim() : '';
      users.push({
        userId: pin,
        name: rawName || `پرسنل ${pin}`,
      });
    });
  }

  const opTimestamps = new Set<string>();
  const opRoot = tableRoots.get('OP_LOGS');
  if (opRoot) {
    walkTableBTree(dbBuf, pageSize, usableSize, opRoot, (_rowId, vals) => {
      if (typeof vals[3] === 'string') opTimestamps.add(vals[3].trim());
    });
  }

  const liveLogs: ZkBackupAttendance[] = [];
  const liveKeys = new Set<string>();
  const attRoot = tableRoots.get('ATT_LOG');
  if (attRoot) {
    walkTableBTree(dbBuf, pageSize, usableSize, attRoot, (_rowId, vals) => {
      const pin = typeof vals[1] === 'string' ? vals[1].trim() : vals[1] != null ? String(vals[1]).trim() : '';
      const verifyType = typeof vals[2] === 'number' ? vals[2] : undefined;
      const rawTs = typeof vals[3] === 'string' ? vals[3].trim() : '';
      const punchState =
        typeof vals[4] === 'number' && Number.isFinite(vals[4]) && vals[4] >= 0 && vals[4] !== 255 && vals[4] <= 63
          ? vals[4]
          : undefined;
      const workCode =
        typeof vals[5] === 'number' && Number.isFinite(vals[5]) && vals[5] > 0
          ? vals[5]
          : undefined;
      const norm = normalizeIsoTimestamp(rawTs);
      if (!pin || !norm) return;
      const key = `${pin}|${norm.punchDatetime}`;
      if (liveKeys.has(key)) return;
      liveKeys.add(key);
      liveLogs.push({ userId: pin, ...norm, verifyType, punchState, workCode });
    });
  }

  liveLogs.sort((a, b) => a.punchDatetime.localeCompare(b.punchDatetime));

  const deletedLogs = scanDeletedAttLogRecords(dbBuf, pageSize, knownPins, opTimestamps, liveKeys);

  const liveDates = liveLogs.map((l) => l.punchDate).sort();
  const delDates = deletedLogs.map((l) => l.punchDate).sort();

  return {
    deviceSerial,
    backupTimestamp,
    users,
    liveLogs,
    deletedLogs,
    totalAvailableLogs: liveLogs.length + deletedLogs.length,
    liveMinDate: liveDates[0] || '',
    liveMaxDate: liveDates[liveDates.length - 1] || '',
    deletedMinDate: delDates[0] || '',
    deletedMaxDate: delDates[delDates.length - 1] || '',
    freelistPages,
  };
}
