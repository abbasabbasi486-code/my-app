import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import {
  computeZkChecksum,
  parseZkAttendance,
  parseZkAttendanceDetailed,
  parseZkUsers,
  syncFromZkDevice,
} from './zk-client';
import { classifyPunchState } from './attendance';

const TCP_HEADER = Buffer.from([0x50, 0x50, 0x82, 0x7d]);
const CMD_CONNECT = 1000;
const CMD_EXIT = 1001;
const CMD_ENABLEDEVICE = 1002;
const CMD_DISABLEDEVICE = 1003;
const CMD_GET_FREE_SIZES = 50;
const CMD_GET_TIME = 201;
const CMD_REFRESHDATA = 1013;
const CMD_PREPARE_DATA = 1500;
const CMD_DATA = 1501;
const CMD_FREE_DATA = 1502;
const CMD_PREPARE_BUFFER = 1503;
const CMD_READ_BUFFER = 1504;
const CMD_USERTEMP_RRQ = 9;
const CMD_ATTLOG_RRQ = 13;
const CMD_ACK_OK = 2000;

const VL_MARKER = Buffer.from([0xff, 0x32, 0x35, 0x35, 0x00, 0x00, 0x00, 0x00, 0x00]);

function encodeZkTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second = 0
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

function buildAtt40Body(
  entries: Array<{
    uid: number;
    userId: string;
    y: number;
    m: number;
    d: number;
    hh: number;
    mm: number;
    ss?: number;
    status?: number;
    verify?: number;
  }>
): Buffer {
  const body = Buffer.alloc(entries.length * 40);
  entries.forEach((e, idx) => {
    const off = idx * 40;
    body.writeUInt16LE(e.uid, off);
    if (e.userId) body.write(e.userId, off + 2, 'utf8');
    if (e.status !== undefined) body[off + 26] = e.status;
    body.writeUInt32LE(encodeZkTime(e.y, e.m, e.d, e.hh, e.mm, e.ss || 0), off + 27);
    if (e.verify !== undefined) body[off + 31] = e.verify;
  });
  return body;
}

function withSizeHeader(body: Buffer): Buffer {
  const out = Buffer.alloc(4 + body.length);
  out.writeUInt32LE(body.length, 0);
  body.copy(out, 4);
  return out;
}

function buildUsers72Body(users: Array<{ uid: number; userId: string; name: string }>): Buffer {
  const body = Buffer.alloc(users.length * 72);
  users.forEach((u, idx) => {
    const off = idx * 72;
    body.writeUInt16LE(u.uid, off);
    body.write(u.name, off + 11, 'utf8');
    body.write(u.userId, off + 48, 'utf8');
  });
  return body;
}

test('40-byte records map status byte (26) to punchState and verify byte (31) to verifyType', () => {
  const body = buildAtt40Body([
    { uid: 1, userId: '1001', y: 2026, m: 12, d: 25, hh: 7, mm: 58, status: 0, verify: 15 },
    { uid: 2, userId: '1002', y: 2026, m: 12, d: 25, hh: 12, mm: 5, status: 1, verify: 15 },
    { uid: 3, userId: '1003', y: 2026, m: 12, d: 25, hh: 10, mm: 0, status: 4, verify: 1 },
    { uid: 4, userId: '1004', y: 2026, m: 12, d: 25, hh: 14, mm: 0, status: 5, verify: 15 },
    { uid: 5, userId: '1005', y: 2026, m: 12, d: 25, hh: 8, mm: 0, status: 255, verify: 255 },
  ]);
  const logs = parseZkAttendance(withSizeHeader(body));
  assert.equal(logs.length, 5);
  assert.equal(logs[0].punchState, 0);
  assert.equal(logs[0].verifyType, 15); // face, not password from byte 26
  assert.equal(logs[1].punchState, 1);
  assert.equal(logs[2].punchState, 4);
  assert.equal(classifyPunchState(logs[2].punchState)?.kind, 'mission_out');
  assert.equal(logs[3].punchState, 5);
  assert.equal(classifyPunchState(logs[3].punchState)?.kind, 'mission_in');
  assert.equal(logs[4].punchState, undefined); // 255 sentinel normalized away
  assert.equal(logs[4].verifyType, undefined);
  assert.equal(classifyPunchState(255), null);
});

