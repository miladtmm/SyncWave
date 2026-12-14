'use strict';

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}
function roomCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/health' && request.method === 'GET') {
      return json({ ok: true, name: 'SyncWave', mode: 'cloudflare', serverId: 'cloudflare-edge' });
    }
    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      const code = roomCode();
      return json({ code, joinUrl: '/?room=' + code }, 201);
    }
    if (url.pathname === '/ws') {
      const code = String(url.searchParams.get('code') || '').toUpperCase();
      if (!/^[A-F0-9]{8}$/.test(code)) return json({ error: 'کد اتاق معتبر نیست.' }, 400);
      const id = env.ROOMS.idFromName(code);
      return env.ROOMS.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

export class Room {
  constructor(state) {
    this.state = state;
    this.clients = new Map();
    for (const socket of state.getWebSockets()) {
      const saved = socket.deserializeAttachment();
      if (saved && saved.id) this.clients.set(saved.id, { ...saved, socket });
    }
  }

  snapshot() {
    const devices = Array.from(this.clients.values()).map(c => ({
      id: c.id, name: c.name,
      sha256: c.selection ? c.selection.sha256 : null,
      trackName: c.selection ? c.selection.name : null,
      ready: !!(c.selection && c.selection.ready)
    }));
    const selected = devices.filter(d => d.sha256);
    const sameFile = devices.length > 0 && selected.length === devices.length &&
      devices.every(d => d.sha256 === devices[0].sha256);
    const ready = devices.filter(d => d.ready).length;
    return {
      type: 'room_state', total: devices.length, ready,
      sameFile, allReady: sameFile && ready === devices.length,
      track: sameFile ? { sha256: devices[0].sha256, name: devices[0].trackName } : null,
      devices
    };
  }

  send(socket, payload) {
    try { socket.send(JSON.stringify(payload)); } catch (_) {}
  }
  broadcast(payload) {
    for (const client of this.clients.values()) this.send(client.socket, payload);
  }
  broadcastPeers() {
    this.broadcast({ type: 'peers', peers: Array.from(this.clients.values()).map(c => ({ id: c.id, name: c.name })) });
  }
  broadcastState() { this.broadcast(this.snapshot()); }
  save(client) {
    client.socket.serializeAttachment({ id: client.id, name: client.name, selection: client.selection });
    this.clients.set(client.id, client);
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const pair = new WebSocketPair();
    const clientSocket = pair[0];
    const serverSocket = pair[1];
    this.state.acceptWebSocket(serverSocket);
    const client = { id: crypto.randomUUID(), name: 'دستگاه جدید', socket: serverSocket, selection: null };
    this.save(client);
    this.send(serverSocket, {
      type: 'welcome', clientId: client.id,
      peers: Array.from(this.clients.values()).map(c => ({ id: c.id, name: c.name })),
      roomState: this.snapshot()
    });
    this.broadcastPeers();
    this.broadcastState();
    return new Response(null, { status: 101, webSocket: clientSocket });
  }

  webSocketMessage(serverSocket, rawMessage) {
    const saved = serverSocket.deserializeAttachment();
    if (!saved || !saved.id) return;
    const client = { ...saved, socket: serverSocket };
    let message;
    try {
      const raw = typeof rawMessage === 'string' ? rawMessage : new TextDecoder().decode(rawMessage);
      message = JSON.parse(raw);
    } catch (_) { return; }
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'hello') {
      client.name = String(message.name || 'دستگاه').slice(0, 40);
      this.save(client); this.broadcastPeers(); this.broadcastState(); return;
    }
    if (message.type === 'clock:ping') {
      const received = Date.now();
      this.send(serverSocket, {
        type: 'clock:pong', id: message.id, clientSentAt: message.clientSentAt,
        serverReceived: received, serverSent: Date.now()
      });
      return;
    }
    if (message.type === 'track_clear') {
      client.selection = null; this.save(client); this.broadcastState(); return;
    }
    if (message.type === 'track_select') {
      const hash = String(message.sha256 || '').toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(hash)) {
        this.send(serverSocket, { type: 'selection_rejected', reason: 'invalid_hash' }); return;
      }
      const size = Number(message.size);
      const name = String(message.name || 'music').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 120);
      client.selection = {
        sha256: hash, name: name || 'music',
        size: Number.isSafeInteger(size) && size >= 0 ? size : 0,
        ready: false, duration: 0
      };
      this.save(client); this.broadcastState(); return;
    }
    if (message.type === 'track_ready') {
      if (client.selection && String(message.sha256 || '').toLowerCase() === client.selection.sha256) {
        const duration = Number(message.duration);
        client.selection.ready = true;
        client.selection.duration = Number.isFinite(duration) && duration > 0 ? duration : 0;
        this.save(client); this.broadcastState();
      }
      return;
    }
    if (message.type === 'control') {
      if (message.action === 'play') {
        const room = this.snapshot();
        const mismatch = room.devices.length > 0 && room.devices.every(d => !!d.sha256) && !room.sameFile;
        if (!room.allReady || !room.track || String(message.sha256 || '').toLowerCase() !== room.track.sha256) {
          this.send(serverSocket, {
            type: 'control_rejected', reason: mismatch ? 'track_mismatch' : 'not_ready',
            devices: room.devices.filter(d => !d.ready || !room.track || d.sha256 !== room.track.sha256).map(d => d.name)
          });
          return;
        }
        this.broadcast({
          type: 'control', action: 'play', sha256: room.track.sha256,
          position: Math.max(0, Number(message.position) || 0), serverAt: Date.now() + 4500
        });
        return;
      }
      if (message.action === 'pause' || message.action === 'stop') {
        this.broadcast({
          type: 'control', action: message.action, sha256: message.sha256 || null,
          position: Math.max(0, Number(message.position) || 0), serverAt: Date.now() + 700
        });
      }
    }
  }

  webSocketClose(serverSocket) {
    const saved = serverSocket.deserializeAttachment();
    if (saved && saved.id) this.clients.delete(saved.id);
    this.broadcastPeers(); this.broadcastState();
  }
  webSocketError(serverSocket) {
    const saved = serverSocket.deserializeAttachment();
    if (saved && saved.id) this.clients.delete(saved.id);
    this.broadcastPeers(); this.broadcastState();
  }
}
