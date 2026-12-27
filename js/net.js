/**
 * Friend Fighters — Dual-Transport 1v1 Internet Multiplayer Client
 *
 * Supports BOTH:
 *   1. Automatic WebSocket Room Mode (via server.js over HTTP/HTTPS with 4-char room codes)
 *   2. Serverless WebRTC P2P Direct Connect (native RTCPeerConnection + Google STUN
 *      with compact shareable offer/answer codes FF1:... / FF2:... — works even from
 *      a standalone offline HTML file over the internet with ZERO backend!)
 *
 * Unified API:
 *   - detectServer()
 *   - createRoom() / joinRoom(roomCode)
 *   - createP2POffer() / acceptP2POffer(offerCode) / completeP2PAnswer(answerCode)
 *   - send(type, payload)
 *   - on(event, handler) / off(event, handler)
 *   - close() / getStatus()
 */

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const ICE_GATHER_TIMEOUT_MS = 4500;
const WS_CONNECT_TIMEOUT_MS = 6000;
const PEERJS_CONNECT_TIMEOUT_MS = 12000;
const P2P_CONNECT_TIMEOUT_MS = 18000;
const PING_INTERVAL_MS = 2000;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'ff-brawl-room-';

function randomRoomCode(len = 4) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Compact Signal Codec (Deflate-Raw + URL-safe Base64 with plain fallback)
// ---------------------------------------------------------------------------

function bytesToBase64Url(bytes) {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function compressBytes(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const res = new Response(cs.readable);
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function decompressBytes(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress P2P codes.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const res = new Response(ds.readable);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

async function encodeSignalCode(prefix, sdp) {
  const rawBytes = new TextEncoder().encode(sdp);
  const compressed = await compressBytes(rawBytes);
  if (compressed && compressed.length < rawBytes.length) {
    return `${prefix}z:${bytesToBase64Url(compressed)}`;
  }
  return `${prefix}p:${bytesToBase64Url(rawBytes)}`;
}

async function decodeSignalCode(expectedPrefix, rawInput) {
  const cleaned = String(rawInput || '').replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Paste a valid connection code first.');
  }

  if (!cleaned.startsWith(expectedPrefix)) {
    if (expectedPrefix === 'FF1:' && cleaned.startsWith('FF2:')) {
      throw new Error('That is an Answer code (FF2). Paste the Host Offer code (FF1) here.');
    }
    if (expectedPrefix === 'FF2:' && cleaned.startsWith('FF1:')) {
      throw new Error('That is an Offer code (FF1). Paste your friend’s Answer code (FF2) here.');
    }
    throw new Error(`Invalid code format. Expected code starting with "${expectedPrefix}".`);
  }

  const body = cleaned.slice(expectedPrefix.length);
  const modeTag = body.slice(0, 2);
  let bytes;
  try {
    if (modeTag === 'z:') {
      const comp = base64UrlToBytes(body.slice(2));
      bytes = await decompressBytes(comp);
    } else if (modeTag === 'p:') {
      bytes = base64UrlToBytes(body.slice(2));
    } else {
      // Backwards-compatible raw base64 without tag
      bytes = base64UrlToBytes(body);
    }
  } catch {
    throw new Error('Code appears corrupted or incomplete. Copy the entire code and try again.');
  }

  const sdp = new TextDecoder().decode(bytes);
  if (!sdp || !sdp.includes('v=0')) {
    throw new Error('Decoded code does not contain a valid WebRTC session.');
  }
  return sdp;
}

function waitForIceGathering(pc, timeoutMs = ICE_GATHER_TIMEOUT_MS) {
  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCand);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCand = (ev) => {
      if (!ev.candidate) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCand);
  });
}

// ---------------------------------------------------------------------------
// NetClient Class
// ---------------------------------------------------------------------------

export class NetClient {
  constructor(options = {}) {
    this.serverUrl = options.serverUrl || null;

    this.connected = false;
    this.peerConnected = false;
    this.mode = null; // 'ws' | 'p2p' | null
    this.role = null; // 'host' | 'guest' | null
    this.roomCode = null;
    this.pingMs = null;

    this._listeners = new Map();
    this._ws = null;
    this._pc = null;
    this._dc = null;
    this._peer = null;
    this._peerConn = null;
    this._hasWsServer = null;
    this._pingInterval = null;
    this._pendingP2POpen = null;
  }

