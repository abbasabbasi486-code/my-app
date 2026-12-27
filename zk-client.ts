import dgram from 'dgram';
import net from 'net';

/**
 * Pure TypeScript, zero-dependency ZKTeco / ST-Face 130 read-only client.
 * Byte-accurate TCP stream reassembly (supports both framed CMD_DATA packets and
 * unframed raw continuation streams after CMD_PREPARE_DATA), pyzk/zklib compatible
 * CMD_PREPARE_BUFFER (1503) chunk reads, legacy RRQ fallback, CMD_GET_FREE_SIZES
 * ground-truth verification, CMD_REFRESHDATA cache flush, and multi-pass TCP + UDP
 * recovery. Never clears or deletes any data on the device.
 */

const USHRT_MAX = 65535;
const TCP_HEADER = Buffer.from([0x50, 0x50, 0x82, 0x7d]);
const VL_RECORD_MARKER = Buffer.from([0xff, 0x32, 0x35, 0x35, 0x00, 0x00, 0x00, 0x00, 0x00]);

const CMD_CONNECT = 1000;
const CMD_EXIT = 1001;
const CMD_ENABLEDEVICE = 1002;
const CMD_DISABLEDEVICE = 1003;
const CMD_GET_FREE_SIZES = 50;
const CMD_GET_TIME = 201;
const CMD_REFRESHDATA = 1013;
const CMD_AUTH = 1102;
const CMD_PREPARE_DATA = 1500;
const CMD_DATA = 1501;
const CMD_FREE_DATA = 1502;
const CMD_PREPARE_BUFFER = 1503;
const CMD_READ_BUFFER = 1504;
const CMD_USERTEMP_RRQ = 9;
const CMD_ATTLOG_RRQ = 13;

const CMD_ACK_OK = 2000;
const CMD_ACK_UNAUTH = 2005;

const FCT_USER = 5;
const FCT_ATTLOG = 1;
const TCP_CHUNK_SIZE = 16384;
const UDP_CHUNK_SIZE = 8192;
const CHUNK_SIZE_LADDER = [16384, 8192, 4096, 2048, 1024, 512];
const MAX_STALE_SKIPS = 24;
const MAX_OFFSET_RETRIES = 2;
const MAX_PREP_SIZE = 128 * 1024 * 1024;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function stepDownChunkSize(current: number): number {
  const next = CHUNK_SIZE_LADDER.find((sz) => sz < current);
  return next ?? CHUNK_SIZE_LADDER[CHUNK_SIZE_LADDER.length - 1];
}

export interface ZkUser {
  userId: string;
  name: string;
}

export interface ZkAttendance {
  userId: string;
  punchDate: string; // YYYY-MM-DD
  punchTime: string; // HH:MM:SS
  punchDatetime: string; // YYYY-MM-DD HH:MM:SS
  verifyType?: number;
  punchState?: number; // 0=in, 1=out, 2=leave out, 3=leave in, 4=mission out, 5=mission in
  workCode?: number;
}

export interface ZkReadResult {
  data: Buffer;
  expectedBytes: number;
  truncated: boolean;
  method: 'buffer' | 'rrq' | 'none';
}

export interface ZkSyncResult {
  protocol: 'TCP' | 'UDP';
  users: ZkUser[];
  logs: ZkAttendance[];
  userBytes: number;
  expectedUserBytes: number;
  userTruncated: boolean;
  attBytes: number;
  expectedAttBytes: number;
  attTruncated: boolean;
  attMethod: 'buffer' | 'rrq' | 'none';
  attRecordSize: 40 | 16 | 8 | 0;
  /** Ground-truth counters reported by CMD_GET_FREE_SIZES (0 when unsupported) */
  deviceUsers: number;
  deviceRecords: number;
  /** Device clock offset in seconds relative to this computer (positive = device ahead) */
  deviceClockOffsetSec?: number;
  /** Received body byte length after removing the 4-byte inner size header */
  attBodyBytes: number;
}

export function computeZkChecksum(buf: Buffer): number {
  let chksum = 0;
  let i = 0;
  while (i + 1 < buf.length) {
    chksum += buf.readUInt16LE(i);
    if (chksum > USHRT_MAX) chksum -= USHRT_MAX;
    i += 2;
  }
  if (i < buf.length) {
    chksum += buf[i];
    if (chksum > USHRT_MAX) chksum -= USHRT_MAX;
  }
  while (chksum > USHRT_MAX) chksum -= USHRT_MAX;
  return (~chksum) & USHRT_MAX;
}

/**
 * Exact pyzk struct.pack('<bhii', 1, command, fct, ext) = 11 bytes.
 */
export function buildPrepareBufferPayload(commandId: number, fct = 0, ext = 0): Buffer {
  const prep = Buffer.alloc(11);
  prep.writeInt8(1, 0);
  prep.writeInt16LE(commandId, 1);
  prep.writeInt32LE(fct, 3);
  prep.writeInt32LE(ext, 7);
  return prep;
}

export function makeCommKey(key: number, sessionId: number, ticks = 50): Buffer {
  let k = 0;
  const cleanKey = key >>> 0;
  for (let i = 0; i < 32; i++) {
    if (cleanKey & (1 << i)) k = ((k << 1) | 1) >>> 0;
    else k = (k << 1) >>> 0;
  }
  k = (k + (sessionId >>> 0)) >>> 0;

  const b = Buffer.alloc(4);
  b.writeUInt32LE(k, 0);
  b[0] ^= 0x5a;
  b[1] ^= 0x4b;
  b[2] ^= 0x53;
  b[3] ^= 0x4f;

  const w0 = b.readUInt16LE(0);
  const w1 = b.readUInt16LE(2);
  b.writeUInt16LE(w1, 0);
  b.writeUInt16LE(w0, 2);

  const B = ticks & 0xff;
  return Buffer.from([b[0] ^ B, b[1] ^ B, B, b[3] ^ B]);
}

function buildZkPacket(
  command: number,
  sessionId: number,
  replyId: number,
  payload: Buffer = Buffer.alloc(0)
): Buffer {
  const buf = Buffer.alloc(8 + payload.length);
  buf.writeUInt16LE(command & USHRT_MAX, 0);
  buf.writeUInt16LE(0, 2);
  buf.writeUInt16LE(sessionId & USHRT_MAX, 4);
  buf.writeUInt16LE(replyId & USHRT_MAX, 6);
  if (payload.length > 0) payload.copy(buf, 8);
  buf.writeUInt16LE(computeZkChecksum(buf), 2);
  return buf;
}

function wrapTcpPacket(zkPacket: Buffer): Buffer {
  const frame = Buffer.alloc(8 + zkPacket.length);
  TCP_HEADER.copy(frame, 0);
  frame.writeUInt32LE(zkPacket.length, 4);
  zkPacket.copy(frame, 8);
  return frame;
}

interface ZkResponse {
  command: number;
  sessionId: number;
  replyId: number;
  data: Buffer;
}

function parseZkPacket(packet: Buffer): ZkResponse {
  return {
    command: packet.readUInt16LE(0),
    sessionId: packet.readUInt16LE(4),
    replyId: packet.readUInt16LE(6),
    data: packet.subarray(8),
  };
}

