import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import {
  buildPrepareBufferPayload,
  computeZkChecksum,
  decodeZkTime,
  makeCommKey,
  parseZkAttendance,
  parseZkAttendanceDetailed,
  parseZkUsers,
  syncFromZkDevice,
} from './zk-client';

const TCP_HEADER = Buffer.from([0x50, 0x50, 0x82, 0x7d]);
const CMD_CONNECT = 1000;
const CMD_EXIT = 1001;
const CMD_ENABLEDEVICE = 1002;
const CMD_DISABLEDEVICE = 1003;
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

function encodeZkTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number
): number {
  return (
    ((((year - 2000) * 12 + (month - 1)) * 31 + (day - 1)) * 24 + hour) * 60 + minute
  ) * 60 + second;
}

function buildMockPacket(
  command: number,
  sessionId: number,
  replyId: number,
  payload: Buffer = Buffer.alloc(0)
): Buffer {
  const pkt = Buffer.alloc(8 + payload.length);
  pkt.writeUInt16LE(command, 0);
  pkt.writeUInt16LE(0, 2);
  pkt.writeUInt16LE(sessionId, 4);
  pkt.writeUInt16LE(replyId, 6);
  payload.copy(pkt, 8);
  pkt.writeUInt16LE(computeZkChecksum(pkt), 2);
  const frame = Buffer.alloc(8 + pkt.length);
  TCP_HEADER.copy(frame, 0);
  frame.writeUInt32LE(pkt.length, 4);
  pkt.copy(frame, 8);
  return frame;
}

function buildUserBuffer(users: Array<{ uid: number; userId: string; name: string }>): Buffer {
  const body = Buffer.alloc(users.length * 72);
  users.forEach((u, idx) => {
    const off = idx * 72;
    body.writeUInt16LE(u.uid, off);
    body.write(u.name, off + 11, 'utf8');
    body.write(u.userId, off + 48, 'utf8');
  });
  const out = Buffer.alloc(4 + body.length);
  out.writeUInt32LE(body.length, 0);
  body.copy(out, 4);
  return out;
}

function buildAtt40Buffer(
  entries: Array<{ uid: number; userId: string; y: number; m: number; d: number; hh: number; mm: number }>
): Buffer {
  const body = Buffer.alloc(entries.length * 40);
  entries.forEach((e, idx) => {
    const off = idx * 40;
    body.writeUInt16LE(e.uid, off);
    if (e.userId) body.write(e.userId, off + 2, 'utf8');
    body.writeUInt32LE(encodeZkTime(e.y, e.m, e.d, e.hh, e.mm, 0), off + 27);
  });
  const out = Buffer.alloc(4 + body.length);
  out.writeUInt32LE(body.length, 0);
  body.copy(out, 4);
  return out;
}

