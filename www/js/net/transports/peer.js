// WebRTC P2P con PeerJS. Usa el servidor de señalización público de PeerJS
// (0.peerjs.com) salvo que configures otro en CONFIG.PEER_OPTIONS.
// Una vez conectados, los datos van directo entre los celulares.
import { Emitter } from '../../emitter.js';

/**
 * Resumen de qué rutas probó WebRTC, para diagnosticar fallos (sin mostrar direcciones IP).
 * host(mdns) = IP local oculta tras un nombre .local · host(ip) = IP local real ·
 * srflx = IP pública vista por STUN · relay = servidor TURN.
 */
export async function iceSummary(pc) {
  if (!pc) return 'todavía no hubo negociación WebRTC';
  const loc = {}, rem = {};
  let pairs = 0, failed = 0, ok = 0;
  (await pc.getStats()).forEach((r) => {
    if (r.type === 'local-candidate' || r.type === 'remote-candidate') {
      const addr = String(r.address ?? '');
      const kind = r.candidateType === 'host' ? (addr === '' || addr.endsWith('.local') ? 'host(mdns)' : 'host(ip)') : r.candidateType;
      const bag = r.type === 'local-candidate' ? loc : rem;
      bag[kind] = (bag[kind] ?? 0) + 1;
    } else if (r.type === 'candidate-pair') {
      pairs++;
      if (r.state === 'failed') failed++;
      if (r.state === 'succeeded') ok++;
    }
  });
  const fmt = (b) => Object.entries(b).map(([k, v]) => `${k}×${v}`).join(', ') || 'ninguno';
  return `ICE ${pc.iceConnectionState} · propios: ${fmt(loc)} · del otro: ${fmt(rem)} · rutas probadas: ${pairs} (${failed} fallidas, ${ok} ok)`;
}

export class PeerTransport extends Emitter {
  kind = 'peer';
  conns = new Map();
  peer = null;

  constructor({ appId, peerOptions = {}, timeoutMs = 12000, getIceServers = null }) {
    super();
    this.appId = appId;
    this.peerOptions = peerOptions;
    this.getIceServers = getIceServers;
    this.timeoutMs = timeoutMs;
  }

  #hostId(room) { return `${this.appId}-${room}`; }

  async #createPeer(id) {
    if (!window.Peer) throw new Error('PeerJS no cargó (vendor/peerjs.min.js)');
    const opts = { ...this.peerOptions };
    if (this.getIceServers) opts.config = { ...opts.config, iceServers: await this.getIceServers() };
    const peer = id ? new window.Peer(id, opts) : new window.Peer(opts);
    // Si se cae la señalización, las conexiones ya abiertas siguen vivas; reconectamos igual.
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
    return (this.peer = peer);
  }

  /** onTimeout(): error (o texto) si se agota el tiempo; puede depender de en qué paso quedó. */
  #withTimeout(executor, peer, onTimeout = () => 'Tiempo de conexión agotado') {
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn) => (v) => { if (!settled) { settled = true; clearTimeout(t); fn(v); } };
      const t = setTimeout(() => {
        const e = onTimeout();
        done(reject)(e instanceof Error ? e : new Error(e));
        peer.destroy();
      }, this.timeoutMs);
      executor(done(resolve), done(reject), () => settled);
    });
  }

  async host(room) {
    const peer = await this.#createPeer(this.#hostId(room));
    return this.#withTimeout((resolve, reject, settled) => {
      peer.on('open', resolve);
      peer.on('connection', (conn) => { this.#wire(conn); this.#watchIncoming(conn); });
      peer.on('error', (err) => {
        if (settled()) return this.emit('error', err);
        reject(err.type === 'unavailable-id' ? new Error('Ese código de sala ya está en uso') : err);
      });
    }, peer);
  }

  async join(room) {
    const peer = await this.#createPeer();
    // Dos pasos: 1) contactar al servidor de señalización de PeerJS, 2) abrir la conexión
    // directa (WebRTC). El 2 es el que falla con datos móviles si no hay servidor TURN.
    let step = 'signaling';
    let iceWatch;
    let diag = '';
    const p2pError = () => Object.assign(new Error(
      'No se pudo abrir la conexión directa entre los dispositivos. Suele pasar con datos móviles o con routers ' +
      'que no dejan que los dispositivos se encuentren entre sí.'), { code: 'p2p', detail: diag });
    return this.#withTimeout((resolve, reject, settled) => {
      peer.on('open', () => {
        step = 'p2p';
        const conn = peer.connect(this.#hostId(room), { reliable: true, serialization: 'json' });
        this.#wire(conn);
        conn.on('open', () => { clearInterval(iceWatch); resolve(peer.id); });
        // Si la negociación ICE falla, avisar enseguida en vez de esperar todo el timeout.
        iceWatch = setInterval(() => {
          if (settled()) return clearInterval(iceWatch);
          iceSummary(conn.peerConnection).then((s) => { diag = s; }, () => {});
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
        : p2pError();
    });
  }

  /** Anfitrión: avisa cuando alguien intenta entrar y, si no llega a conectar, por qué. */
  #watchIncoming(conn) {
    this.emit('peer-connecting', conn.peer);
    const started = Date.now();
    let diag = '';
    const watch = setInterval(() => {
      if (conn.open) return clearInterval(watch);
      const pc = conn.peerConnection;
      iceSummary(pc).then((s) => { diag = s; }, () => {});
      if (pc?.iceConnectionState === 'failed' || Date.now() - started > this.timeoutMs) {
        clearInterval(watch);
        this.emit('peer-failed', conn.peer, diag);
        conn.close();
      }
    }, 500);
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
