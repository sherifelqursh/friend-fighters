/**
 * Friend Fighters — Lightweight Zero-Dependency Node 22 Game & WebSocket Relay Server
 *
 * Uses ONLY built-in Node modules (http, fs, path, crypto, net). Zero npm install needed.
 *
 * Features:
 *   - Static file server for /home/antigravity/friend-fighters/
 *   - GET /api/health -> {"ok":true,"ws":true}
 *   - RFC 6455 WebSocket upgrade at /ws with 4-character Room Codes
 *   - Low-latency JSON & binary relay between Host and Guest with clean room cleanup
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');

const ROOT_DIR = path.resolve(__dirname);
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 4;
const MAX_WS_PAYLOAD = 256 * 1024; // 256 KB guard
const PING_INTERVAL_MS = 25000;
const ROOM_STALE_MS = 60 * 60 * 1000; // 1 hour

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

// ---------------------------------------------------------------------------
// RFC 6455 WebSocket Framing Helpers
// ---------------------------------------------------------------------------

function buildWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf || '');
  const len = payload.length;
  let header;

  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payload]);
}

function sendWsFrame(socket, opcode, payloadBuf) {
  if (!socket || socket.destroyed || !socket.writable) return false;
  try {
    socket.write(buildWsFrame(opcode, payloadBuf));
    return true;
  } catch {
    return false;
  }
}

function sendWsJson(client, obj) {
  if (!client || !client.socket || client.closed) return false;
  return sendWsFrame(client.socket, 0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
}

function sendWsClose(socket, code = 1000, reason = '') {
  if (!socket || socket.destroyed || !socket.writable) return;
  const reasonBuf = Buffer.from(reason, 'utf8');
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  reasonBuf.copy(payload, 2);
  sendWsFrame(socket, 0x8, payload);
}

// ---------------------------------------------------------------------------
// Room & Client State
// ---------------------------------------------------------------------------

const rooms = new Map(); // roomCode -> { code, host, guest, createdAt, updatedAt }
const clients = new Set();

function generateRoomCode() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(2).toString('hex').toUpperCase();
}

function leaveRoom(client, reason = 'disconnected') {
  if (!client || !client.roomCode) return;
  const code = client.roomCode;
  const role = client.role;
  const room = rooms.get(code);

  client.roomCode = null;
  client.role = null;

  if (!room) return;

  if (room.host === client) {
    if (room.guest && !room.guest.closed) {
      room.guest.roomCode = null;
      room.guest.role = null;
      sendWsJson(room.guest, {
        type: 'peer_left',
        roomCode: code,
        role: 'host',
        reason: reason === 'left' ? 'host_left' : 'host_disconnected',
      });
    }
    rooms.delete(code);
  } else if (room.guest === client) {
    room.guest = null;
    room.updatedAt = Date.now();
    if (room.host && !room.host.closed) {
      sendWsJson(room.host, {
        type: 'peer_left',
        roomCode: code,
        role: 'guest',
        reason: reason === 'left' ? 'guest_left' : 'guest_disconnected',
      });
    } else {
      rooms.delete(code);
    }
  } else if (role === 'host' && !room.guest) {
    rooms.delete(code);
  }
}

function getPeer(client) {
  if (!client || !client.roomCode) return null;
  const room = rooms.get(client.roomCode);
  if (!room) return null;
  if (room.host === client) return room.guest;
  if (room.guest === client) return room.host;
  return null;
}

function handleClientTextMessage(client, text) {
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    sendWsJson(client, { type: 'error', code: 'BAD_JSON', message: 'Malformed JSON payload.' });
    return;
  }

  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
    return;
  }

  const type = msg.type;

  if (type === 'create' || type === 'create_room') {
    leaveRoom(client, 'left');
    const code = generateRoomCode();
    const now = Date.now();
    rooms.set(code, {
      code,
      host: client,
      guest: null,
      createdAt: now,
      updatedAt: now,
    });
    client.roomCode = code;
    client.role = 'host';
    sendWsJson(client, { type: 'room_created', roomCode: code, role: 'host' });
    return;
  }

  if (type === 'join' || type === 'join_room') {
    const rawCode = msg.roomCode || (msg.payload && msg.payload.roomCode) || '';
    const code = String(rawCode).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) {
      sendWsJson(client, {
        type: 'error',
        code: 'INVALID_CODE',
        message: 'Please enter a valid 4-character room code.',
      });
      return;
    }

    const room = rooms.get(code);
    if (!room || !room.host || room.host.closed) {
      if (room) rooms.delete(code);
      sendWsJson(client, {
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: `Room "${code}" was not found. Check the code with your friend.`,
      });
      return;
    }

    if (room.host === client) {
      sendWsJson(client, {
        type: 'error',
        code: 'SELF_JOIN',
        message: 'You are already hosting this room.',
      });
      return;
    }

    if (room.guest && !room.guest.closed) {
      sendWsJson(client, {
        type: 'error',
        code: 'ROOM_FULL',
        message: `Room "${code}" already has 2 players.`,
      });
      return;
    }

    leaveRoom(client, 'left');
    room.guest = client;
    room.updatedAt = Date.now();
    client.roomCode = code;
    client.role = 'guest';

    sendWsJson(client, { type: 'room_joined', roomCode: code, role: 'guest' });
    sendWsJson(room.host, { type: 'peer_joined', roomCode: code, role: 'guest' });
    return;
  }

  if (type === 'leave' || type === 'leave_room') {
    leaveRoom(client, 'left');
    return;
  }

  // Relay all game & lobby messages to peer
  const peer = getPeer(client);
  if (peer && !peer.closed) {
    const room = rooms.get(client.roomCode);
    if (room) room.updatedAt = Date.now();
    sendWsFrame(peer.socket, 0x1, Buffer.from(text, 'utf8'));
    return;
  }

  // If no peer yet and client sent a ping, answer directly so health check works
  if (type === 'ping') {
    sendWsJson(client, { type: 'pong', payload: msg.payload || { t: msg.t || Date.now() } });
  }
}

function handleClientBinaryMessage(client, payloadBuf) {
  const peer = getPeer(client);
  if (peer && !peer.closed) {
    const room = rooms.get(client.roomCode);
    if (room) room.updatedAt = Date.now();
    sendWsFrame(peer.socket, 0x2, payloadBuf);
  }
}

// ---------------------------------------------------------------------------
// Per-Socket RFC 6455 Stream Parser
// ---------------------------------------------------------------------------

function attachWebSocketClient(socket, initialHead) {
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 15000);

  const client = {
    socket,
    roomCode: null,
    role: null,
    alive: true,
    closed: false,
    buffer: Buffer.alloc(0),
    fragOpcode: null,
    fragChunks: [],
    fragSize: 0,
  };

  clients.add(client);

  function cleanup() {
    if (client.closed) return;
    client.closed = true;
    clients.delete(client);
    leaveRoom(client, 'disconnected');
    if (!socket.destroyed) {
      socket.destroy();
    }
  }

  function processFrames() {
    while (client.buffer.length >= 2 && !client.closed) {
      const b0 = client.buffer[0];
      const b1 = client.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (client.buffer.length < 4) return;
        payloadLen = client.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (client.buffer.length < 10) return;
        const bigLen = client.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_WS_PAYLOAD)) {
          sendWsClose(socket, 1009, 'Message too big');
          cleanup();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_WS_PAYLOAD) {
        sendWsClose(socket, 1009, 'Message too big');
        cleanup();
        return;
      }

      const maskLen = masked ? 4 : 0;
      const totalLen = offset + maskLen + payloadLen;
      if (client.buffer.length < totalLen) return;

      const payload = Buffer.allocUnsafe(payloadLen);
      if (masked) {
        const m0 = client.buffer[offset];
        const m1 = client.buffer[offset + 1];
        const m2 = client.buffer[offset + 2];
        const m3 = client.buffer[offset + 3];
        const dataStart = offset + 4;
        for (let i = 0; i < payloadLen; i++) {
          const m = i & 3;
          const maskByte = m === 0 ? m0 : m === 1 ? m1 : m === 2 ? m2 : m3;
          payload[i] = client.buffer[dataStart + i] ^ maskByte;
        }
      } else {
        client.buffer.copy(payload, 0, offset, offset + payloadLen);
      }

      client.buffer = client.buffer.subarray(totalLen);
      client.alive = true;

      // Control frames (cannot be fragmented per RFC 6455)
      if (opcode === 0x8) {
        // Close
        sendWsClose(socket, 1000, 'Normal closure');
        cleanup();
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        sendWsFrame(socket, 0xA, payload);
        continue;
      }
      if (opcode === 0xA) {
        // Pong
        client.alive = true;
        continue;
      }

      // Data frames (text=0x1, binary=0x2, continuation=0x0)
      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          if (opcode === 0x1) {
            handleClientTextMessage(client, payload.toString('utf8'));
          } else {
            handleClientBinaryMessage(client, payload);
          }
        } else {
          client.fragOpcode = opcode;
          client.fragChunks = [payload];
          client.fragSize = payload.length;
        }
      } else if (opcode === 0x0 && client.fragOpcode !== null) {
        client.fragSize += payload.length;
        if (client.fragSize > MAX_WS_PAYLOAD) {
          sendWsClose(socket, 1009, 'Message too big');
          cleanup();
          return;
        }
        client.fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(client.fragChunks);
          const fullOp = client.fragOpcode;
          client.fragOpcode = null;
          client.fragChunks = [];
          client.fragSize = 0;
          if (fullOp === 0x1) {
            handleClientTextMessage(client, full.toString('utf8'));
          } else {
            handleClientBinaryMessage(client, full);
          }
        }
      }
    }
  }

  socket.on('data', (chunk) => {
    if (client.closed) return;
    client.buffer = client.buffer.length === 0 ? chunk : Buffer.concat([client.buffer, chunk]);
    processFrames();
  });

  socket.on('close', cleanup);
  socket.on('end', cleanup);
  socket.on('error', cleanup);

  if (initialHead && initialHead.length > 0) {
    client.buffer = Buffer.from(initialHead);
    processFrames();
  }
}

// ---------------------------------------------------------------------------
// HTTP Request Handler (Health API + Static File Server)
// ---------------------------------------------------------------------------

function handleHttpRequest(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  let pathname = '/';
  try {
    const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  // Health endpoint
  if (pathname === '/api/health') {
    const body = JSON.stringify({ ok: true, ws: true, rooms: rooms.size });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(method === 'HEAD' ? undefined : body);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let filePath = path.resolve(ROOT_DIR, relPath);

  // Prevent directory traversal
  if (filePath !== ROOT_DIR && !filePath.startsWith(ROOT_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    fs.stat(filePath, (err2, stat2) => {
      if (err2 || !stat2.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const headers = {
        'Content-Type': contentType,
        'Content-Length': stat2.size,
        'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600',
      };

      res.writeHead(200, headers);
      if (method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end();
      });
      stream.pipe(res);
    });
  });
}

// ---------------------------------------------------------------------------
// Server Factory & Lifecycle
// ---------------------------------------------------------------------------

function createServer() {
  const server = http.createServer(handleHttpRequest);

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try {
      const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      pathname = parsed.pathname;
    } catch {
      socket.destroy();
      return;
    }

    const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();
    const wsKey = req.headers['sec-websocket-key'];

    if (pathname !== '/ws' || upgradeHeader !== 'websocket' || !wsKey) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(wsKey + WS_GUID)
      .digest('base64');

    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n',
    ].join('\r\n');

    socket.write(responseHeaders);
    attachWebSocketClient(socket, head);
  });

  // Periodic WebSocket heartbeat & stale room cleanup
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const client of clients) {
      if (!client.alive) {
        client.socket.destroy();
        continue;
      }
      client.alive = false;
      sendWsFrame(client.socket, 0x9, Buffer.alloc(0));
    }

    for (const [code, room] of rooms) {
      if (now - room.updatedAt > ROOM_STALE_MS && (!room.guest || room.guest.closed)) {
        rooms.delete(code);
      }
    }
  }, PING_INTERVAL_MS);

  if (heartbeat.unref) heartbeat.unref();

  server.on('close', () => {
    clearInterval(heartbeat);
    for (const client of Array.from(clients)) {
      if (client.socket && !client.socket.destroyed) {
        sendWsClose(client.socket, 1001, 'Server shutting down');
        client.socket.destroy();
      }
    }
    clients.clear();
    rooms.clear();
  });

  return server;
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : PORT;
    console.log(`[Friend Fighters] Server running at http://localhost:${boundPort}`);
    console.log(`[Friend Fighters] WebSocket relay ready at ws://localhost:${boundPort}/ws`);
    if (net.isIP(HOST) === 0) {
      console.log(`[Friend Fighters] Bound host: ${HOST}`);
    }
  });
}

module.exports = { createServer, rooms, clients };
