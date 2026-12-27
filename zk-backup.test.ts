import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'zlib';
import { isZkBackupBuffer, parseZkBackupFile } from './zk-backup';

function buildVarint(n: number): Buffer {
  const bytes: number[] = [];
  let v = n;
  bytes.unshift(v & 0x7f);
  v = Math.floor(v / 128);
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  return Buffer.from(bytes);
}

function buildSqliteRecord(
  cols: Array<
    | { type: 'null' }
    | { type: 'int'; value: number }
    | { type: 'text'; value: string }
  >
): Buffer {
  const serialParts: Buffer[] = [];
  const dataParts: Buffer[] = [];
  for (const col of cols) {
    if (col.type === 'null') {
      serialParts.push(buildVarint(0));
    } else if (col.type === 'int') {
      if (col.value === 0) {
        serialParts.push(buildVarint(8));
      } else if (col.value === 1) {
        serialParts.push(buildVarint(9));
      } else {
        serialParts.push(buildVarint(4));
        const b = Buffer.alloc(4);
        b.writeInt32BE(col.value, 0);
        dataParts.push(b);
      }
    } else {
      const tb = Buffer.from(col.value, 'utf8');
      serialParts.push(buildVarint(tb.length * 2 + 13));
      dataParts.push(tb);
    }
  }
  const bodyHdr = Buffer.concat(serialParts);
  const hdrLen = buildVarint(bodyHdr.length + 1);
  return Buffer.concat([hdrLen, bodyHdr, ...dataParts]);
}

function buildLeafTablePage(
  pageSize: number,
  isPageOne: boolean,
  rows: Array<{ rowId: number; payload: Buffer }>
): Buffer {
  const page = Buffer.alloc(pageSize, 0);
  const hdrOff = isPageOne ? 100 : 0;
  page[hdrOff] = 0x0d; // leaf table B-tree page
  page.writeUInt16BE(rows.length, hdrOff + 3);
  let contentPtr = pageSize;
  rows.forEach((row, idx) => {
    const cell = Buffer.concat([
      buildVarint(row.payload.length),
      buildVarint(row.rowId),
      row.payload,
    ]);
    contentPtr -= cell.length;
    cell.copy(page, contentPtr);
    page.writeUInt16BE(contentPtr, hdrOff + 8 + idx * 2);
  });
  page.writeUInt16BE(contentPtr, hdrOff + 5);
  return page;
}

