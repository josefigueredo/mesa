// Server de desarrollo (y relay opcional para producción):
//   - sirve www/ por HTTP
//   - GET /lan.json → URL con la IP de LAN, para que el QR funcione desde otro celular
//   - WebSocket en /relay → relay de salas (transporte 'ws')
//
//   npm start            PORT=8080 por defecto
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 8080;
const ROOT = resolve(fileURLToPath(new URL('../www', import.meta.url)));
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function lanAddress() {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return null;
}

// ───────────── HTTP estático ─────────────

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/lan.json') {
    const ip = lanAddress();
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ url: ip ? `http://${ip}:${PORT}` : null }));
  }
  let path = normalize(decodeURIComponent(url.pathname));
  if (path.endsWith('/')) path += 'index.html';
  const file = join(ROOT, path);
  if (!file.startsWith(ROOT + sep)) { res.writeHead(403); return res.end(); }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
});

// ───────────── Relay WebSocket ─────────────
// cliente → server: {op:'host'|'join', room} · {op:'send', to|null, data}
// server → cliente: {op:'ok', id, hostId?} · {op:'error', message} · {op:'peer-join'|'peer-leave', id} · {op:'msg', from, data}

const rooms = new Map(); // room → { host: ws, guests: Map<id, ws> }
const wss = new WebSocketServer({ server, path: '/relay', maxPayload: 1 << 20 });
const out = (ws, m) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m));

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const room = typeof m.room === 'string' ? m.room.slice(0, 32) : null;

    if (m.op === 'host' && room && !ws.room) {
      if (rooms.has(room)) return out(ws, { op: 'error', message: 'Ese código de sala ya está en uso' });
      Object.assign(ws, { id: `h-${randomUUID()}`, room, isHost: true });
      rooms.set(room, { host: ws, guests: new Map() });
      return out(ws, { op: 'ok', id: ws.id });
    }

    if (m.op === 'join' && room && !ws.room) {
      const r = rooms.get(room);
      if (!r) return out(ws, { op: 'error', message: 'No existe la sala (¿el anfitrión cerró la página?)' });
      Object.assign(ws, { id: `g-${randomUUID()}`, room, isHost: false });
      r.guests.set(ws.id, ws);
      out(ws, { op: 'ok', id: ws.id, hostId: r.host.id });
      return out(r.host, { op: 'peer-join', id: ws.id });
    }

    if (m.op === 'send' && ws.room) {
      const r = rooms.get(ws.room);
      if (!r) return;
      const msg = { op: 'msg', from: ws.id, data: m.data };
      if (!ws.isHost) return out(r.host, msg); // los invitados sólo hablan con el anfitrión
      if (m.to == null) for (const g of r.guests.values()) out(g, msg);
      else { const g = r.guests.get(m.to); if (g) out(g, msg); }
    }
  });

  ws.on('close', () => {
    const r = ws.room && rooms.get(ws.room);
    if (!r) return;
    if (ws.isHost && r.host === ws) {
      rooms.delete(ws.room);
      for (const g of r.guests.values()) { out(g, { op: 'peer-leave', id: ws.id }); g.close(); }
    } else if (r.guests.delete(ws.id)) {
      out(r.host, { op: 'peer-leave', id: ws.id });
    }
  });
});

// Corta sockets muertos (celular que se bloqueó, perdió red, etc.)
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 15000);

server.listen(PORT, () => {
  const ip = lanAddress();
  console.log(`\n  Local:  http://localhost:${PORT}`);
  if (ip) console.log(`  LAN:    http://${ip}:${PORT}   ← el QR usa esta`);
  console.log(`  Relay:  ws://…:${PORT}/relay\n`);
});
