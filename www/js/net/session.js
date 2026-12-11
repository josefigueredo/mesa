// Sala de juego con anfitrión autoritativo.
//
//  - El anfitrión (quien muestra el QR) tiene el estado verdadero.
//  - Los invitados mandan "acciones"; el anfitrión las valida con game.validate,
//    las aplica con game.apply y difunde el estado completo ('sync').
//  - 'fx' son mensajes efímeros (cursores, animaciones, chat): no tocan el estado.
//
// Protocolo (msg.t):
//   G→H hello{clientId,name}   H→G welcome{seat}     H→* sync{room}
//   G→H action{action}         H→G reject{reason}    *→* fx{seat,data}
//   G→H restart                *→* ping{ts} / pong{ts}
//   G→H choose{gameId}         H→G notice{text}
//
// Fases de room.phase: 'lobby' (faltan jugadores) → 'picking' (eligiendo juego) → 'playing'.
// room.gameId dice qué juego de `games` está activo; se puede cambiar en cualquier momento.
import { Emitter } from '../emitter.js';

const clone = (o) => (o == null ? o : structuredClone(o));

export class Session extends Emitter {
  role = null;            // 'host' | 'guest'
  seat = null;            // asiento propio (null = espectador)
  room = { phase: 'lobby', gameId: null, players: [], game: null, seq: 0 };
  latency = null;

  /** games: { id: juego } · gameId: juego inicial (opcional; si falta, se elige al conectarse). */
  constructor({ transport, games, gameId = null, clientId, name }) {
    super();
    this.transport = transport;
    this.games = games;
    this.room.gameId = gameId;
    this.clientId = clientId;
    this.name = name;
    transport.on('error', (err) => this.emit('error', err));
  }

  get isHost() { return this.role === 'host'; }
  /** Juego activo (null mientras se elige). */
  get game() { return this.games[this.room.gameId] ?? null; }
  get #seats() { return Math.max(...Object.values(this.games).map((g) => g.maxPlayers)); }
  get #minPlayers() { return Math.min(...Object.values(this.games).map((g) => g.minPlayers)); }
  #seated() { return this.room.players.filter((p) => p.seat != null && p.connected); }
  get me() { return this.room.players.find((p) => p.clientId === this.clientId) ?? null; }

  // ───────────── Anfitrión ─────────────

  async host(code) {
    this.role = 'host';
    this.code = code;
    this.selfPeer = await this.transport.host(code);
    this.transport.on('message', (from, msg) => this.#onHostMessage(from, msg));
    this.transport.on('peer-leave', (peerId) => this.#onPeerLeave(peerId));
    this.seat = this.#upsertPlayer(this.clientId, this.name, this.selfPeer).seat;
    this.#startPinging();
    this.#maybeStart();
    this.#publish();
  }

  #upsertPlayer(clientId, name, peerId) {
    const players = this.room.players;
    let p = players.find((x) => x.clientId === clientId);
    if (p) { Object.assign(p, { name, peerId, connected: true }); return p; }
    const taken = new Set(players.map((x) => x.seat));
    let seat = null;
    for (let i = 0; i < this.#seats; i++) if (!taken.has(i)) { seat = i; break; }
    p = { clientId, name, peerId, seat, connected: true };
    players.push(p);
    return p;
  }

  #playerByPeer(peerId) { return this.room.players.find((p) => p.peerId === peerId && p.connected); }

  #onHostMessage(from, msg) {
    switch (msg?.t) {
      case 'hello': {
        const p = this.#upsertPlayer(String(msg.clientId), String(msg.name ?? 'Invitado').slice(0, 24), from);
        this.transport.send(from, { t: 'welcome', seat: p.seat });
        this.#maybeStart();
        this.#publish();
        this.emit('player-join', p);
        break;
      }
      case 'action': {
        const p = this.#playerByPeer(from);
        if (!p) return;
        const err = this.#apply(p.seat, msg.action);
        if (err) this.transport.send(from, { t: 'reject', reason: err });
        break;
      }
      case 'restart':
        if (this.#playerByPeer(from)?.seat != null) this.restart();
        break;
      case 'choose': {
        const p = this.#playerByPeer(from);
        const err = p ? this.#choose(p, msg.gameId) : 'No estás en la sala';
        if (err) this.transport.send(from, { t: 'reject', reason: err });
        break;
      }
      case 'fx': {
        const p = this.#playerByPeer(from);
        if (!p) return;
        this.transport.send(null, { t: 'fx', seat: p.seat, from: p.clientId, data: msg.data }); // re-difunde (N>2)
        this.emit('fx', p.seat, msg.data);
        break;
      }
      case 'ping': this.transport.send(from, { t: 'pong', ts: msg.ts }); break;
      case 'pong': this.#onPong(msg.ts); break;
    }
  }

  #onPeerLeave(peerId) {
    const p = this.room.players.find((x) => x.peerId === peerId);
    if (!p) return;
    p.connected = false;
    this.#publish();
    this.emit('player-leave', p);
  }

  #maybeStart() {
    if (this.room.phase !== 'lobby') return;
    if (this.#seated().length < (this.game?.minPlayers ?? this.#minPlayers)) return;
    if (this.game) this.#setupGame(); else this.room.phase = 'picking';
  }

  #setupGame() {
    const seated = this.#seated().filter((p) => p.seat < this.game.maxPlayers);
    this.room.game = this.game.setup({ players: seated.map(({ seat, name }) => ({ seat, name })) });
    this.room.phase = 'playing';
  }

