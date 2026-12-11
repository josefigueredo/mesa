// WebRTC P2P con PeerJS. Usa el servidor de señalización público de PeerJS
// (0.peerjs.com) salvo que configures otro en CONFIG.PEER_OPTIONS.
// Una vez conectados, los datos van directo entre los celulares.
import { Emitter } from '../../emitter.js';

export class PeerTransport extends Emitter {
  kind = 'peer';
  conns = new Map();
  peer = null;

  constructor({ appId, peerOptions = {}, timeoutMs = 12000 }) {
    super();
    this.appId = appId;
    this.peerOptions = peerOptions;
    this.timeoutMs = timeoutMs;
  }

  #hostId(room) { return `${this.appId}-${room}`; }

  #createPeer(id) {
    if (!window.Peer) throw new Error('PeerJS no cargó (vendor/peerjs.min.js)');
    const peer = id ? new window.Peer(id, this.peerOptions) : new window.Peer(this.peerOptions);
    // Si se cae la señalización, las conexiones ya abiertas siguen vivas; reconectamos igual.
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
    return (this.peer = peer);
  }

  /** timeoutMessage(): texto del error si se agota el tiempo (puede depender de en qué paso quedó). */
  #withTimeout(executor, peer, timeoutMessage = () => 'Tiempo de conexión agotado') {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn) => (v) => { if (!settled) { settled = true; clearTimeout(t); fn(v); } };
      const t = setTimeout(() => { done(reject)(new Error(timeoutMessage())); peer.destroy(); }, this.timeoutMs);
      executor(done(resolve), done(reject), () => settled);
    });
  }

  host(room) {
    const peer = this.#createPeer(this.#hostId(room));
    return this.#withTimeout((resolve, reject, settled) => {
      peer.on('open', resolve);
      peer.on('connection', (conn) => this.#wire(conn));
      peer.on('error', (err) => {
        if (settled()) return this.emit('error', err);
        reject(err.type === 'unavailable-id' ? new Error('Ese código de sala ya está en uso') : err);
      });
    }, peer);
  }

  join(room) {
    const peer = this.#createPeer();
    // Dos pasos: 1) contactar al servidor de señalización de PeerJS, 2) abrir la conexión
    // directa (WebRTC). El 2 es el que falla con datos móviles si no hay servidor TURN.
    let step = 'signaling';
    let iceWatch;
    const p2pError = () => new Error(
      'No se pudo abrir la conexión directa entre los dispositivos. Suele pasar cuando uno usa datos móviles: ' +
      'probá con los dos en la misma Wi-Fi.');
    return this.#withTimeout((resolve, reject, settled) => {
      peer.on('open', () => {
        step = 'p2p';
        const conn = peer.connect(this.#hostId(room), { reliable: true, serialization: 'json' });
        this.#wire(conn);
        conn.on('open', () => { clearInterval(iceWatch); resolve(peer.id); });
        // Si la negociación ICE falla, avisar enseguida en vez de esperar todo el timeout.
        iceWatch = setInterval(() => {
          if (settled()) return clearInterval(iceWatch);
          if (conn.peerConnection?.iceConnectionState === 'failed') {
            clearInterval(iceWatch);
            peer.destroy();
            reject(p2pError());
          }
        }, 300);
      });
      peer.on('error', (err) => {
        if (settled()) return this.emit('error', err);
        clearInterval(iceWatch);
        if (err.type === 'peer-unavailable') return reject(new Error('No existe la sala (¿el anfitrión cerró la página?)'));
        if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
          return reject(new Error('No se pudo contactar al servidor de conexión (PeerJS). Revisá la conexión a internet.'));
        }
        reject(err);
      });
    }, peer, () => {
      clearInterval(iceWatch);
      return step === 'signaling'
        ? 'No se pudo contactar al servidor de conexión (PeerJS). Revisá la conexión a internet.'
        : p2pError().message;
    });
  }

  #wire(conn) {
    const onOpen = () => { this.conns.set(conn.peer, conn); this.emit('peer-join', conn.peer); };
    conn.on('data', (data) => this.emit('message', conn.peer, data));
    conn.on('close', () => {
      if (this.conns.get(conn.peer) !== conn) return;
      this.conns.delete(conn.peer);
      this.emit('peer-leave', conn.peer);
    });
    conn.on('error', (err) => this.emit('error', err));
    if (conn.open) onOpen(); else conn.on('open', onOpen);
  }

  /** to = id de peer, o null/undefined para todos (el invitado sólo tiene al anfitrión). */
  send(to, msg) {
    const targets = to == null ? this.conns.values() : [this.conns.get(to)].filter(Boolean);
    for (const c of targets) if (c.open) c.send(msg);
  }

  close() { this.peer?.destroy(); this.conns.clear(); }
}