test('16-byte and 8-byte (both known layouts) map status and verify offsets correctly', () => {
  // 16-byte <I4sBB2sI: uid(0..3), ts(4..7), status(8), verify(9), workcode(12..15)
  const b16 = Buffer.alloc(16);
  b16.writeUInt32LE(7, 0);
  b16.writeUInt32LE(encodeZkTime(2026, 12, 20, 9, 30, 0), 4);
  b16[8] = 2; // leave out
  b16[9] = 15; // face
  const l16 = parseZkAttendance(withSizeHeader(b16), new Map([[7, '77']]));
  assert.equal(l16.length, 1);
  assert.equal(l16[0].punchState, 2);
  assert.equal(l16[0].verifyType, 15);
  assert.equal(classifyPunchState(l16[0].punchState)?.kind, 'leave_out');

  // 8-byte <HB4sB: uid(0..1), status(2), ts(3..6), verify(7)
  const b8a = Buffer.alloc(8);
  b8a.writeUInt16LE(7, 0);
  b8a[2] = 3;
  b8a.writeUInt32LE(encodeZkTime(2026, 12, 20, 10, 15, 0), 3);
  b8a[7] = 15;
  const l8a = parseZkAttendance(withSizeHeader(b8a), new Map([[7, '77']]));
  assert.equal(l8a.length, 1);
  assert.equal(l8a[0].punchTime, '10:15:00');
  assert.equal(l8a[0].punchState, 3);
  assert.equal(l8a[0].verifyType, 15);

  // 8-byte <HBB4s variant (MA300 etc.): uid(0..1), status(2), verify(3), ts(4..7)
  const b8b = Buffer.alloc(8);
  b8b.writeUInt16LE(7, 0);
  b8b[2] = 1;
  b8b[3] = 15;
  b8b.writeUInt32LE(encodeZkTime(2026, 12, 21, 16, 45, 0), 4);
  const l8b = parseZkAttendance(withSizeHeader(b8b), new Map([[7, '77']]));
  assert.equal(l8b.length, 1);
  assert.equal(l8b[0].punchDate, '2026-12-21');
  assert.equal(l8b[0].punchTime, '16:45:00');
  assert.equal(l8b[0].punchState, 1);
  assert.equal(l8b[0].verifyType, 15);
});

test('Visible Light 49-byte stride and 9-byte FF255 markers parse every record without corruption', () => {
  const N = 25;
  const entries = [];
  for (let i = 0; i < N; i++) {
    entries.push({
      uid: (i % 2) + 1,
      userId: i % 2 === 0 ? '501' : '502',
      y: 2026,
      m: 12,
      d: (i % 20) + 1,
      hh: 8 + (i % 9),
      mm: i % 60,
      ss: i % 60,
      status: i % 2,
      verify: 15,
    });
  }
  const recBody = buildAtt40Body(entries);

  // Layout A: [40B rec][9B marker] repeated -> stride 49, length 49*N
  const layoutA = Buffer.alloc(N * 49);
  for (let i = 0; i < N; i++) {
    recBody.subarray(i * 40, (i + 1) * 40).copy(layoutA, i * 49);
    VL_MARKER.copy(layoutA, i * 49 + 40);
  }
  const parsedA = parseZkAttendanceDetailed(withSizeHeader(layoutA), undefined, N);
  assert.equal(parsedA.logs.length, N);
  assert.equal(parsedA.recordSize, 40);
  for (let i = 0; i < N; i++) {
    assert.equal(parsedA.logs[i].userId, entries[i].userId);
    assert.equal(parsedA.logs[i].punchTime, entries[i].hh.toString().padStart(2, '0') + ':' + entries[i].mm.toString().padStart(2, '0') + ':' + entries[i].ss.toString().padStart(2, '0'));
    assert.equal(parsedA.logs[i].verifyType, 15);
  }

  // Layout B: [9B marker][40B rec] repeated -> stride 49
  const layoutB = Buffer.alloc(N * 49);
  for (let i = 0; i < N; i++) {
    VL_MARKER.copy(layoutB, i * 49);
    recBody.subarray(i * 40, (i + 1) * 40).copy(layoutB, i * 49 + 9);
  }
  const parsedB = parseZkAttendanceDetailed(withSizeHeader(layoutB), undefined, N);
  assert.equal(parsedB.logs.length, N);
  for (let i = 0; i < N; i++) {
    assert.equal(parsedB.logs[i].userId, entries[i].userId);
    assert.equal(parsedB.logs[i].punchDate, `2026-12-${String(entries[i].d).padStart(2, '0')}`);
  }
});

test('UTF-16LE and Persian UTF-8 user names decode cleanly', () => {
  const body = buildUsers72Body([{ uid: 1, userId: '42', name: 'رضا محمدی' }]);
  const utf16Body = Buffer.alloc(72);
  utf16Body.writeUInt16LE(2, 0);
  utf16Body.write('Ali Reza', 11, 'utf16le');
  utf16Body.write('99', 48, 'utf16le');
  const users = parseZkUsers(withSizeHeader(Buffer.concat([body, utf16Body])), 2).users;
  assert.equal(users.length, 2);
  assert.equal(users[0].name, 'رضا محمدی');
  assert.equal(users[1].name, 'Ali Reza');
  assert.equal(users[1].userId, '99');
});