  #choose(player, gameId) {
    if (player.seat == null) return 'Los espectadores no eligen juego';
    const g = this.games[gameId];
    if (!g) return 'Juego desconocido';
    const n = this.#seated().length;
    if (n < g.minPlayers) return `${g.name} necesita ${g.minPlayers} jugadores`;
    this.room.gameId = gameId;
    this.#setupGame();
    this.#publish();
    this.#notice(`${player.name} eligió ${g.name}`, player.clientId);
    return null;
  }

  /** Aviso de texto para todos (menos `exceptClientId`, que ya sabe lo que hizo). */
  #notice(text, exceptClientId) {
    for (const p of this.room.players) {
      if (!p.connected || p.clientId === exceptClientId) continue;
      if (p.clientId === this.clientId) this.emit('notice', text);
      else this.transport.send(p.peerId, { t: 'notice', text });
    }
  }

  #apply(seat, action) {
    if (this.room.phase !== 'playing') return 'La partida todavía no empezó';
    if (seat == null) return 'Sos espectador';
    const err = this.game.validate?.(this.room.game, action, seat);
    if (err) return err;
    this.room.game = this.game.apply(clone(this.room.game), action, seat);
    this.#publish();
    return null;
  }

  #publish() {
    this.room.seq++;
    this.transport.send(null, { t: 'sync', room: this.room });
    this.emit('sync', this.room);
  }

  // ───────────── Invitado ─────────────

  async join(code) {
    this.role = 'guest';
    this.code = code;
    let onWelcome;
    const welcomed = new Promise((res) => { onWelcome = res; });
    this.transport.on('message', (_from, msg) => this.#onGuestMessage(msg, onWelcome));
    this.transport.on('peer-leave', () => this.emit('disconnected'));
    this.transport.on('close', () => this.emit('disconnected'));
    await this.transport.join(code);
    this.transport.send(null, { t: 'hello', clientId: this.clientId, name: this.name });
    let timer;
    await Promise.race([
      welcomed,
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('El anfitrión no respondió')), 8000); }),
    ]).finally(() => clearTimeout(timer));
    this.#startPinging();
  }

  #onGuestMessage(msg, onWelcome) {
    switch (msg?.t) {
      case 'welcome': this.seat = msg.seat; onWelcome(); break;
      case 'sync':
        if (msg.room.seq <= this.room.seq) return; // fuera de orden
        this.room = msg.room;
        this.emit('sync', this.room);
        break;
      case 'reject': this.emit('reject', msg.reason); break;
      case 'notice': this.emit('notice', msg.text); break;
      case 'fx': if (msg.from !== this.clientId) this.emit('fx', msg.seat, msg.data); break;
      case 'ping': this.transport.send(null, { t: 'pong', ts: msg.ts }); break;
      case 'pong': this.#onPong(msg.ts); break;
    }
  }

  // ───────────── Ambos ─────────────

  /** Ejecuta una acción de juego como este jugador. */
  dispatch(action) {
    if (this.isHost) {
      const err = this.#apply(this.seat, action);
      if (err) this.emit('reject', err);
    } else {
      this.transport.send(null, { t: 'action', action });
    }
  }

  /** Mensaje efímero a los demás (no pasa por validate/apply). */
  fx(data) {
    if (this.isHost) this.transport.send(null, { t: 'fx', seat: this.seat, from: this.clientId, data });
    else this.transport.send(null, { t: 'fx', data });
  }

  /** Elegir o cambiar de juego (cualquier jugador sentado). Empieza una partida nueva. */
  chooseGame(gameId) {
    if (!this.isHost) return this.transport.send(null, { t: 'choose', gameId });
    const err = this.#choose(this.me, gameId);
    if (err) this.emit('reject', err);
  }

  /** Nueva partida del mismo juego. */
  restart() {
    if (!this.isHost) return this.transport.send(null, { t: 'restart' });
    this.room.phase = 'lobby';
    this.room.game = null;
    this.#maybeStart();
    this.#publish();
  }

  #startPinging() {
    this.pingTimer = setInterval(() => this.transport.send(null, { t: 'ping', ts: performance.now() }), 2000);
  }

  #onPong(ts) {
    this.latency = Math.round(performance.now() - ts);
    this.emit('latency', this.latency);
  }

  close() {
    clearInterval(this.pingTimer);
    this.transport.close();
  }
}
