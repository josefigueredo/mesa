// Relay WebSocket propio (ver server/server.js). Útil en LAN, para depurar,
// o cuando WebRTC no logra atravesar el NAT de los datos móviles.
import { Emitter } from '../../emitter.js';

export class WsTransport extends Emitter {
  kind = 'ws';
  ws = null;

  constructor({ url, timeoutMs = 12000 }) {
    super();
    this.url = url;
    this.timeoutMs = timeoutMs;
  }

  /** ¿Hay un relay escuchando en url? */
  static probe(url, ms = 1500) {
    return new Promise((resolve) => {
      let ws;
      try { ws = new WebSocket(url); } catch { return resolve(false); }
      const t = setTimeout(() => { ws.close(); resolve(false); }, ms);
      ws.onopen = () => { clearTimeout(t); ws.close(); resolve(true); };
      ws.onerror = () => { clearTimeout(t); resolve(false); };
    });
  }

  #start(op, room) {
    return new Promise((resolve, reject) => {
      let ready = false;
      const ws = (this.ws = new WebSocket(this.url));
      const t = setTimeout(() => { ws.close(); reject(new Error('No se pudo conectar al relay')); }, this.timeoutMs);
      ws.onopen = () => ws.send(JSON.stringify({ op, room }));
      ws.onerror = () => { if (!ready) { clearTimeout(t); reject(new Error('No se pudo conectar al relay')); } };
      ws.onclose = () => {
        clearTimeout(t);
        if (!ready) reject(new Error('El relay cerró la conexión'));
        else this.emit('close');
      };
      ws.onmessage = (e) => {
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        switch (m.op) {
          case 'ok':
            ready = true; clearTimeout(t);
            resolve(m.id);
            if (m.hostId) this.emit('peer-join', m.hostId);
            break;
          case 'error':
            if (!ready) { clearTimeout(t); reject(new Error(m.message)); } else this.emit('error', new Error(m.message));
            break;
          case 'peer-join': this.emit('peer-join', m.id); break;
          case 'peer-leave': this.emit('peer-leave', m.id); break;
          case 'msg': this.emit('message', m.from, m.data); break;
        }
      };
    });
  }

  host(room) { return this.#start('host', room); }
  join(room) { return this.#start('join', room); }

  send(to, data) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ op: 'send', to: to ?? null, data }));
  }

  close() { this.ws?.close(); }
}