export function decodeZkTime(t: number): {
  punchDate: string;
  punchTime: string;
  punchDatetime: string;
} | null {
  if (!Number.isFinite(t) || t <= 0) return null;
  let rem = t >>> 0;
  const second = rem % 60;
  rem = Math.floor(rem / 60);
  const minute = rem % 60;
  rem = Math.floor(rem / 60);
  const hour = rem % 24;
  rem = Math.floor(rem / 24);
  const day = (rem % 31) + 1;
  rem = Math.floor(rem / 31);
  const month = (rem % 12) + 1;
  rem = Math.floor(rem / 12);
  const year = rem + 2000;

  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const punchDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const punchTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  return { punchDate, punchTime, punchDatetime: `${punchDate} ${punchTime}` };
}

function isPlausibleAttendanceDate(punchDate: string): boolean {
  const year = Number(punchDate.slice(0, 4));
  const maxYear = new Date().getFullYear() + 2;
  return year >= 2015 && year <= maxYear;
}

function readCleanText(buf: Buffer, start: number, len: number): string {
  if (start >= buf.length) return '';
  const slice = buf.subarray(start, Math.min(buf.length, start + len));
  if (slice.length >= 4 && slice[0] !== 0 && slice[1] === 0 && slice[3] === 0) {
    let end = 0;
    while (end + 1 < slice.length && !(slice[end] === 0 && slice[end + 1] === 0)) end += 2;
    return slice
      .subarray(0, end)
      .toString('utf16le')
      .replace(/[\u0000-\u001f\ufffd]/g, '')
      .trim();
  }
  const nul = slice.indexOf(0);
  const trimmed = nul >= 0 ? slice.subarray(0, nul) : slice;
  let text = trimmed.toString('utf8');
  if (text.includes('\ufffd')) {
    text = trimmed.toString('latin1');
  }
  return text.replace(/[\u0000-\u001f\u007f\ufffd]/g, '').trim();
}

function cleanPunchState(raw: number): number | undefined {
  if (!Number.isFinite(raw) || raw < 0 || raw === 255 || raw > 63) return undefined;
  return raw;
}

function cleanVerifyType(raw: number): number | undefined {
  if (!Number.isFinite(raw) || raw < 0 || raw === 255 || raw > 63) return undefined;
  return raw;
}

function extractBody(
  rawPayload: Buffer,
  recordSizes: number[],
  expectedRecords = 0
): Buffer {
  if (rawPayload.length < 4) return rawPayload.length > 0 ? rawPayload : Buffer.alloc(0);
  const headerSize = rawPayload.readUInt32LE(0);
  const remaining = rawPayload.length - 4;

  const bodyMatchesExpected = (len: number): boolean => {
    if (expectedRecords <= 0) return false;
    const avgStride = len / expectedRecords;
    return recordSizes.some((sz) => {
      if (sz === 40) {
        return Math.abs(avgStride - 40) <= 0.5 || Math.abs(avgStride - Math.round(avgStride)) < 0.05;
      }
      return len % sz === 0 && Math.abs(len / sz - expectedRecords) <= 1;
    });
  };

  if (headerSize > 0 && headerSize <= remaining) {
    const candidate = rawPayload.subarray(4, 4 + headerSize);
    if (recordSizes.some((sz) => headerSize % sz === 0) || bodyMatchesExpected(candidate.length)) {
      return candidate;
    }
    if (expectedRecords > 0 && remaining > headerSize && bodyMatchesExpected(remaining)) {
      return rawPayload.subarray(4);
    }
    return candidate;
  }

  if (expectedRecords > 0 && bodyMatchesExpected(remaining)) {
    return rawPayload.subarray(4);
  }
  if (
    recordSizes.some((sz) => remaining % sz === 0) &&
    !recordSizes.some((sz) => rawPayload.length % sz === 0)
  ) {
    return rawPayload.subarray(4);
  }
  if (recordSizes.some((sz) => rawPayload.length % sz === 0)) {
    return rawPayload;
  }
  return remaining > 0 ? rawPayload.subarray(4) : Buffer.alloc(0);
}

function parseUsersWithSize(
  body: Buffer,
  size: 72 | 28 | 120
): { users: ZkUser[]; uidMap: Map<number, string>; validCount: number } {
  const uidMap = new Map<number, string>();
  const users: ZkUser[] = [];
  const seen = new Set<string>();
  let validCount = 0;

  const pushUser = (uid: number, userId: string, name: string) => {
    const cleanId = userId.trim();
    if (!cleanId || !/^[A-Za-z0-9_-]+$/.test(cleanId)) return;
    validCount++;
    uidMap.set(uid, cleanId);
    if (seen.has(cleanId)) return;
    seen.add(cleanId);
    users.push({ userId: cleanId, name: name.trim() || `پرسنل ${cleanId}` });
  };

  const count = Math.floor(body.length / size);
  for (let idx = 0; idx < count; idx++) {
    const rec = body.subarray(idx * size, (idx + 1) * size);
    if (size === 72) {
      const uid = rec.readUInt16LE(0);
      const name = readCleanText(rec, 11, 24);
      const rawUserId = readCleanText(rec, 48, 24);
      const userId = rawUserId || (uid > 0 ? String(uid) : '');
      if (uid === 0 && !rawUserId && !name) continue;
      pushUser(uid, userId, name);
    } else if (size === 120) {
      const uid = rec.readUInt16LE(0);
      const firstName = readCleanText(rec, 35, 24);
      const lastName = readCleanText(rec, 59, 24);
      const name = `${firstName} ${lastName}`.trim();
      const rawUserId = readCleanText(rec, 96, 24);
      const userId = rawUserId || (uid > 0 ? String(uid) : '');
      if (uid === 0 && !userId && !name) continue;
      pushUser(uid, userId, name);
    } else {
      const uid = rec.readUInt16LE(0);
      const name = readCleanText(rec, 8, 8);
      const numericId = rec.readUInt32LE(24);
      const userId = numericId > 0 ? String(numericId) : uid > 0 ? String(uid) : '';
      if (uid === 0 && numericId === 0 && !name) continue;
      pushUser(uid, userId, name);
    }
  }

  return { users, uidMap, validCount };
}

export function parseZkUsers(
  rawPayload: Buffer,
  expectedUsers = 0
): { users: ZkUser[]; uidMap: Map<number, string> } {
  const body = extractBody(rawPayload, [72, 28, 120], expectedUsers);
  if (body.length < 28) return { users: [], uidMap: new Map() };

  if (expectedUsers > 0) {
    const exactSize = body.length / expectedUsers;
    if (Number.isInteger(exactSize) && (exactSize === 72 || exactSize === 28 || exactSize === 120)) {
      const r = parseUsersWithSize(body, exactSize);
      if (r.validCount > 0) return { users: r.users, uidMap: r.uidMap };
    }
  }

  const candidates: Array<72 | 28 | 120> = [];
  if (body.length % 72 === 0) candidates.push(72);
  if (body.length % 28 === 0) candidates.push(28);
  if (body.length % 120 === 0) candidates.push(120);

  let bestResult: { users: ZkUser[]; uidMap: Map<number, string>; validCount: number } | null = null;
  let bestScore = -1;

  const consider = (size: 72 | 28 | 120) => {
    const r = parseUsersWithSize(body, size);
    let realNames = 0;
    for (const u of r.users) {
      if (!u.name.startsWith('پرسنل ')) realNames++;
    }
    const score = r.validCount + realNames * 2;
    if (score > bestScore) {
      bestScore = score;
      bestResult = r;
    }
  };

  for (const sz of candidates) consider(sz);
  if (!bestResult || bestScore <= 0) {
    consider(72);
    consider(28);
  }

  const chosen = bestResult as { users: ZkUser[]; uidMap: Map<number, string> } | null;
  return chosen
    ? { users: chosen.users, uidMap: chosen.uidMap }
    : { users: [], uidMap: new Map() };
}