function buildSyntheticBackup(): Buffer {
  const pageSize = 1024;
  // Page 1: sqlite_master referencing USER_INFO (page 2) and ATT_LOG (page 3)
  const page1 = buildLeafTablePage(pageSize, true, [
    {
      rowId: 1,
      payload: buildSqliteRecord([
        { type: 'text', value: 'table' },
        { type: 'text', value: 'USER_INFO' },
        { type: 'text', value: 'USER_INFO' },
        { type: 'int', value: 2 },
        { type: 'text', value: 'CREATE TABLE USER_INFO (ID INT)' },
      ]),
    },
    {
      rowId: 2,
      payload: buildSqliteRecord([
        { type: 'text', value: 'table' },
        { type: 'text', value: 'ATT_LOG' },
        { type: 'text', value: 'ATT_LOG' },
        { type: 'int', value: 3 },
        { type: 'text', value: 'CREATE TABLE ATT_LOG (ID INT)' },
      ]),
    },
  ]);
  Buffer.from('SQLite format 3\0', 'ascii').copy(page1, 0);
  page1.writeUInt16BE(pageSize, 16);
  page1[20] = 0; // reserved bytes
  page1.writeUInt32BE(1, 36); // freelist count = 1 (page 4)

  // Page 2: USER_INFO (2 users, one blank name)
  const page2 = buildLeafTablePage(pageSize, false, [
    {
      rowId: 1,
      payload: buildSqliteRecord([
        { type: 'null' },
        { type: 'text', value: '12' },
        { type: 'int', value: 0 },
        { type: 'text', value: '' },
      ]),
    },
    {
      rowId: 2,
      payload: buildSqliteRecord([
        { type: 'null' },
        { type: 'text', value: '37' },
        { type: 'int', value: 14 },
        { type: 'text', value: 'Ali' },
      ]),
    },
  ]);

  // Page 3: ATT_LOG (1 live record, 11 columns)
  const page3 = buildLeafTablePage(pageSize, false, [
    {
      rowId: 100,
      payload: buildSqliteRecord([
        { type: 'null' },
        { type: 'text', value: '12' },
        { type: 'int', value: 15 },
        { type: 'text', value: '2026-12-21T08:15:30' },
        { type: 'int', value: 255 },
        { type: 'int', value: 0 },
        { type: 'null' },
        { type: 'null' },
        { type: 'null' },
        { type: 'null' },
        { type: 'int', value: 0 },
      ]),
    },
  ]);

  // Page 4: Unvacuumed free page holding a deleted 11-column ATT_LOG row
  const page4 = Buffer.alloc(pageSize, 0);
  const deletedRec = buildSqliteRecord([
    { type: 'null' },
    { type: 'text', value: '37' },
    { type: 'int', value: 1 },
    { type: 'text', value: '2026-12-19T14:22:10' },
    { type: 'int', value: 255 },
    { type: 'int', value: 0 },
    { type: 'null' },
    { type: 'null' },
    { type: 'null' },
    { type: 'null' },
    { type: 'int', value: 0 },
  ]);
  deletedRec.copy(page4, 200);

  const db = Buffer.concat([page1, page2, page3, page4]);

  // Wrap ZKDB.db into a minimal POSIX tar archive
  const tarHdr = Buffer.alloc(512, 0);
  Buffer.from('mnt/mtdblock/data//ZKDB.db', 'ascii').copy(tarHdr, 0);
  Buffer.from('0000777\0', 'ascii').copy(tarHdr, 100);
  Buffer.from(`${db.length.toString(8).padStart(11, '0')}\0`, 'ascii').copy(tarHdr, 124);
  tarHdr[156] = 0x30; // regular file
  const tar = Buffer.concat([tarHdr, db, Buffer.alloc(1024, 0)]);
  const gz = zlib.gzipSync(tar);

  const zkHdr = Buffer.alloc(3104, 0);
  Buffer.from('ZK format 1.0.0.0', 'ascii').copy(zkHdr, 0);
  Buffer.from('TESTSERIAL001', 'ascii').copy(zkHdr, 32);
  Buffer.from('2026-12-23T13:35:08', 'ascii').copy(zkHdr, 160);
  return Buffer.concat([zkHdr, gz]);
}

test('isZkBackupBuffer detects ZK format header', () => {
  assert.equal(isZkBackupBuffer(Buffer.from('ZK format 1.0.0.0\0')), true);
  assert.equal(isZkBackupBuffer(Buffer.from('12\t2026-12-21 08:00:00\t1\t0')), false);
});

test('parseZkBackupFile extracts live users, live ATT_LOG, and deleted freelist rows', () => {
  const backup = buildSyntheticBackup();
  const res = parseZkBackupFile(backup);

  assert.equal(res.deviceSerial, 'TESTSERIAL001');
  assert.equal(res.backupTimestamp, '2026-12-23T13:35:08');
  assert.equal(res.users.length, 2);
  assert.deepEqual(res.users[0], { userId: '12', name: 'پرسنل 12' });
  assert.deepEqual(res.users[1], { userId: '37', name: 'Ali' });

  assert.equal(res.liveLogs.length, 1);
  assert.equal(res.liveLogs[0].userId, '12');
  assert.equal(res.liveLogs[0].punchDatetime, '2026-12-21 08:15:30');
  assert.equal(res.liveLogs[0].verifyType, 15);

  assert.equal(res.deletedLogs.length, 1);
  assert.equal(res.deletedLogs[0].userId, '37');
  assert.equal(res.deletedLogs[0].punchDatetime, '2026-12-19 14:22:10');
  assert.equal(res.deletedLogs[0].verifyType, 1);
  assert.equal(res.deletedLogs[0].recoveredDeleted, true);
  assert.equal(res.freelistPages, 1);
});

test('parseZkBackupFile throws readable error for non-backup buffer', () => {
  assert.throws(() => parseZkBackupFile(Buffer.from('not a backup')), /ZK format/);
});