interface MockZkServerOptions {
  usersBuf: Buffer;
  attBuf: Buffer;
  deviceUsers?: number;
  deviceRecords?: number;
  /** Serve attendance as ZMM/VL raw unframed TCP stream chunks instead of pure CMD_DATA frames */
  rawStreamChunks?: boolean;
  /** Prepare buffer only exposes a small stub while ground-truth records is larger */
  stubBufferRecords?: number;
}

function startAdvancedMockZkServer(options: MockZkServerOptions): Promise<{ port: number; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      let rx = Buffer.alloc(0);
      const sessionId = 777;
      let activeBuf: Buffer<ArrayBufferLike> = Buffer.alloc(0);
      let activeCmd = 0;

      const send = (cmd: number, replyId: number, payload: Buffer = Buffer.alloc(0)) => {
        if (!socket.destroyed) socket.write(buildMockPacket(cmd, sessionId, replyId, payload));
      };

      const sendFramedChunks = (buf: Buffer, replyId: number) => {
        const sizeHdr = Buffer.alloc(4);
        sizeHdr.writeUInt32LE(buf.length, 0);
        send(CMD_PREPARE_DATA, replyId, sizeHdr);
        for (let off = 0; off < buf.length; off += 1024) {
          send(CMD_DATA, replyId, buf.subarray(off, Math.min(buf.length, off + 1024)));
        }
        send(CMD_ACK_OK, replyId);
      };

      const sendRawStreamChunk = (slice: Buffer, replyId: number) => {
        // 8-byte CMD_PREPARE_DATA payload like real ZMM wire capture
        const prep = Buffer.alloc(8);
        prep.writeUInt32LE(slice.length, 0);
        const firstDataBytes = Math.min(1008, slice.length);
        prep.writeUInt32LE(firstDataBytes, 4);
        send(CMD_PREPARE_DATA, replyId, prep);

        // First CMD_DATA frame carries firstDataBytes logical bytes, remainder is RAW unframed TCP bytes
        send(CMD_DATA, replyId, slice.subarray(0, firstDataBytes));
        const rawRest = slice.subarray(firstDataBytes);
        // Send raw bytes split in arbitrary TCP-sized fragments (256B then 333B then rest)
        if (rawRest.length > 0) {
          const p1 = rawRest.subarray(0, Math.min(256, rawRest.length));
          socket.write(p1);
          const after1 = rawRest.subarray(p1.length);
          setTimeout(() => {
            if (socket.destroyed) return;
            socket.write(after1.subarray(0, Math.min(333, after1.length)));
            const after2 = after1.subarray(Math.min(333, after1.length));
            if (after2.length > 0) socket.write(after2);
            // Trailing CMD_DATA zero terminator + CMD_ACK_OK
            send(CMD_DATA, replyId, Buffer.alloc(4));
            send(CMD_ACK_OK, replyId);
          }, 5);
          return;
        }
        send(CMD_DATA, replyId, Buffer.alloc(4));
        send(CMD_ACK_OK, replyId);
      };

      socket.on('data', (chunk) => {
        rx = Buffer.concat([rx, chunk]);
        while (rx.length >= 8) {
          if (!rx.subarray(0, 4).equals(TCP_HEADER)) {
            rx = Buffer.alloc(0);
            break;
          }
          const len = rx.readUInt32LE(4);
          if (rx.length < 8 + len) break;
          const pkt = rx.subarray(8, 8 + len);
          rx = rx.subarray(8 + len);
          const cmd = pkt.readUInt16LE(0);
          const replyId = pkt.readUInt16LE(6);
          const payload = pkt.subarray(8);

          if (cmd === CMD_CONNECT) send(CMD_ACK_OK, replyId);
          else if (cmd === CMD_EXIT || cmd === CMD_ENABLEDEVICE || cmd === CMD_DISABLEDEVICE || cmd === CMD_REFRESHDATA) {
            send(CMD_ACK_OK, replyId);
          } else if (cmd === CMD_FREE_DATA) {
            send(CMD_ACK_OK, replyId);
          } else if (cmd === CMD_GET_FREE_SIZES) {
            const sz = Buffer.alloc(80);
            sz.writeInt32LE(options.deviceUsers ?? 0, 16);
            sz.writeInt32LE(options.deviceRecords ?? 0, 32);
            send(CMD_ACK_OK, replyId, sz);
          } else if (cmd === CMD_GET_TIME) {
            send(CMD_ACK_OK, replyId, Buffer.alloc(0));
          } else if (cmd === CMD_PREPARE_BUFFER) {
            const targetCmd = payload.readInt16LE(1);
            activeCmd = targetCmd;
            if (targetCmd === CMD_USERTEMP_RRQ) {
              activeBuf = options.usersBuf;
            } else if (options.stubBufferRecords && options.stubBufferRecords < (options.deviceRecords || 0)) {
              activeBuf = options.attBuf.subarray(0, 4 + options.stubBufferRecords * 40);
            } else {
              activeBuf = options.attBuf;
            }
            const ack = Buffer.alloc(5);
            ack.writeUInt8(0, 0); // wire capture has byte0 = 0x00
            ack.writeUInt32LE(activeBuf.length, 1);
            send(CMD_ACK_OK, replyId, ack);
          } else if (cmd === CMD_READ_BUFFER) {
            const start = payload.readInt32LE(0);
            const size = payload.readInt32LE(4);
            const slice = activeBuf.subarray(start, Math.min(activeBuf.length, start + size));
            if (slice.length === 0) {
              send(CMD_ACK_OK, replyId);
            } else if (options.rawStreamChunks && activeCmd === CMD_ATTLOG_RRQ) {
              sendRawStreamChunk(slice, replyId);
            } else {
              sendFramedChunks(slice, replyId);
            }
          } else if (cmd === CMD_USERTEMP_RRQ) {
            sendFramedChunks(options.usersBuf, replyId);
          } else if (cmd === CMD_ATTLOG_RRQ) {
            sendFramedChunks(options.attBuf, replyId);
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

test('syncFromZkDevice reassembles ZMM raw unframed TCP streams byte-accurately with ground-truth counters', async () => {
  const users = Array.from({ length: 3 }, (_, i) => ({ uid: i + 1, userId: `10${i + 1}`, name: `User ${i + 1}` }));
  const usersBuf = withSizeHeader(buildUsers72Body(users));
  const entries = [];
  for (let i = 0; i < 450; i++) {
    entries.push({
      uid: (i % 3) + 1,
      userId: `10${(i % 3) + 1}`,
      y: 2026,
      m: 12,
      d: (i % 20) + 1,
      hh: 7 + (i % 10),
      mm: i % 60,
      ss: i % 60,
      status: i % 5,
      verify: 15,
    });
  }
  const attBuf = withSizeHeader(buildAtt40Body(entries));
  const server = await startAdvancedMockZkServer({
    usersBuf,
    attBuf,
    deviceUsers: 3,
    deviceRecords: 450,
    rawStreamChunks: true,
  });

  try {
    const res = await syncFromZkDevice({ ip: '127.0.0.1', port: server.port, timeoutMs: 4000 });
    assert.equal(res.deviceRecords, 450);
    assert.equal(res.deviceUsers, 3);
    assert.equal(res.attTruncated, false);
    assert.equal(res.logs.length, 450);
    // Verify byte-exact integrity of every single record (not just count)
    const sortedExpected = entries
      .map((e) => `${e.userId}|2026-12-${String(e.d).padStart(2, '0')} ${String(e.hh).padStart(2, '0')}:${String(e.mm).padStart(2, '0')}:${String(e.ss).padStart(2, '0')}|${e.status}|15`)
      .sort();
    const got = res.logs
      .map((l) => `${l.userId}|${l.punchDatetime}|${l.punchState}|${l.verifyType}`)
      .sort();
    assert.deepEqual(got, sortedExpected);
  } finally {
    await server.close();
  }
});

test('syncFromZkDevice detects small stub buffer via CMD_GET_FREE_SIZES and recovers full logs via fallback', async () => {
  const usersBuf = withSizeHeader(buildUsers72Body([{ uid: 1, userId: '10', name: 'Test User' }]));
  const entries = [];
  for (let i = 0; i < 200; i++) {
    entries.push({
      uid: 1,
      userId: '10',
      y: 2026,
      m: 11,
      d: (i % 28) + 1,
      hh: 6 + (i % 14),
      mm: i % 60,
      ss: i % 60,
      status: 0,
      verify: 15,
    });
  }
  const attBuf = withSizeHeader(buildAtt40Body(entries));
  const server = await startAdvancedMockZkServer({
    usersBuf,
    attBuf,
    deviceUsers: 1,
    deviceRecords: 200,
    stubBufferRecords: 10, // PREPARE_BUFFER lies: only 10 records (404 bytes) offered as complete
  });

  try {
    const res = await syncFromZkDevice({ ip: '127.0.0.1', port: server.port, timeoutMs: 4000 });
    assert.equal(res.deviceRecords, 200);
    assert.equal(res.attTruncated, false);
    assert.equal(res.logs.length, 200);
  } finally {
    await server.close();
  }
});