interface AttCandidate {
  logs: ZkAttendance[];
  recordSize: 40 | 16 | 8;
  stride: number;
  validRatio: number;
  plausibility: number;
}

function parseAttRecordsWithStride(
  body: Buffer,
  recSize: 40 | 16 | 8,
  stride: number,
  uidToUserId?: Map<number, string>,
  alt8Layout?: 'HBB4s' | 'HB4sB'
): AttCandidate {
  const logs: ZkAttendance[] = [];
  let pos = 0;
  let slots = 0;
  let plausibleMeta = 0;

  while (pos + recSize <= body.length) {
    if (
      pos + VL_RECORD_MARKER.length <= body.length &&
      body.subarray(pos, pos + VL_RECORD_MARKER.length).equals(VL_RECORD_MARKER)
    ) {
      pos += VL_RECORD_MARKER.length;
      if (pos + recSize > body.length) break;
    }

    const rec = body.subarray(pos, pos + recSize);
    slots++;
    if (recSize === 40) {
      const uid = rec.readUInt16LE(0);
      const rawUserId = readCleanText(rec, 2, 24);
      const userId = rawUserId || uidToUserId?.get(uid) || (uid > 0 ? String(uid) : '');
      const ts = decodeZkTime(rec.readUInt32LE(27));
      const punchState = cleanPunchState(rec[26]);
      const verifyType = cleanVerifyType(rec[31]);
      const rawWorkCode = rec.readUInt32LE(32);
      const workCode = rawWorkCode > 0 && rawWorkCode < 1000000 ? rawWorkCode : undefined;
      if (
        ts &&
        isPlausibleAttendanceDate(ts.punchDate) &&
        userId &&
        /^[A-Za-z0-9_-]+$/.test(userId)
      ) {
        logs.push({ userId, ...ts, verifyType, punchState, workCode });
      }
      if (punchState !== undefined && verifyType !== undefined) plausibleMeta++;
    } else if (recSize === 16) {
      const uid = rec.readUInt32LE(0);
      const ts = decodeZkTime(rec.readUInt32LE(4));
      const punchState = cleanPunchState(rec[8]);
      const verifyType = cleanVerifyType(rec[9]);
      const userId = uidToUserId?.get(uid) || (uid > 0 ? String(uid) : '');
      if (userId && ts && isPlausibleAttendanceDate(ts.punchDate)) {
        logs.push({ userId, ...ts, verifyType, punchState });
      }
      if (punchState !== undefined) plausibleMeta++;
    } else {
      const uid = rec.readUInt16LE(0);
      const layout = alt8Layout || 'HB4sB';
      const ts =
        layout === 'HB4sB'
          ? decodeZkTime(rec.readUInt32LE(3))
          : decodeZkTime(rec.readUInt32LE(4));
      const punchState = cleanPunchState(rec[2]);
      const verifyType = cleanVerifyType(layout === 'HB4sB' ? rec[7] : rec[3]);
      const userId = uidToUserId?.get(uid) || (uid > 0 ? String(uid) : '');
      if (userId && ts && isPlausibleAttendanceDate(ts.punchDate)) {
        logs.push({ userId, ...ts, verifyType, punchState });
      }
      if (punchState !== undefined) plausibleMeta++;
    }

    pos += stride;
  }

  return {
    logs,
    recordSize: recSize,
    stride,
    validRatio: slots > 0 ? logs.length / slots : 0,
    plausibility: slots > 0 ? plausibleMeta / slots : 0,
  };
}

function scoreAttCandidate(c: AttCandidate, expectedRecords: number, bodyLen: number): number {
  let score = c.validRatio * 100 + c.plausibility * 8;
  if (expectedRecords > 0) {
    const ratio = c.logs.length / expectedRecords;
    score += Math.min(1, ratio) * 25;
    if (c.logs.length > expectedRecords * 1.3) score -= 40;
  }
  if (c.stride !== c.recordSize) {
    const matchesCount =
      expectedRecords > 0 &&
      Math.abs(c.logs.length - expectedRecords) <= Math.max(2, expectedRecords * 0.02);
    const matchesBody =
      bodyLen % c.stride === 0 || Math.abs((bodyLen % c.stride) - c.stride) <= 9;
    if (!matchesCount && !matchesBody) score -= 15;
  }
  return score;
}

export function parseZkAttendanceDetailed(
  rawPayload: Buffer,
  uidToUserId?: Map<number, string>,
  expectedRecords = 0
): { logs: ZkAttendance[]; recordSize: 40 | 16 | 8 | 0 } {
  const body = extractBody(rawPayload, [40, 16, 8], expectedRecords);
  if (body.length < 8) return { logs: [], recordSize: 0 };

  const strideCandidates = new Set<number>([40]);
  if (expectedRecords > 0) {
    const avg = body.length / expectedRecords;
    const rounded = Math.round(avg);
    if (rounded > 40 && rounded <= 64) strideCandidates.add(rounded);
  }
  if (body.length % 49 === 0 || body.includes(VL_RECORD_MARKER)) {
    strideCandidates.add(49);
  }

  const candidates: AttCandidate[] = [];
  for (const st of strideCandidates) {
    candidates.push(parseAttRecordsWithStride(body, 40, st, uidToUserId));
  }
  if (body.length % 16 === 0 || (body.length % 40 !== 0 && body.length < 160)) {
    candidates.push(parseAttRecordsWithStride(body, 16, 16, uidToUserId));
  }
  if (body.length % 8 === 0 || (body.length % 40 !== 0 && body.length < 160)) {
    candidates.push(parseAttRecordsWithStride(body, 8, 8, uidToUserId, 'HB4sB'));
    candidates.push(parseAttRecordsWithStride(body, 8, 8, uidToUserId, 'HBB4s'));
  }

  let best: AttCandidate | null = null;
  let bestScore = -1;
  for (const c of candidates) {
    const s = scoreAttCandidate(c, expectedRecords, body.length);
    if (s > bestScore + 0.01) {
      bestScore = s;
      best = c;
    }
  }

  if (!best || best.logs.length === 0) {
    return { logs: [], recordSize: 0 };
  }
  return { logs: best.logs, recordSize: best.recordSize };
}

export function parseZkAttendance(
  rawPayload: Buffer,
  uidToUserId?: Map<number, string>
): ZkAttendance[] {
  return parseZkAttendanceDetailed(rawPayload, uidToUserId).logs;
}

