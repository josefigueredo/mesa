// Dos pestañas del mismo navegador vía BroadcastChannel. Sin red: sólo para desarrollo.
import { Emitter } from '../../emitter.js';

const rid = () => Math.random().toString(36).slice(2, 10);

export class LocalTransport extends Emitter {
  kind = 'local';
  id = rid();
  peers = new Set();
  ch = null;

  constructor({ appId, timeoutMs = 3000 }) {
    super();
    this.appId = appId;
    this.timeoutMs = Math.min(timeoutMs, 3000);
  }

  #open(room) {
    this.ch = new BroadcastChannel(`${this.appId}:${room}`);
    this.ch.onmessage = (e) => this.#onMsg(e.data);
    addEventListener('pagehide', () => this.close());
  }

  #post(m) { this.ch?.postMessage({ ...m, from: this.id }); }

  #onMsg(m) {
    if (m.to && m.to !== this.id) return;
    switch (m.k) {
      case 'probe': if (this.isHost) this.#post({ k: 'here', to: m.from }); break;
      case 'here': this._onHere?.(); break;
      case 'join':
        if (!this.isHost) return;
        this.peers.add(m.from);
        this.#post({ k: 'accept', to: m.from });
        this.emit('peer-join', m.from);
        break;
      case 'accept': this.hostId = m.from; this.peers.add(m.from); this._onAccept?.(); break;
      case 'msg': if (this.peers.has(m.from)) this.emit('message', m.from, m.data); break;
      case 'bye': if (this.peers.delete(m.from)) this.emit('peer-leave', m.from); break;
    }
  }

  async host(room) {
    this.#open(room);
    const taken = await new Promise((res) => {
      this._onHere = () => res(true);
      this.#post({ k: 'probe' });
      setTimeout(() => res(false), 300);
    });
    if (taken) { this.close(); throw new Error('Ese código de sala ya está en uso'); }
    this.isHost = true;
    return this.id;
  }

  join(room) {
    this.#open(room);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('No existe la sala (¿está abierta en otra pestaña?)')), this.timeoutMs);
      this._onAccept = () => { clearTimeout(t); this.emit('peer-join', this.hostId); resolve(this.id); };
      this.#post({ k: 'join' });
    });
  }

  send(to, data) {
    const targets = to == null ? [...this.peers] : [to];
    for (const t of targets) this.#post({ k: 'msg', to: t, data });
  }

  close() {
    if (!this.ch) return;
    this.#post({ k: 'bye' });
    this.ch.close();
    this.ch = null;
  }
}
