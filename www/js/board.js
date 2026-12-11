// Canvas compartido: escala el "mundo" lógico del juego (game.world) a la pantalla,
// traduce toques a coordenadas del mundo y dibuja los cursores de los demás.
// El juego en sí sólo implementa render() y pointer() en coordenadas del mundo.
// El juego activo sale de session.game en cada cuadro, así que se puede cambiar en caliente.

const CURSOR_TTL = 2500;
const SEAT_COLORS = ['#ff6b4a', '#3ec7c2', '#f5c542', '#9b7bff'];
export const seatColor = (seat) => SEAT_COLORS[seat % SEAT_COLORS.length] ?? '#aaa';

export class Board {
  hover = null;
  cursors = new Map(); // seat → {x,y,t}
  #lastFx = 0;

  constructor(canvas, { session }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.session = session;
    this.world = session.game?.world ?? { width: 1000, height: 1000 };

    new ResizeObserver(() => requestAnimationFrame(() => this.#resize())).observe(canvas);
    this.#resize();

    canvas.addEventListener('pointerdown', (e) => this.#pointer('down', e));
    canvas.addEventListener('pointermove', (e) => this.#pointer('move', e));
    canvas.addEventListener('pointerup', (e) => this.#pointer('up', e));
    canvas.addEventListener('pointercancel', (e) => this.#pointer('up', e));
    canvas.addEventListener('pointerleave', () => { this.hover = null; });

    session.on('fx', (seat, data) => {
      if (data?.k === 'cursor') this.cursors.set(seat, { x: data.x, y: data.y, t: performance.now() });
    });

    const loop = (now) => { this.#draw(now); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  #resize() {
    const dpr = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const scale = Math.min(w / this.world.width, h / this.world.height);
    this.view = {
      dpr, scale,
      ox: (w - this.world.width * scale) / 2,
      oy: (h - this.world.height * scale) / 2,
    };
  }

  /** Coordenadas del mundo → coordenadas de pantalla (para pruebas y ayudas visuales). */
  toClient(x, y) {
    const r = this.canvas.getBoundingClientRect();
    const { scale, ox, oy } = this.view;
    return { x: r.left + ox + x * scale, y: r.top + oy + y * scale };
  }

  toWorld(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const { scale, ox, oy } = this.view;
    return { x: (clientX - r.left - ox) / scale, y: (clientY - r.top - oy) / scale };
  }

  #ctxView(now) {
    const { room, seat } = this.session;
    return { seat, players: room.players, phase: room.phase, hover: this.hover, now, colors: SEAT_COLORS };
  }

  #pointer(type, e) {
    const p = this.toWorld(e.clientX, e.clientY);
    if (type === 'down') this.canvas.setPointerCapture?.(e.pointerId);
    this.hover = p;

    // Cursor compartido, limitado a ~20 mensajes/s.
    const now = performance.now();
    if (now - this.#lastFx > 50 || type !== 'move') {
      this.#lastFx = now;
      this.session.fx({ k: 'cursor', x: Math.round(p.x), y: Math.round(p.y) });
    }

    const { room } = this.session;
    if (room.phase !== 'playing') return;
    const action = this.session.game?.pointer?.(room.game, { type, ...p }, this.#ctxView(now));
    if (action) this.session.dispatch(action);
  }

  #draw(now) {
    const { ctx } = this;
    const game = this.session.game;
    if (game && game.world !== this.world) { this.world = game.world; this.cursors.clear(); this.#resize(); }
    const { dpr, scale, ox, oy } = this.view;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);

    const { room } = this.session;
    if (room.phase === 'playing' && room.game && game) {
      game.render(ctx, room.game, this.#ctxView(now));
    } else {
      game?.renderLobby?.(ctx, this.#ctxView(now));
    }

    for (const [seat, c] of this.cursors) {
      const age = now - c.t;
      if (age > CURSOR_TTL) { this.cursors.delete(seat); continue; }
      ctx.globalAlpha = 1 - age / CURSOR_TTL;
      ctx.fillStyle = seatColor(seat);
      ctx.beginPath();
      ctx.arc(c.x, c.y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}