function extractPrepareBufferSize(data: Buffer): number {
  if (data.length >= 5) {
    const v1 = data.readUInt32LE(1);
    if (v1 > 0 && v1 <= MAX_PREP_SIZE) return v1;
  }
  if (data.length >= 4) {
    const v0 = data.readUInt32LE(0);
    if (v0 >= 0 && v0 <= MAX_PREP_SIZE) return v0;
  }
  return 0;
}

interface Transport {
  sendCommand: (cmd: number, payload?: Buffer) => Promise<ZkResponse>;
  readLargeData: (
    commandId: number,
    fct: number,
    legacyPayload?: Buffer,
    expectedRecords?: number
  ) => Promise<ZkReadResult>;
  close: () => Promise<void>;
  getSessionId: () => number;
  sendRaw: (cmd: number, payload?: Buffer) => number;
  readFrameRaw: (ms: number) => Promise<ZkResponse>;
  isNextFramedPacket: (waitMs: number) => Promise<boolean>;
  readRawExact: (n: number, ms: number) => Promise<Buffer>;
  takeRawAvailable: () => Buffer;
}

function isBetterResult(candidate: ZkReadResult, current: ZkReadResult | null): boolean {
  if (!current) return true;
  if (!candidate.truncated && current.truncated) return true;
  if (candidate.truncated && !current.truncated) return false;
  if (candidate.data.length !== current.data.length) {
    return candidate.data.length > current.data.length;
  }
  return false;
}