  _hasPeerJS() {
    return typeof window !== 'undefined' && typeof window.Peer === 'function';
  }

  // -------------------------------------------------------------------------
  // Event Emitter
  // -------------------------------------------------------------------------

  on(event, handler) {
    if (typeof handler !== 'function') return () => {};
    let set = this._listeners.get(event);
    if (!set) {
      set = new Set();
      this._listeners.set(event, set);
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    const set = this._listeners.get(event);
    if (set) {
      set.delete(handler);
    }
  }

  _emit(event, data) {
    const set = this._listeners.get(event);
    if (!set || set.size === 0) return;
    for (const fn of Array.from(set)) {
      try {
        fn(data);
      } catch (err) {
        console.error(`[NetClient] listener error on "${event}":`, err);
      }
    }
  }

  getStatus() {
    return {
      connected: this.connected,
      peerConnected: this.peerConnected,
      mode: this.mode,
      role: this.role,
      roomCode: this.roomCode,
      pingMs: this.pingMs,
    };
  }

  // -------------------------------------------------------------------------
  // Server Detection
  // -------------------------------------------------------------------------

  _getHttpBase() {
    if (this.serverUrl) {
      return this.serverUrl.replace(/\/+$/, '').replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:');
    }
    if (typeof window === 'undefined' || !window.location) return null;
    const proto = window.location.protocol;
    if (proto !== 'http:' && proto !== 'https:') return null;
    return `${proto}//${window.location.host}`;
  }

  _getWsUrl() {
    if (this.serverUrl) {
      const base = this.serverUrl.replace(/\/+$/, '');
      if (/^wss?:\/\//i.test(base)) {
        return base.endsWith('/ws') ? base : `${base}/ws`;
      }
      return base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:') + '/ws';
    }
    if (typeof window === 'undefined' || !window.location) return null;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  async _detectWsServer() {
    const base = this._getHttpBase();
    if (!base) {
      this._hasWsServer = false;
      return false;
    }
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 1400) : null;
      const res = await fetch(`${base}/api/health`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      if (!res.ok) {
        this._hasWsServer = false;
        return false;
      }
      const data = await res.json();
      this._hasWsServer = Boolean(data && data.ok && data.ws);
      return this._hasWsServer;
    } catch {
      this._hasWsServer = false;
      return false;
    }
  }

  async detectServer() {
    const wsOk = await this._detectWsServer();
    if (wsOk) return true;
    return this._hasPeerJS();
  }

  // -------------------------------------------------------------------------
  // WebSocket Room Mode
  // -------------------------------------------------------------------------

  _openWebSocket() {
    const url = this._getWsUrl();
    if (!url || typeof WebSocket === 'undefined') {
      return Promise.reject(new Error('WebSocket server is not available in this environment.'));
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(url);
      } catch (err) {
        reject(new Error(`Could not connect to game server: ${err.message || err}`));
        return;
      }

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          // ignore
        }
        reject(new Error('Timed out connecting to the game server.'));
      }, WS_CONNECT_TIMEOUT_MS);

      ws.addEventListener('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ws);
      });

      ws.addEventListener('error', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Failed to connect to WebSocket relay server.'));
      });
    });
  }

  async createRoom() {
    if (this._hasWsServer === null) {
      await this._detectWsServer();
    }
    if (!this._hasWsServer && this._hasPeerJS()) {
      return this._createPeerJsRoom();
    }

    this.close();
    const ws = await this._openWebSocket();
    this._ws = ws;
    this.mode = 'ws';
    this.role = 'host';

    return new Promise((resolve, reject) => {
      let resolved = false;
      const timeout = setTimeout(() => {
        if (resolved) return;
        resolved = true;
        this.close();
        reject(new Error('Server did not respond when creating room.'));
      }, WS_CONNECT_TIMEOUT_MS);

      const onInitialMessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
        } catch {
          return;
        }
        if (msg.type === 'room_created') {
          resolved = true;
          clearTimeout(timeout);
          ws.removeEventListener('message', onInitialMessage);
          this.roomCode = msg.roomCode;
          this.connected = true;
          this.peerConnected = false;
          this._bindWsEvents(ws);
          this._emit('connected', { mode: 'ws', role: 'host', roomCode: this.roomCode });
          resolve({ roomCode: this.roomCode, mode: 'ws', role: 'host' });
        } else if (msg.type === 'error') {
          resolved = true;
          clearTimeout(timeout);
          ws.removeEventListener('message', onInitialMessage);
          this.close();
          const err = { message: msg.message || 'Could not create room.', code: msg.code || 'CREATE_FAILED' };
          this._emit('error', err);
          reject(new Error(err.message));
        }
      };

      ws.addEventListener('message', onInitialMessage);
      ws.addEventListener('close', () => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timeout);
          reject(new Error('Connection closed while creating room.'));
        }
      });

      ws.send(JSON.stringify({ type: 'create' }));
    });
  }

  async joinRoom(roomCode) {
    const code = String(roomCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code || code.length < 3) {
      throw new Error('Enter a valid 4-character room code.');
    }

    if (this._hasWsServer === null) {
      await this._detectWsServer();
    }
    if (!this._hasWsServer && this._hasPeerJS()) {
      return this._joinPeerJsRoom(code);
    }

    this.close();
    const ws = await this._openWebSocket();
    this._ws = ws;
    this.mode = 'ws';
    this.role = 'guest';

    return new Promise((resolve, reject) => {
      let resolved = false;
      const timeout = setTimeout(() => {
        if (resolved) return;
        resolved = true;
        this.close();
        reject(new Error('Timed out joining room.'));
      }, WS_CONNECT_TIMEOUT_MS);

      const onInitialMessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
        } catch {
          return;
        }
        if (msg.type === 'room_joined') {
          resolved = true;
          clearTimeout(timeout);
          ws.removeEventListener('message', onInitialMessage);
          this.roomCode = msg.roomCode || code;
          this.connected = true;
          this.peerConnected = true;
          this._bindWsEvents(ws);
          this._startPingLoop();
          const info = { mode: 'ws', role: 'guest', roomCode: this.roomCode };
          this._emit('connected', info);
          this._emit('peer_joined', info);
          resolve(info);
        } else if (msg.type === 'error') {
          resolved = true;
          clearTimeout(timeout);
          ws.removeEventListener('message', onInitialMessage);
          this.close();
          const err = { message: msg.message || 'Could not join room.', code: msg.code || 'JOIN_FAILED' };
          this._emit('error', err);
          reject(new Error(err.message));
        }
      };

      ws.addEventListener('message', onInitialMessage);
      ws.addEventListener('close', () => {
        if (!resolved) {
          resolved = true;
          clearTimeout(timeout);
          reject(new Error('Connection closed while joining room.'));
        }
      });

      ws.send(JSON.stringify({ type: 'join', roomCode: code }));
    });
  }

  // -------------------------------------------------------------------------
  // PeerJS Cloud 4-Letter Room Mode (Free Zero-Backend Signaling + Trickle ICE)
  // -------------------------------------------------------------------------

  _bindPeerConn(conn) {
    this._peerConn = conn;

    conn.on('data', (raw) => {
      if (this._peerConn !== conn) return;
      let msg = raw;
      if (typeof raw === 'string') {
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }
      }
      if (!msg || typeof msg.type !== 'string') return;
      this._handlePeerMessage(msg);
    });

    conn.on('close', () => {
      if (this._peerConn !== conn) return;
      const wasConnected = this.peerConnected;
      this._stopPingLoop();
      this._peerConn = null;
      this.peerConnected = false;
      this.pingMs = null;
      if (wasConnected) {
        this._emit('peer_left', { reason: 'peer_disconnected' });
      }
    });

    conn.on('error', (err) => {
      if (this._peerConn !== conn) return;
      this._emit('error', { message: err?.message || 'Peer connection error.', code: 'PEER_CONN_ERROR' });
    });
  }

  async _createPeerJsRoom(attempt = 0) {
    this.close();
    const code = randomRoomCode(4);
    const peerId = `${PEER_PREFIX}${code}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new window.Peer(peerId, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      this._peer = peer;
      this.mode = 'peerjs';
      this.role = 'host';

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.close();
        reject(new Error('Timed out connecting to matchmaking server. Check internet and try again.'));
      }, PEERJS_CONNECT_TIMEOUT_MS);

      peer.on('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.roomCode = code;
        this.connected = true;
        this.peerConnected = false;
        const info = { roomCode: code, mode: 'peerjs', role: 'host' };
        this._emit('connected', info);
        resolve(info);
      });

      peer.on('connection', (conn) => {
        if (this._peer !== peer) return;
        if (this._peerConn && this._peerConn.open) {
          try { conn.close(); } catch {}
          return;
        }
        const onReady = () => {
          if (this._peer !== peer) return;
          this._bindPeerConn(conn);
          this.peerConnected = true;
          this._startPingLoop();
          this._emit('peer_joined', { mode: 'peerjs', role: 'host', roomCode: this.roomCode });
        };
        if (conn.open) onReady();
        else conn.on('open', onReady);
      });

      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          if (err?.type === 'unavailable-id' && attempt < 3) {
            this._createPeerJsRoom(attempt + 1).then(resolve, reject);
            return;
          }
          this.close();
          reject(new Error(err?.message || 'Could not create online room.'));
          return;
        }
        this._emit('error', { message: err?.message || 'Online signaling error.', code: err?.type || 'PEER_ERR' });
      });
    });
  }

  async _joinPeerJsRoom(code) {
    this.close();
    const targetId = `${PEER_PREFIX}${code}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new window.Peer(undefined, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      this._peer = peer;
      this.mode = 'peerjs';
      this.role = 'guest';

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.close();
        reject(new Error(`Could not connect to room ${code}. Double-check the code and make sure the host has the room open.`));
      }, PEERJS_CONNECT_TIMEOUT_MS);

      peer.on('open', () => {
        if (this._peer !== peer) return;
        const conn = peer.connect(targetId, { reliable: true, serialization: 'json' });
        conn.on('open', () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.roomCode = code;
          this.connected = true;
          this.peerConnected = true;
          this._bindPeerConn(conn);
          this._startPingLoop();
          const info = { roomCode: code, mode: 'peerjs', role: 'guest' };
          this._emit('connected', info);
          this._emit('peer_joined', info);
          resolve(info);
        });
        conn.on('error', (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            this.close();
            reject(new Error(err?.message || `Failed to connect to room ${code}.`));
          }
        });
      });

      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          this.close();
          const friendly = err?.type === 'peer-unavailable'
            ? `Room ${code} was not found. Check the 4-letter code and make sure the host is still in the lobby.`
            : (err?.message || `Failed to join room ${code}.`);
          reject(new Error(friendly));
        }
      });
    });
  }

  _bindWsEvents(ws) {
    ws.addEventListener('message', (ev) => {
      if (this._ws !== ws) return;
      if (typeof ev.data !== 'string') return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'peer_joined') {
        this.peerConnected = true;
        this._startPingLoop();
        this._emit('peer_joined', {
          mode: 'ws',
          role: this.role,
          roomCode: this.roomCode,
        });
        return;
      }

      if (msg.type === 'peer_left') {
        this.peerConnected = false;
        this._stopPingLoop();
        this.pingMs = null;
        this._emit('peer_left', { reason: msg.reason || 'peer_disconnected' });
        return;
      }

      if (msg.type === 'error') {
        this._emit('error', { message: msg.message || 'Server error', code: msg.code || 'SERVER_ERROR' });
        return;
      }

      this._handlePeerMessage(msg);
    });

    ws.addEventListener('close', () => {
      if (this._ws !== ws) return;
      const wasConnected = this.connected || this.peerConnected;
      this._stopPingLoop();
      this._ws = null;
      this.connected = false;
      this.peerConnected = false;
      this.pingMs = null;
      if (wasConnected) {
        this._emit('peer_left', { reason: 'connection_closed' });
      }
    });

    ws.addEventListener('error', () => {
      if (this._ws !== ws) return;
      this._emit('error', { message: 'WebSocket connection error.', code: 'WS_ERROR' });
    });
  }

  // -------------------------------------------------------------------------
  // Serverless WebRTC P2P Mode (Zero Backend!)
  // -------------------------------------------------------------------------

  _createPeerConnection() {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC is not supported in this browser.');
    }
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    pc.addEventListener('connectionstatechange', () => {
      if (this._pc !== pc) return;
      const st = pc.connectionState;
      if (st === 'failed' || st === 'disconnected' || st === 'closed') {
        if (this._pendingP2POpen) {
          const { reject } = this._pendingP2POpen;
          this._pendingP2POpen = null;
          reject(new Error('WebRTC peer connection failed. Make sure both players are online.'));
        }
        if (this.connected || this.peerConnected) {
          this._stopPingLoop();
          this.connected = false;
          this.peerConnected = false;
          this.pingMs = null;
          this._emit('peer_left', { reason: `p2p_${st}` });
        }
      }
    });

    pc.addEventListener('iceconnectionstatechange', () => {
      if (this._pc !== pc) return;
      if (pc.iceConnectionState === 'failed' && this._pendingP2POpen) {
        const { reject } = this._pendingP2POpen;
        this._pendingP2POpen = null;
        reject(new Error('Could not establish P2P route (NAT/firewall blocked). Try Server Room Mode or another network.'));
      }
    });

    return pc;
  }

  _bindDataChannel(dc) {
    this._dc = dc;

    dc.addEventListener('open', () => {
      if (this._dc !== dc) return;
      this.connected = true;
      this.peerConnected = true;
      this._startPingLoop();

      const info = { mode: 'p2p', role: this.role, roomCode: this.roomCode };
      if (this._pendingP2POpen) {
        const { resolve } = this._pendingP2POpen;
        this._pendingP2POpen = null;
        resolve({ mode: 'p2p', role: this.role, connected: true });
      }
      this._emit('connected', info);
      this._emit('peer_joined', info);
    });

    dc.addEventListener('message', (ev) => {
      if (this._dc !== dc) return;
      if (typeof ev.data !== 'string') return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      this._handlePeerMessage(msg);
    });

    dc.addEventListener('close', () => {
      if (this._dc !== dc) return;
      const wasConnected = this.connected || this.peerConnected;
      this._stopPingLoop();
      this.connected = false;
      this.peerConnected = false;
      this.pingMs = null;
      if (wasConnected) {
        this._emit('peer_left', { reason: 'p2p_closed' });
      }
    });

    dc.addEventListener('error', () => {
      if (this._dc !== dc) return;
      this._emit('error', { message: 'P2P DataChannel error.', code: 'P2P_DC_ERROR' });
    });
  }

  async createP2POffer() {
    this.close();
    const pc = this._createPeerConnection();
    this._pc = pc;
    this.mode = 'p2p';
    this.role = 'host';
    this.roomCode = 'P2P';

    const dc = pc.createDataChannel('friend-fighters', { ordered: true });
    this._bindDataChannel(dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, ICE_GATHER_TIMEOUT_MS);

    if (!pc.localDescription || !pc.localDescription.sdp) {
      throw new Error('Failed to generate P2P offer.');
    }
    return encodeSignalCode('FF1:', pc.localDescription.sdp);
  }

  async acceptP2POffer(offerCode) {
    const sdp = await decodeSignalCode('FF1:', offerCode);
    this.close();

    const pc = this._createPeerConnection();
    this._pc = pc;
    this.mode = 'p2p';
    this.role = 'guest';
    this.roomCode = 'P2P';

    pc.addEventListener('datachannel', (ev) => {
      if (this._pc !== pc) return;
      this._bindDataChannel(ev.channel);
    });

    await pc.setRemoteDescription({ type: 'offer', sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc, ICE_GATHER_TIMEOUT_MS);

    if (!pc.localDescription || !pc.localDescription.sdp) {
      throw new Error('Failed to generate P2P answer.');
    }
    return encodeSignalCode('FF2:', pc.localDescription.sdp);
  }

  async completeP2PAnswer(answerCode) {
    if (!this._pc || this.mode !== 'p2p' || this.role !== 'host') {
      throw new Error('Create a P2P Offer first before pasting an Answer code.');
    }
    const sdp = await decodeSignalCode('FF2:', answerCode);
    await this._pc.setRemoteDescription({ type: 'answer', sdp });

    if (this._dc && this._dc.readyState === 'open') {
      return { mode: 'p2p', role: 'host', connected: true };
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this._pendingP2POpen) {
          this._pendingP2POpen = null;
          reject(new Error('Timed out waiting for peer to connect. Verify the answer code and try again.'));
        }
      }, P2P_CONNECT_TIMEOUT_MS);

      this._pendingP2POpen = {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
    });
  }

  // -------------------------------------------------------------------------
  // Unified Messaging & Ping
  // -------------------------------------------------------------------------

  send(type, payload = {}) {
    if (!type) return false;

    if (this.mode === 'peerjs' && this._peerConn && this._peerConn.open) {
      try {
        this._peerConn.send({ type, payload });
        return true;
      } catch {
        return false;
      }
    }

    const raw = JSON.stringify({ type, payload });

    if (this.mode === 'ws' && this._ws && this._ws.readyState === 1) {
      try {
        this._ws.send(raw);
        return true;
      } catch {
        return false;
      }
    }

    if (this.mode === 'p2p' && this._dc && this._dc.readyState === 'open') {
      try {
        this._dc.send(raw);
        return true;
      } catch {
        return false;
      }
    }

    return false;
  }

  _handlePeerMessage(msg) {
    if (msg.type === 'ping') {
      const t = msg.payload && typeof msg.payload.t === 'number' ? msg.payload.t : msg.t || Date.now();
      this.send('pong', { t });
      return;
    }

    if (msg.type === 'pong') {
      const t = msg.payload && typeof msg.payload.t === 'number' ? msg.payload.t : msg.t;
      if (typeof t === 'number') {
        const rtt = Math.max(1, Math.round(Date.now() - t));
        this.pingMs = rtt;
        this._emit('latency', rtt);
      }
      return;
    }

    this._emit('message', {
      type: msg.type,
      payload: msg.payload !== undefined ? msg.payload : {},
    });
  }

  _startPingLoop() {
    this._stopPingLoop();
    const sendPing = () => {
      if (!this.peerConnected) return;
      this.send('ping', { t: Date.now() });
    };
    sendPing();
    this._pingInterval = setInterval(sendPing, PING_INTERVAL_MS);
  }

  _stopPingLoop() {
    if (this._pingInterval !== null) {
      clearInterval(this._pingInterval);
      this._pingInterval = null;
    }
  }

  // -------------------------------------------------------------------------
  // Cleanup
  // -------------------------------------------------------------------------

  close() {
    this._stopPingLoop();

    if (this._pendingP2POpen) {
      const { reject } = this._pendingP2POpen;
      this._pendingP2POpen = null;
      try {
        reject(new Error('Connection closed.'));
      } catch {
        // ignore
      }
    }

    if (this._peerConn) {
      const conn = this._peerConn;
      this._peerConn = null;
      try {
        conn.close();
      } catch {
        // ignore
      }
    }

    if (this._peer) {
      const peer = this._peer;
      this._peer = null;
      try {
        peer.destroy();
      } catch {
        // ignore
      }
    }

    if (this._ws) {
      const ws = this._ws;
      this._ws = null;
      try {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'leave' }));
        }
        ws.close();
      } catch {
        // ignore
      }
    }

    if (this._dc) {
      const dc = this._dc;
      this._dc = null;
      try {
        dc.close();
      } catch {
        // ignore
      }
    }

    if (this._pc) {
      const pc = this._pc;
      this._pc = null;
      try {
        pc.close();
      } catch {
        // ignore
      }
    }

    this.connected = false;
    this.peerConnected = false;
    this.mode = null;
    this.role = null;
    this.roomCode = null;
    this.pingMs = null;
  }
}