function startMockZkServer(options: {
  usersBuf: Buffer;
  attBuf: Buffer;
  requireAuth?: boolean;
  bufferMode?: 'normal' | 'truncate' | 'empty';
  injectStaleAckBeforeNextChunk?: boolean;
  omitTrailingAck?: boolean;
}): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      let rx: Buffer = Buffer.alloc(0);
      let activeBuf: Buffer = Buffer.alloc(0);
      let staleAckPending: number | null = null;
      const sessionId = 1234;

      const send = (cmd: number, replyId: number, payload: Buffer = Buffer.alloc(0)) => {
        if (!socket.destroyed) socket.write(buildMockPacket(cmd, sessionId, replyId, payload));
      };

      const sendChunkedData = (buf: Buffer, replyId: number, isBufferRead: boolean) => {
        const sizeHdr = Buffer.alloc(4);
        sizeHdr.writeUInt32LE(buf.length, 0);
        send(CMD_PREPARE_DATA, replyId, sizeHdr);
        const step = 1024;
        for (let off = 0; off < buf.length; off += step) {
          send(CMD_DATA, replyId, buf.subarray(off, Math.min(buf.length, off + step)));
        }
        if (options.omitTrailingAck) return;
        if (isBufferRead && options.injectStaleAckBeforeNextChunk && staleAckPending === null) {
          // Simulate a delayed ACK_OK that arrives right before the next CMD_READ_BUFFER response
          staleAckPending = replyId;
        } else {
          send(CMD_ACK_OK, replyId);
        }
      };

      socket.on('data', (chunk) => {
        rx = Buffer.concat([rx, chunk]);
        while (rx.length >= 8) {
          const idx = rx.indexOf(TCP_HEADER);
          if (idx === -1) {
            rx = Buffer.alloc(0);
            break;
          }
          if (idx > 0) rx = rx.subarray(idx);
          if (rx.length < 8) break;
          const len = rx.readUInt32LE(4);
          if (rx.length < 8 + len) break;
          const pkt = rx.subarray(8, 8 + len);
          rx = rx.subarray(8 + len);

          const cmd = pkt.readUInt16LE(0);
          const replyId = pkt.readUInt16LE(6);
          const payload = pkt.subarray(8);

          if (cmd === CMD_CONNECT) {
            send(options.requireAuth ? CMD_ACK_UNAUTH : CMD_ACK_OK, replyId);
          } else if (cmd === CMD_AUTH) {
            send(CMD_ACK_OK, replyId);
          } else if (cmd === CMD_DISABLEDEVICE || cmd === CMD_ENABLEDEVICE || cmd === CMD_EXIT) {
            send(CMD_ACK_OK, replyId);
          } else if (cmd === CMD_FREE_DATA) {
            activeBuf = Buffer.alloc(0);
            staleAckPending = null;
            send(CMD_ACK_OK, replyId);
          } else if (cmd === CMD_PREPARE_BUFFER) {
            const targetCmd = payload.readInt16LE(1);
            if (options.bufferMode === 'empty' && targetCmd === CMD_ATTLOG_RRQ) {
              const resp = Buffer.alloc(5);
              resp.writeUInt8(1, 0);
              resp.writeUInt32LE(0, 1);
              send(CMD_ACK_OK, replyId, resp);
              continue;
            }
            activeBuf = targetCmd === CMD_USERTEMP_RRQ ? options.usersBuf : options.attBuf;
            const resp = Buffer.alloc(5);
            resp.writeUInt8(1, 0);
            resp.writeUInt32LE(activeBuf.length, 1);
            send(CMD_ACK_OK, replyId, resp);
          } else if (cmd === CMD_READ_BUFFER) {
            if (staleAckPending !== null) {
              // Emit the delayed ACK_OK from the previous chunk BEFORE responding to this read!
              send(CMD_ACK_OK, staleAckPending);
              staleAckPending = null;
            }
            const start = payload.readInt32LE(0);
            const size = payload.readInt32LE(4);
            if (options.bufferMode === 'truncate' && activeBuf === options.attBuf && start > 0) {
              // Simulate device aborting after first chunk
              send(CMD_ACK_OK, replyId);
              continue;
            }
            const slice = activeBuf.subarray(start, Math.min(activeBuf.length, start + size));
            sendChunkedData(slice, replyId, true);
          } else if (cmd === CMD_USERTEMP_RRQ) {
            sendChunkedData(options.usersBuf, replyId, false);
          } else if (cmd === CMD_ATTLOG_RRQ) {
            sendChunkedData(options.attBuf, replyId, false);
          } else {
            send(CMD_ACK_OK, replyId);
          }
        }
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        port,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

test('decodeZkTime decodes ZKTeco timestamps accurately', () => {
  const encoded = encodeZkTime(2026, 12, 23, 8, 15, 42);
  const decoded = decodeZkTime(encoded);
  assert.ok(decoded);
  assert.equal(decoded.punchDate, '2026-12-23');
  assert.equal(decoded.punchTime, '08:15:42');
  assert.equal(decoded.punchDatetime, '2026-12-23 08:15:42');
});

test('buildPrepareBufferPayload matches pyzk struct <bhii layout', () => {
  const usersPrep = buildPrepareBufferPayload(9, 5, 0);
  assert.equal(usersPrep.length, 11);
  assert.equal(usersPrep.readInt8(0), 1);
  assert.equal(usersPrep.readInt16LE(1), 9);
  assert.equal(usersPrep.readInt32LE(3), 5);
  assert.equal(usersPrep.readInt32LE(7), 0);

  const attPrep = buildPrepareBufferPayload(13, 0, 0);
  assert.equal(attPrep.readInt16LE(1), 13);
  assert.equal(attPrep.readInt32LE(3), 0);
});

test('computeZkChecksum returns valid 16-bit inverted checksum', () => {
  const pkt = Buffer.from([0xe8, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  const chk = computeZkChecksum(pkt);
  assert.ok(chk >= 0 && chk <= 65535);
  assert.notEqual(chk, 0);
});

test('makeCommKey returns deterministic 4-byte auth token', () => {
  const token = makeCommKey(1234, 42, 50);
  assert.equal(token.length, 4);
  assert.deepEqual(token, makeCommKey(1234, 42, 50));
});

test('parseZkUsers parses 72-byte user records and returns uidMap', () => {
  const payload = buildUserBuffer([{ uid: 7, userId: '107', name: 'Ali' }]);
  const { users, uidMap } = parseZkUsers(payload);
  assert.equal(users.length, 1);
  assert.equal(users[0].userId, '107');
  assert.equal(users[0].name, 'Ali');
  assert.equal(uidMap.get(7), '107');
});

test('parseZkAttendance parses 40-byte, blank-id fallback, truncated buffer, and 8-byte records', () => {
  const payload40 = buildAtt40Buffer([
    { uid: 7, userId: '', y: 2026, m: 12, d: 22, hh: 17, mm: 5 },
    { uid: 7, userId: '107', y: 2026, m: 12, d: 23, hh: 8, mm: 10 },
  ]);
  const logs40 = parseZkAttendance(payload40, new Map([[7, '107']]));
  assert.equal(logs40.length, 2);
  assert.equal(logs40[0].userId, '107');
  assert.equal(logs40[0].punchDatetime, '2026-12-22 17:05:00');
  assert.equal(logs40[1].punchDatetime, '2026-12-23 08:10:00');

  // Truncated 40-byte payload (header promises 4000 bytes, only 2 complete records + 13 stray bytes present)
  const truncated = Buffer.alloc(4 + 80 + 13);
  truncated.writeUInt32LE(4000, 0);
  payload40.subarray(4).copy(truncated, 4);
  const parsedTrunc = parseZkAttendanceDetailed(truncated, new Map([[7, '107']]));
  assert.equal(parsedTrunc.logs.length, 2);
  assert.equal(parsedTrunc.recordSize, 40);

  const rec8 = Buffer.alloc(8);
  rec8.writeUInt16LE(7, 0);
  rec8.writeUInt32LE(encodeZkTime(2026, 12, 23, 9, 0, 0), 3);
  const payload8 = Buffer.alloc(4 + 8);
  payload8.writeUInt32LE(8, 0);
  rec8.copy(payload8, 4);
  const logs8 = parseZkAttendance(payload8, new Map([[7, '107']]));
  assert.equal(logs8.length, 1);
  assert.equal(logs8[0].userId, '107');
  assert.equal(logs8[0].punchDatetime, '2026-12-23 09:00:00');
});

test('parseZkAttendance disambiguates 80-byte buffer with five 16-byte records', () => {
  const payload = Buffer.alloc(4 + 80);
  payload.writeUInt32LE(80, 0);
  for (let i = 0; i < 5; i++) {
    const off = 4 + i * 16;
    payload.writeUInt32LE(10 + i, off);
    payload.writeUInt32LE(encodeZkTime(2026, 12, 18 + i, 8, 30, 0), off + 4);
  }
  const parsed = parseZkAttendanceDetailed(payload);
  assert.equal(parsed.recordSize, 16);
  assert.equal(parsed.logs.length, 5);
  assert.equal(parsed.logs[0].punchDate, '2026-12-18');
  assert.equal(parsed.logs[4].punchDate, '2026-12-22');
});

test('syncFromZkDevice downloads >65KB multi-chunk logs with delayed stale ACK_OK without truncation', async () => {
  const usersBuf = buildUserBuffer([
    { uid: 1, userId: '101', name: 'Reza' },
    { uid: 2, userId: '102', name: 'Sara' },
  ]);
  const entries = [];
  for (let i = 0; i < 1800; i++) {
    const day = (i % 25) + 1;
    const isOld = i < 900;
    entries.push({
      uid: (i % 2) + 1,
      userId: i % 2 === 0 ? '101' : '102',
      y: 2026,
      m: isOld ? 11 : 12,
      d: day,
      hh: 8 + (i % 10),
      mm: i % 60,
    });
  }
  const attBuf = buildAtt40Buffer(entries);
  assert.ok(attBuf.length > 65536);

  const server = await startMockZkServer({
    usersBuf,
    attBuf,
    bufferMode: 'normal',
    injectStaleAckBeforeNextChunk: true,
  });

  try {
    const result = await syncFromZkDevice({ ip: '127.0.0.1', port: server.port, timeoutMs: 4000 });
    assert.equal(result.protocol, 'TCP');
    assert.equal(result.attMethod, 'buffer');
    assert.equal(result.attTruncated, false);
    assert.equal(result.attRecordSize, 40);
    assert.equal(result.attBytes, attBuf.length);
    assert.equal(result.expectedAttBytes, attBuf.length);
    assert.equal(result.users.length, 2);
    assert.equal(result.logs.length, 1800);
    assert.ok(result.logs.some((l) => l.punchDate.startsWith('2026-11-')));
    assert.ok(result.logs.some((l) => l.punchDate.startsWith('2026-12-')));
  } finally {
    await server.close();
  }
});

test('syncFromZkDevice falls back to legacy RRQ when buffered read truncates or returns empty', async () => {
  const usersBuf = buildUserBuffer([{ uid: 1, userId: '101', name: 'Reza' }]);
  const entries = [];
  for (let i = 0; i < 600; i++) {
    entries.push({
      uid: 1,
      userId: '101',
      y: 2026,
      m: 12,
      d: (i % 20) + 1,
      hh: 7 + (i % 12),
      mm: i % 60,
    });
  }
  const attBuf = buildAtt40Buffer(entries);

  const truncServer = await startMockZkServer({
    usersBuf,
    attBuf,
    bufferMode: 'truncate',
  });
  try {
    const res = await syncFromZkDevice({ ip: '127.0.0.1', port: truncServer.port, timeoutMs: 3000 });
    assert.equal(res.attMethod, 'rrq');
    assert.equal(res.attTruncated, false);
    assert.equal(res.logs.length, 600);
  } finally {
    await truncServer.close();
  }

  const emptyServer = await startMockZkServer({
    usersBuf,
    attBuf,
    requireAuth: true,
    bufferMode: 'empty',
  });
  try {
    const res = await syncFromZkDevice({
      ip: '127.0.0.1',
      port: emptyServer.port,
      commKey: 1234,
      timeoutMs: 3000,
    });
    assert.equal(res.attMethod, 'rrq');
    assert.equal(res.attTruncated, false);
    assert.equal(res.logs.length, 600);
  } finally {
    await emptyServer.close();
  }
});

test('syncFromZkDevice completes cleanly when firmware omits trailing ACK_OK', async () => {
  const usersBuf = buildUserBuffer([{ uid: 1, userId: '101', name: 'Reza' }]);
  const entries = [];
  for (let i = 0; i < 900; i++) {
    entries.push({
      uid: 1,
      userId: '101',
      y: 2026,
      m: 12,
      d: (i % 22) + 1,
      hh: 8 + (i % 9),
      mm: i % 60,
    });
  }
  const attBuf = buildAtt40Buffer(entries);

  const server = await startMockZkServer({
    usersBuf,
    attBuf,
    bufferMode: 'normal',
    omitTrailingAck: true,
  });

  try {
    const result = await syncFromZkDevice({ ip: '127.0.0.1', port: server.port, timeoutMs: 3000 });
    assert.equal(result.attMethod, 'buffer');
    assert.equal(result.attTruncated, false);
    assert.equal(result.logs.length, 900);
  } finally {
    await server.close();
  }
});