function createSharedReadLargeData(
  t: Transport,
  options: { chunkSize: number; timeoutMs: number }
) {
  const { chunkSize, timeoutMs } = options;
  const chunkWaitMs = Math.max(1200, Math.min(timeoutMs, 8000));

  const sendAndWait = async (
    cmd: number,
    payload: Buffer = Buffer.alloc(0),
    ms = timeoutMs
  ): Promise<ZkResponse> => {
    const reqReplyId = t.sendRaw(cmd, payload);
    for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
      const resp = await t.readFrameRaw(ms);
      if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
        continue;
      }
      return resp;
    }
    throw new Error('پاسخ معتبری از دستگاه دریافت نشد.');
  };

  const drainTrailingAck = async (reqReplyId: number) => {
    for (let i = 0; i < 5; i++) {
      const isFrame = await t.isNextFramedPacket(i === 0 ? 60 : 30).catch(() => false);
      if (!isFrame) return;
      const resp = await t.readFrameRaw(i === 0 ? 120 : 60).catch(() => null);
      if (!resp) return;
      if (resp.command === CMD_ACK_OK) {
        if (resp.replyId === reqReplyId || i > 0) return;
      } else if (resp.command === CMD_DATA) {
        continue;
      } else {
        return;
      }
    }
  };

  const drainPendingFrames = async () => {
    while (await t.isNextFramedPacket(25).catch(() => false)) {
      await t.readFrameRaw(100).catch(() => null);
    }
  };

  const readChunkedStream = async (
    expectedSize: number,
    reqReplyId: number
  ): Promise<{ data: Buffer; gotAck: boolean; timedOut: boolean }> => {
    const chunks: Buffer[] = [];
    let received = 0;
    let gotAck = false;
    let staleSkips = 0;
    let timedOut = false;

    while (received < expectedSize) {
      const framed = await t.isNextFramedPacket(chunkWaitMs).catch(() => false);
      if (!framed) {
        // Raw unframed continuation bytes on the TCP byte stream
        const need = expectedSize - received;
        try {
          const raw = await t.readRawExact(need, chunkWaitMs);
          if (raw.length === 0) break;
          chunks.push(raw);
          received += raw.length;
          continue;
        } catch {
          const avail = t.takeRawAvailable();
          if (avail.length > 0) {
            chunks.push(avail);
            received += avail.length;
          } else {
            timedOut = true;
          }
          break;
        }
      }

      const resp = await t.readFrameRaw(chunkWaitMs).catch(() => null);
      if (!resp) {
        timedOut = true;
        break;
      }

      if (resp.command === CMD_DATA) {
        const need = expectedSize - received;
        if (resp.data.length === 0) break;
        const dataPart = resp.data.length > need ? resp.data.subarray(0, need) : resp.data;
        chunks.push(dataPart);
        received += dataPart.length;

        // Hybrid ZMM/VL framing: the CMD_DATA frame carries the first slice of the logical
        // chunk and the rest of this exact logical chunk arrives as raw unframed TCP bytes.
        if (received < expectedSize) {
          const nextIsFrame = await t.isNextFramedPacket(80).catch(() => false);
          if (!nextIsFrame) {
            const remain = expectedSize - received;
            try {
              const rawRest = await t.readRawExact(remain, chunkWaitMs);
              chunks.push(rawRest);
              received += rawRest.length;
            } catch {
              const avail = t.takeRawAvailable();
              if (avail.length > 0) {
                chunks.push(avail);
                received += avail.length;
              }
              timedOut = true;
              break;
            }
          }
        }
      } else if (resp.command === CMD_ACK_OK) {
        if (resp.replyId === reqReplyId) {
          gotAck = true;
          break;
        }
        staleSkips++;
        if (staleSkips > MAX_STALE_SKIPS) break;
      } else {
        break;
      }
    }
    return { data: Buffer.concat(chunks), gotAck, timedOut };
  };

  const readViaLegacyRrq = async (
    commandId: number,
    legacyPayload: Buffer
  ): Promise<ZkReadResult> => {
    const reqReplyId = t.sendRaw(commandId, legacyPayload);
    let rrqResp: ZkResponse | null = null;

    for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
      const resp = await t.readFrameRaw(timeoutMs).catch(() => null);
      if (!resp) break;
      if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
        continue;
      }
      rrqResp = resp;
      break;
    }

    if (!rrqResp) {
      return { data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: 'rrq' };
    }

    if (rrqResp.command === CMD_PREPARE_DATA && rrqResp.data.length >= 4) {
      const expected = rrqResp.data.readUInt32LE(0);
      const stream = await readChunkedStream(expected, reqReplyId);
      if (!stream.gotAck) {
        await drainTrailingAck(reqReplyId);
      }
      await sendAndWait(CMD_FREE_DATA, Buffer.alloc(0), Math.min(timeoutMs, 3000)).catch(() => null);
      await drainPendingFrames();
      return {
        data: stream.data,
        expectedBytes: expected,
        truncated: expected > 0 && stream.data.length < expected,
        method: 'rrq',
      };
    }

    if (rrqResp.command === CMD_DATA) {
      return {
        data: rrqResp.data,
        expectedBytes: rrqResp.data.length,
        truncated: false,
        method: 'rrq',
      };
    }

    return { data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: 'rrq' };
  };

  const readViaBuffer = async (commandId: number, fct: number): Promise<ZkReadResult | null> => {
    const prep = buildPrepareBufferPayload(commandId, fct, 0);
    await drainPendingFrames();
    const prepResp = await sendAndWait(CMD_PREPARE_BUFFER, prep, Math.min(timeoutMs, 12000)).catch(
      () => null
    );
    if (!prepResp) return null;

    if (prepResp.command === CMD_DATA) {
      return {
        data: prepResp.data,
        expectedBytes: prepResp.data.length,
        truncated: false,
        method: 'buffer',
      };
    }

    if (prepResp.command !== CMD_ACK_OK) {
      return null;
    }

    let totalSize = extractPrepareBufferSize(prepResp.data);
    if (totalSize === 0) {
      return { data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: 'buffer' };
    }

    const outChunks: Buffer[] = [];
    let start = 0;
    let retries = 0;
    let rePrepares = 0;
    let currentChunkSize = chunkSize;

    while (start < totalSize) {
      const wantData = Math.min(currentChunkSize, totalSize - start);
      const reqBuf = Buffer.alloc(8);
      reqBuf.writeInt32LE(start, 0);
      reqBuf.writeInt32LE(wantData, 4);

      const reqReplyId = t.sendRaw(CMD_READ_BUFFER, reqBuf);
      let firstResp: ZkResponse | null = null;

      for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
        const resp = await t.readFrameRaw(chunkWaitMs).catch(() => null);
        if (!resp) break;
        if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
          continue;
        }
        firstResp = resp;
        break;
      }

      if (firstResp && firstResp.command === CMD_ACK_OK) {
        const follow = await t
          .readFrameRaw(Math.min(chunkWaitMs, retries === 0 ? 250 : 180))
          .catch(() => null);
        if (follow && (follow.command === CMD_DATA || follow.command === CMD_PREPARE_DATA)) {
          firstResp = follow;
        }
      }

      if (firstResp && firstResp.command === CMD_DATA && firstResp.data.length > 0) {
        const piece = firstResp.data.subarray(0, wantData);
        outChunks.push(piece);
        start += piece.length;
        retries = 0;
        await drainTrailingAck(reqReplyId);
        continue;
      }

      if (firstResp && firstResp.command === CMD_PREPARE_DATA && firstResp.data.length >= 4) {
        const partSize = firstResp.data.readUInt32LE(0);
        if (partSize > 0 && partSize <= MAX_PREP_SIZE) {
          const stream = await readChunkedStream(partSize, reqReplyId);
          if (!stream.gotAck) {
            await drainTrailingAck(reqReplyId);
          }
          if (stream.data.length > 0) {
            const delta = stream.data.length - wantData;
            let kept: Buffer;
            if (delta > 0 && delta <= 16) {
              // Strip leading per-chunk metadata bytes when device returns chunkData + small header
              kept = stream.data.subarray(delta, delta + wantData);
            } else if (stream.data.length > wantData) {
              kept = stream.data.subarray(0, wantData);
            } else {
              const looksLikeOnlyHeader =
                stream.data.length <= 8 &&
                (stream.data.readUInt32LE(0) === partSize ||
                  stream.data.readUInt32LE(0) === totalSize) &&
                stream.data.length !== wantData;
              kept = looksLikeOnlyHeader ? Buffer.alloc(0) : stream.data;
            }
            if (kept.length > 0) {
              outChunks.push(kept);
              start += kept.length;
              retries = 0;
            } else {
              retries++;
            }
            if (stream.timedOut || stream.data.length < partSize || kept.length < wantData) {
              currentChunkSize = stepDownChunkSize(currentChunkSize);
            }
            continue;
          }
        }
      }

      retries++;
      if (retries > MAX_OFFSET_RETRIES) {
        if (rePrepares < 1) {
          rePrepares++;
          retries = 0;
          currentChunkSize = stepDownChunkSize(currentChunkSize);
          await sendAndWait(CMD_FREE_DATA, Buffer.alloc(0), Math.min(timeoutMs, 3000)).catch(() => null);
          await drainPendingFrames();
          await delay(120 * rePrepares);
          const rePrep = await sendAndWait(
            CMD_PREPARE_BUFFER,
            prep,
            Math.min(timeoutMs, 8000)
          ).catch(() => null);
          if (rePrep && rePrep.command === CMD_ACK_OK) {
            const newTotal = extractPrepareBufferSize(rePrep.data);
            if (newTotal >= totalSize) totalSize = newTotal;
            continue;
          }
        }
        break;
      }
      currentChunkSize = stepDownChunkSize(currentChunkSize);
      await delay(100 * Math.min(retries, 5));
    }

    await sendAndWait(CMD_FREE_DATA, Buffer.alloc(0), Math.min(timeoutMs, 3000)).catch(() => null);
    await drainPendingFrames();

    const data = Buffer.concat(outChunks);
    return {
      data,
      expectedBytes: totalSize,
      truncated: data.length < totalSize,
      method: 'buffer',
    };
  };

  const looksCompleteForRecords = (res: ZkReadResult, expectedRecords: number): boolean => {
    if (res.data.length === 0 || res.truncated) return false;
    if (expectedRecords <= 0) return true;
    const parsed = parseZkAttendanceDetailed(res.data, undefined, expectedRecords);
    return parsed.logs.length >= Math.max(expectedRecords - 5, Math.floor(expectedRecords * 0.95));
  };

  return async (
    commandId: number,
    fct: number,
    legacyPayload: Buffer = Buffer.alloc(0),
    expectedRecords = 0
  ): Promise<ZkReadResult> => {
    const bufResult = await readViaBuffer(commandId, fct);
    if (bufResult && looksCompleteForRecords(bufResult, expectedRecords)) {
      return bufResult;
    }

    const rrqResult = await readViaLegacyRrq(commandId, legacyPayload);
    if (looksCompleteForRecords(rrqResult, expectedRecords)) {
      return rrqResult;
    }

    // Newer ZMM/VL firmwares sometimes expose full logs under FCT_ATTLOG=1 instead of fct=0
    if (commandId === CMD_ATTLOG_RRQ && (fct === 0 || expectedRecords > 0)) {
      const altBuf = await readViaBuffer(CMD_ATTLOG_RRQ, FCT_ATTLOG).catch(() => null);
      if (altBuf && looksCompleteForRecords(altBuf, expectedRecords)) return altBuf;
      if (altBuf && altBuf.data.length > 0) {
        const pool = [bufResult, rrqResult, altBuf].filter(
          (x): x is ZkReadResult => Boolean(x && x.data.length > 0)
        );
        pool.sort((a, b) => {
          const aFull = looksCompleteForRecords(a, expectedRecords) ? 1 : 0;
          const bFull = looksCompleteForRecords(b, expectedRecords) ? 1 : 0;
          if (aFull !== bFull) return bFull - aFull;
          if (a.truncated !== b.truncated) return a.truncated ? 1 : -1;
          return b.data.length - a.data.length;
        });
        return pool[0];
      }
    }

    if (bufResult && bufResult.data.length > 0 && rrqResult.data.length > 0) {
      return isBetterResult(rrqResult, bufResult) ? rrqResult : bufResult;
    }
    if (rrqResult.data.length > 0) return rrqResult;
    if (bufResult && bufResult.data.length > 0) return bufResult;
    return {
      data: Buffer.alloc(0),
      expectedBytes: bufResult?.expectedBytes || rrqResult.expectedBytes || 0,
      truncated: Boolean(bufResult?.truncated || rrqResult.truncated),
      method: 'none',
    };
  };
}

function createTcpTransport(
  host: string,
  port: number,
  timeoutMs: number,
  chunkSize = TCP_CHUNK_SIZE
): Promise<Transport> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    socket.setNoDelay(true);
    socket.setKeepAlive(true, 10000);
    let sessionId = 0;
    let replyId = USHRT_MAX - 1;
    let rxBuf = Buffer.alloc(0);
    let closed = false;
    let fatalErr: Error | null = null;
    let waiters: Array<{
      target: number;
      resolve: () => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }> = [];

    const failAll = (err: Error) => {
      fatalErr = err;
      const pending = waiters;
      waiters = [];
      for (const w of pending) {
        clearTimeout(w.timer);
        w.reject(err);
      }
    };

    const waitForBytes = (n: number, ms: number): Promise<void> =>
      new Promise((res, rej) => {
        if (rxBuf.length >= n) {
          res();
          return;
        }
        if (fatalErr) {
          rej(fatalErr);
          return;
        }
        if (closed) {
          rej(new Error('اتصال TCP بسته شد.'));
          return;
        }
        const w = {
          target: n,
          resolve: res,
          reject: rej,
          timer: setTimeout(() => {
            waiters = waiters.filter((x) => x !== w);
            rej(new Error('زمان انتظار پاسخ از دستگاه به پایان رسید.'));
          }, ms),
        };
        waiters.push(w);
      });

    socket.on('data', (chunk) => {
      rxBuf = rxBuf.length > 0 ? Buffer.concat([rxBuf, chunk]) : Buffer.from(chunk);
      const pending = waiters;
      waiters = [];
      for (const w of pending) {
        if (rxBuf.length >= w.target) {
          clearTimeout(w.timer);
          w.resolve();
        } else {
          waiters.push(w);
        }
      }
    });

    socket.on('error', (err) => {
      closed = true;
      failAll(err);
    });

    socket.on('close', () => {
      closed = true;
      failAll(new Error('ارتباط با دستگاه قطع شد.'));
    });

    const connectTimer = setTimeout(() => {
      closed = true;
      socket.destroy();
      reject(new Error(`اتصال به ${host}:${port} با خطای timeout مواجه شد.`));
    }, timeoutMs);

    socket.connect(port, host, () => {
      clearTimeout(connectTimer);

      const sendRaw = (cmd: number, payload: Buffer = Buffer.alloc(0)): number => {
        replyId = (replyId + 1) % USHRT_MAX;
        socket.write(wrapTcpPacket(buildZkPacket(cmd, sessionId, replyId, payload)));
        return replyId;
      };

      const readFrameRaw = async (ms: number): Promise<ZkResponse> => {
        let guard = 0;
        while (guard++ < 4096) {
          await waitForBytes(8, ms);
          if (!rxBuf.subarray(0, 4).equals(TCP_HEADER)) {
            const idx = rxBuf.indexOf(TCP_HEADER);
            if (idx < 0) {
              if (rxBuf.length > 16 * 1024 * 1024) rxBuf = rxBuf.subarray(-8);
              await waitForBytes(8, ms);
              continue;
            }
            rxBuf = rxBuf.subarray(idx);
            await waitForBytes(8, ms);
          }
          const len = rxBuf.readUInt32LE(4);
          if (len < 8 || len > 64 * 1024 * 1024) {
            rxBuf = rxBuf.subarray(1);
            continue;
          }
          await waitForBytes(8 + len, ms);
          const packet = rxBuf.subarray(8, 8 + len);
          rxBuf = rxBuf.subarray(8 + len);
          return parseZkPacket(packet);
        }
        throw new Error('ساختار بسته TCP دستگاه معتبر نیست.');
      };

      const syncLooksLikeFrame = (): boolean => {
        if (rxBuf.length < 16) return false;
        if (!rxBuf.subarray(0, 4).equals(TCP_HEADER)) return false;
        const len = rxBuf.readUInt32LE(4);
        if (len < 8 || len > 32 * 1024 * 1024) return false;
        const cmd = rxBuf.readUInt16LE(8);
        return (
          cmd === CMD_DATA ||
          cmd === CMD_PREPARE_DATA ||
          cmd === CMD_ACK_OK ||
          cmd === 2001 ||
          cmd === CMD_CONNECT
        );
      };

      const couldBePartialHeaderPrefix = (): boolean => {
        const cmpLen = Math.min(rxBuf.length, 4);
        for (let i = 0; i < cmpLen; i++) {
          if (rxBuf[i] !== TCP_HEADER[i]) return false;
        }
        return rxBuf.length < 16;
      };

      const isNextFramedPacket = async (waitMs: number): Promise<boolean> => {
        if (syncLooksLikeFrame()) return true;
        // Never misclassify a temporarily split TCP frame header as raw data bytes.
        if (rxBuf.length === 0 || couldBePartialHeaderPrefix()) {
          try {
            await waitForBytes(16, waitMs);
          } catch {
            // fall through to check whatever arrived
          }
        }
        return syncLooksLikeFrame();
      };

      const readRawExact = async (n: number, ms: number): Promise<Buffer> => {
        await waitForBytes(n, ms);
        const out = Buffer.from(rxBuf.subarray(0, n));
        rxBuf = rxBuf.subarray(n);
        return out;
      };

      const takeRawAvailable = (): Buffer => {
        const out = rxBuf;
        rxBuf = Buffer.alloc(0);
        return out;
      };

      const sendCommand = async (
        cmd: number,
        payload: Buffer = Buffer.alloc(0)
      ): Promise<ZkResponse> => {
        if (cmd !== CMD_CONNECT && cmd !== CMD_READ_BUFFER && cmd !== CMD_FREE_DATA) {
          while (await isNextFramedPacket(15).catch(() => false)) {
            await readFrameRaw(60).catch(() => null);
          }
        }
        const reqReplyId = sendRaw(cmd, payload);
        for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
          const resp = await readFrameRaw(
            cmd === CMD_CONNECT || cmd === CMD_AUTH ? timeoutMs : Math.min(timeoutMs, 12000)
          );
          if (cmd === CMD_CONNECT) {
            sessionId = resp.sessionId;
            return resp;
          }
          if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
            continue;
          }
          return resp;
        }
        throw new Error('پاسخ معتبری از دستگاه دریافت نشد.');
      };

      const transport: Transport = {
        sendCommand,
        close: async () => {
          if (!closed) {
            closed = true;
            try {
              socket.end();
            } catch {
              // ignore
            }
            socket.destroy();
          }
        },
        getSessionId: () => sessionId,
        sendRaw,
        readFrameRaw,
        isNextFramedPacket,
        readRawExact,
        takeRawAvailable,
        readLargeData: () => Promise.resolve({ data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: 'none' }),
      };
      transport.readLargeData = createSharedReadLargeData(transport, { chunkSize, timeoutMs });
      resolve(transport);
    });

    socket.once('error', (err) => {
      clearTimeout(connectTimer);
      closed = true;
      reject(err);
    });
  });
}

function createUdpTransport(
  host: string,
  port: number,
  timeoutMs: number,
  chunkSize = UDP_CHUNK_SIZE
): Promise<Transport> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    socket.on('error', () => {
      // UDP errors surface as read timeouts on pending commands
    });
    let sessionId = 0;
    let replyId = USHRT_MAX - 1;
    let queuedPackets: Buffer[] = [];
    let closed = false;
    let waiters: Array<{
      resolve: (pkt: Buffer) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }> = [];

    const failAll = (err: Error) => {
      const pending = waiters;
      waiters = [];
      for (const w of pending) {
        clearTimeout(w.timer);
        w.reject(err);
      }
    };

    socket.on('message', (msg) => {
      const copy = Buffer.from(msg);
      const w = waiters.shift();
      if (w) {
        clearTimeout(w.timer);
        w.resolve(copy);
      } else {
        queuedPackets.push(copy);
        if (queuedPackets.length > 4096) queuedPackets = queuedPackets.slice(-2048);
      }
    });

    const nextPacket = (ms = timeoutMs): Promise<Buffer> =>
      new Promise((res, rej) => {
        if (queuedPackets.length > 0) {
          res(queuedPackets.shift()!);
          return;
        }
        if (closed) {
          rej(new Error('اتصال UDP بسته شد.'));
          return;
        }
        const timer = setTimeout(() => {
          const i = waiters.findIndex((x) => x.timer === timer);
          if (i >= 0) waiters.splice(i, 1);
          rej(new Error('زمان انتظار پاسخ UDP از دستگاه به پایان رسید.'));
        }, ms);
        waiters.push({ resolve: res, reject: rej, timer });
      });

    const readFrameRaw = async (ms: number): Promise<ZkResponse> => {
      const raw = await nextPacket(ms);
      return parseZkPacket(raw);
    };

    const isNextFramedPacket = async (): Promise<boolean> => queuedPackets.length > 0;

    const sendRaw = (cmd: number, payload: Buffer = Buffer.alloc(0)): number => {
      replyId = (replyId + 1) % USHRT_MAX;
      socket.send(buildZkPacket(cmd, sessionId, replyId, payload), port, host);
      return replyId;
    };

    const sendCommand = async (
      cmd: number,
      payload: Buffer = Buffer.alloc(0)
    ): Promise<ZkResponse> => {
      if (cmd !== CMD_CONNECT) queuedPackets = [];
      const reqReplyId = sendRaw(cmd, payload);
      for (let skip = 0; skip <= MAX_STALE_SKIPS; skip++) {
        const raw = await nextPacket(
          cmd === CMD_CONNECT || cmd === CMD_AUTH ? timeoutMs : Math.min(timeoutMs, 10000)
        );
        const resp = parseZkPacket(raw);
        if (cmd === CMD_CONNECT) {
          sessionId = resp.sessionId;
          return resp;
        }
        if (resp.command === CMD_ACK_OK && resp.replyId !== reqReplyId && skip < MAX_STALE_SKIPS) {
          continue;
        }
        return resp;
      }
      throw new Error('پاسخ معتبری از دستگاه (UDP) دریافت نشد.');
    };

    const transport: Transport = {
      sendCommand,
      close: async () => {
        if (!closed) {
          closed = true;
          failAll(new Error('بسته شد'));
          try {
            socket.close();
          } catch {
            // ignore
          }
        }
      },
      getSessionId: () => sessionId,
      sendRaw,
      readFrameRaw,
      isNextFramedPacket,
      readRawExact: async () => Buffer.alloc(0),
      takeRawAvailable: () => Buffer.alloc(0),
      readLargeData: () => Promise.resolve({ data: Buffer.alloc(0), expectedBytes: 0, truncated: false, method: 'none' }),
    };
    transport.readLargeData = createSharedReadLargeData(transport, { chunkSize, timeoutMs });
    resolve(transport);
  });
}

async function readDeviceCounters(transport: Transport): Promise<{ users: number; records: number }> {
  try {
    const resp = await transport.sendCommand(CMD_GET_FREE_SIZES, Buffer.alloc(0));
    if (resp.data.length >= 40) {
      const users = resp.data.readInt32LE(16);
      const records = resp.data.readInt32LE(32);
      return {
        users: users >= 0 && users < 1000000 ? users : 0,
        records: records >= 0 && records < 10000000 ? records : 0,
      };
    }
  } catch {
    // Firmware may not support CMD_GET_FREE_SIZES
  }
  return { users: 0, records: 0 };
}

async function readDeviceClockOffsetSec(transport: Transport): Promise<number | undefined> {
  try {
    const resp = await transport.sendCommand(CMD_GET_TIME, Buffer.alloc(0));
    if (resp.data.length >= 4) {
      const ts = decodeZkTime(resp.data.readUInt32LE(0));
      if (ts) {
        const devMs = new Date(`${ts.punchDate}T${ts.punchTime}`).getTime();
        if (Number.isFinite(devMs)) {
          return Math.round((devMs - Date.now()) / 1000);
        }
      }
    }
  } catch {
    // optional diagnostic
  }
  return undefined;
}

async function runSyncWithTransport(
  transport: Transport,
  protocol: 'TCP' | 'UDP',
  commKey: number
): Promise<ZkSyncResult> {
  try {
    const connResp = await transport.sendCommand(CMD_CONNECT);
    if (connResp.command === CMD_ACK_UNAUTH) {
      const authPayload = makeCommKey(commKey, transport.getSessionId());
      const authResp = await transport.sendCommand(CMD_AUTH, authPayload);
      if (authResp.command !== CMD_ACK_OK) {
        throw new Error('رمز ارتباطی (Comm Key) دستگاه نادرست است.');
      }
    } else if (connResp.command !== CMD_ACK_OK) {
      throw new Error(`پاسخ غیرمنتظره هنگام اتصال به دستگاه (کد ${connResp.command}).`);
    }

    await transport.sendCommand(CMD_DISABLEDEVICE).catch(() => null);
    let users: ZkUser[] = [];
    let logs: ZkAttendance[] = [];
    let userBytes = 0;
    let expectedUserBytes = 0;
    let userTruncated = false;
    let attBytes = 0;
    let expectedAttBytes = 0;
    let attTruncated = false;
    let attMethod: 'buffer' | 'rrq' | 'none' = 'none';
    let attRecordSize: 40 | 16 | 8 | 0 = 0;

    try {
      await transport.sendCommand(CMD_REFRESHDATA).catch(() => null);
      const counters = await readDeviceCounters(transport);

      const usersRes = await transport.readLargeData(
        CMD_USERTEMP_RRQ,
        FCT_USER,
        Buffer.from([FCT_USER])
      );
      userBytes = usersRes.data.length;
      expectedUserBytes = usersRes.expectedBytes;
      userTruncated = usersRes.truncated;
      const parsedUsers = parseZkUsers(usersRes.data, counters.users);
      users = parsedUsers.users;

      const attRes = await transport.readLargeData(
        CMD_ATTLOG_RRQ,
        0,
        Buffer.alloc(0),
        counters.records
      );
      attBytes = attRes.data.length;
      expectedAttBytes = attRes.expectedBytes;
      attTruncated = attRes.truncated;
      attMethod = attRes.method;
      const parsedAtt = parseZkAttendanceDetailed(attRes.data, parsedUsers.uidMap, counters.records);
      logs = parsedAtt.logs;
      attRecordSize = parsedAtt.recordSize;

      if (counters.records > 0) {
        const minOk = Math.max(counters.records - 5, Math.floor(counters.records * 0.95));
        if (logs.length < minOk) attTruncated = true;
        if (expectedAttBytes === 0 && attBytes > 0) expectedAttBytes = attBytes;
      }
      if (counters.users > 0 && users.length < Math.max(1, counters.users - 1)) {
        userTruncated = true;
      }

      return {
        protocol,
        users,
        logs,
        userBytes,
        expectedUserBytes,
        userTruncated,
        attBytes,
        expectedAttBytes,
        attTruncated,
        attMethod,
        attRecordSize,
        deviceUsers: counters.users,
        deviceRecords: counters.records,
        deviceClockOffsetSec: await readDeviceClockOffsetSec(transport),
        attBodyBytes: Math.max(0, attBytes - 4),
      };
    } finally {
      await transport.sendCommand(CMD_ENABLEDEVICE).catch(() => null);
      await transport.sendCommand(CMD_EXIT).catch(() => null);
    }
  } finally {
    await transport.close();
  }
}

function mergeSyncUsers(base: ZkUser[], extra: ZkUser[]): ZkUser[] {
  const map = new Map<string, ZkUser>();
  for (const u of [...base, ...extra]) {
    const prev = map.get(u.userId);
    if (!prev) {
      map.set(u.userId, u);
    } else if (prev.name.startsWith('پرسنل ') && u.name && !u.name.startsWith('پرسنل ')) {
      map.set(u.userId, u);
    }
  }
  return Array.from(map.values());
}

function isBetterSyncResult(candidate: ZkSyncResult, current: ZkSyncResult | null): boolean {
  if (!current) return true;
  if (!candidate.attTruncated && current.attTruncated && candidate.logs.length >= current.logs.length) {
    return true;
  }
  if (candidate.logs.length !== current.logs.length) {
    return candidate.logs.length > current.logs.length;
  }
  if (!candidate.userTruncated && current.userTruncated) return true;
  if (candidate.attBytes !== current.attBytes) {
    return candidate.attBytes > current.attBytes;
  }
  return false;
}

function isSyncComplete(res: ZkSyncResult): boolean {
  if (res.userTruncated || res.attTruncated) return false;
  if (res.deviceRecords > 0) {
    const minOk = Math.max(res.deviceRecords - 5, Math.floor(res.deviceRecords * 0.95));
    if (res.logs.length < minOk) return false;
  }
  if (res.deviceUsers > 0 && res.users.length < Math.max(1, res.deviceUsers - 1)) return false;
  return res.logs.length > 0 || res.users.length > 0;
}

export async function syncFromZkDevice(options: {
  ip: string;
  port?: number;
  commKey?: number;
  timeoutMs?: number;
  initialChunkSize?: number;
  totalBudgetMs?: number;
}): Promise<ZkSyncResult> {
  const ip = options.ip.trim();
  const port = options.port && options.port > 0 ? options.port : 4370;
  const commKey = Number(options.commKey) || 0;
  const timeoutMs = options.timeoutMs || 30000;
  const budgetMs = options.totalBudgetMs || Math.max(120000, timeoutMs * 4);
  const startedAt = Date.now();

  if (!ip) {
    throw new Error('آی‌پی دستگاه تنظیم نشده است.');
  }

  let best: ZkSyncResult | null = null;
  let mergedUsers: ZkUser[] = [];
  const mergedLogs = new Map<string, ZkAttendance>();
  let bestClockOffset: number | undefined;
  const errors: string[] = [];

  const absorb = (res: ZkSyncResult) => {
    mergedUsers = mergeSyncUsers(mergedUsers, res.users);
    for (const l of res.logs) {
      const key = `${l.userId}|${l.punchDatetime}`;
      if (!mergedLogs.has(key)) mergedLogs.set(key, l);
    }
    if (bestClockOffset === undefined && res.deviceClockOffsetSec !== undefined) {
      bestClockOffset = res.deviceClockOffsetSec;
    }
  };

  const buildMerged = (primary: ZkSyncResult): ZkSyncResult => {
    const maxDevRec = Math.max(
      primary.deviceRecords || 0,
      best && best.deviceRecords > primary.deviceRecords ? best.deviceRecords : 0
    );
    // Only union across independent passes when it actually recovers additional unique records.
    // Keep primary pass records intact otherwise (preserves raw counts and duplicate punches).
    const useUnion = mergedLogs.size > primary.logs.length && primary.attTruncated;
    const logs = useUnion
      ? Array.from(mergedLogs.values()).sort((a, b) => a.punchDatetime.localeCompare(b.punchDatetime))
      : primary.logs;

    let attTruncated = primary.attTruncated;
    if (maxDevRec > 0) {
      attTruncated = logs.length < Math.max(maxDevRec - 5, Math.floor(maxDevRec * 0.95));
    } else if (useUnion) {
      attTruncated = false;
    }
    return {
      ...primary,
      users: mergedUsers,
      logs,
      deviceUsers: Math.max(primary.deviceUsers || 0, best?.deviceUsers || 0),
      deviceRecords: maxDevRec,
      deviceClockOffsetSec: bestClockOffset,
      attTruncated,
    };
  };

  const tcpPasses = options.initialChunkSize
    ? [options.initialChunkSize, 4096, 2048, 1024]
    : [TCP_CHUNK_SIZE, 4096, 2048, 1024];

  let tcpConnectedOnce = false;
  for (let i = 0; i < tcpPasses.length; i++) {
    if (i > 0 && Date.now() - startedAt > budgetMs * 0.6) break;
    const chunkSize = tcpPasses[i];
    try {
      const tcp = await createTcpTransport(ip, port, timeoutMs, chunkSize);
      tcpConnectedOnce = true;
      const res = await runSyncWithTransport(tcp, 'TCP', commKey);
      absorb(res);
      if (isBetterSyncResult(res, best)) best = res;
      const mergedSoFar = best ? buildMerged(best) : null;
      if (mergedSoFar && isSyncComplete(mergedSoFar)) {
        return mergedSoFar;
      }
      await delay(250);
    } catch (err) {
      errors.push(`TCP(${chunkSize}): ${err instanceof Error ? err.message : String(err)}`);
      if (!tcpConnectedOnce) break;
      await delay(250);
    }
  }

  // Completion pass over UDP if TCP failed or remained incomplete
  const udpSizes = !best ? [UDP_CHUNK_SIZE, 2048] : [UDP_CHUNK_SIZE];
  for (const chunkSize of udpSizes) {
    if (best && Date.now() - startedAt > budgetMs) break;
    try {
      const udp = await createUdpTransport(ip, port, Math.min(timeoutMs, 15000), chunkSize);
      const res = await runSyncWithTransport(udp, 'UDP', commKey);
      absorb(res);
      if (isBetterSyncResult(res, best)) best = res;
      if (best && isSyncComplete(buildMerged(best))) {
        return buildMerged(best);
      }
      await delay(200);
    } catch (err) {
      errors.push(`UDP(${chunkSize}): ${err instanceof Error ? err.message : String(err)}`);
      break;
    }
  }

  if (best) {
    return buildMerged(best);
  }

  throw new Error(`خطا در اتصال به ${ip}:${port} — ${errors.join(' | ') || 'ناموفق'}`);
}
