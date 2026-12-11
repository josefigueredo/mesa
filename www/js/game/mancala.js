// Mancala (variante Kalah, 6 hoyos × 4 semillas): sembrar semillas y juntar
// la mayor cantidad en tu granero.
//
// Índices: 0-5 hoyos del jugador 0, 6 su granero; 7-12 hoyos del jugador 1, 13 su granero.
import { BOARD_BG, CELL_BG, rrect, text, ring, turnStatus, turnError, waiting, scoreFor } from './common.js';

const PITS = 6;
const SEEDS = 4;
const W = 600, H = 1100;
const store = (seat) => seat * 7 + 6;
const pitsOf = (seat) => Array.from({ length: PITS }, (_, j) => seat * 7 + j);
const ownerOf = (i) => (i < 7 ? 0 : 1);
const opposite = (i) => 12 - i;

// ───────────── Geometría (desde el punto de vista de quien mira) ─────────────
// Mis hoyos van por la derecha de arriba hacia abajo y terminan en mi granero (abajo);
// los del rival suben por la izquierda hasta su granero (arriba).
const COL_L = 170, COL_R = 430, ROW0 = 300, ROW_H = 100, PIT_R = 44;

function pitPos(i, me) {
  const j = i % 7;
  return ownerOf(i) === me ? [COL_R, ROW0 + j * ROW_H] : [COL_L, ROW0 + (PITS - 1 - j) * ROW_H];
}
const storeRect = (seat, me) => (seat === me ? [110, 880, 380, 120] : [110, 100, 380, 120]);

// Posiciones de semillas estables (espiral) para que no "salten" entre cuadros.
const SEED_POS = Array.from({ length: 40 }, (_, k) => {
  const a = k * 2.399963, r = 7.2 * Math.sqrt(k + 0.6);
  return [Math.cos(a) * r, Math.sin(a) * r];
});
const SEED_COLORS = ['#f4d58d', '#e7a977', '#c9e4ca', '#d7c4f2', '#f2b5c4'];

function drawSeeds(ctx, x, y, n, maxR) {
  for (let k = 0; k < Math.min(n, SEED_POS.length); k++) {
    const [dx, dy] = SEED_POS[k];
    if (Math.hypot(dx, dy) > maxR) break;
    ctx.fillStyle = SEED_COLORS[k % SEED_COLORS.length];
    ctx.beginPath(); ctx.arc(x + dx, y + dy, 6, 0, Math.PI * 2); ctx.fill();
  }
}

export default {
  name: 'Mancala',
  description: 'Sembrá semillas por los hoyos y juntá más que el rival en tu granero.',
  minPlayers: 2,
  maxPlayers: 2,
  world: { width: W, height: H },

  setup() {
    const pits = Array(14).fill(SEEDS);
    pits[6] = pits[13] = 0;
    return { pits, turn: 0, winner: null, again: false, sown: [], captured: null };
  },

  moves(s) {
    if (s.winner != null) return [];
    return pitsOf(s.turn).filter((i) => s.pits[i] > 0).map((pit) => ({ type: 'sow', pit }));
  },

  isOver: (s) => s.winner != null,

  validate(s, a, seat) {
    const err = turnError(s, seat);
    if (err) return err;
    if (a?.type !== 'sow' || !pitsOf(seat).includes(a.pit)) return 'Elegí uno de tus hoyos';
    if (s.pits[a.pit] === 0) return 'Ese hoyo está vacío';
    return null;
  },

  apply(s, a, seat) {
    const p = s.pits;
    let seeds = p[a.pit], i = a.pit;
    p[a.pit] = 0;
    s.sown = [];
    s.captured = null;
    while (seeds > 0) {
      i = (i + 1) % 14;
      if (i === store(1 - seat)) continue; // el granero rival se saltea
      p[i]++; seeds--;
      s.sown.push(i);
    }
    s.again = i === store(seat);
    // Captura: la última semilla cae en un hoyo propio vacío y enfrente hay semillas.
    if (!s.again && ownerOf(i) === seat && i !== store(seat) && p[i] === 1 && p[opposite(i)] > 0) {
      p[store(seat)] += p[i] + p[opposite(i)];
      s.captured = [i, opposite(i)];
      p[i] = p[opposite(i)] = 0;
    }
    // Fin: si un lado queda vacío, cada uno guarda lo que le queda en su lado.
    const empty = (q) => pitsOf(q).every((k) => p[k] === 0);
    if (empty(0) || empty(1)) {
      for (const q of [0, 1]) for (const k of pitsOf(q)) { p[store(q)] += p[k]; p[k] = 0; }
      s.again = false;
      s.winner = p[6] === p[13] ? 'draw' : p[6] > p[13] ? 0 : 1;
      return s;
    }
    s.turn = s.again ? seat : 1 - seat;
    return s;
  },

  taps: (s, a, view) => [pitPos(a.pit, view.seat ?? 0)],

  pointer(s, e, view) {
    if (e.type !== 'down' || s.winner != null || view.seat !== s.turn) return null;
    for (const i of pitsOf(view.seat)) {
      const [x, y] = pitPos(i, view.seat);
      if (Math.hypot(e.x - x, e.y - y) < PIT_R * 1.25 && s.pits[i] > 0) return { type: 'sow', pit: i };
    }
    return null;
  },

  status(s, view) {
    return turnStatus(s, view, {
      score: scoreFor(view, s.pits[6], s.pits[13]),
      again: s.again && s.turn === view.seat,
    });
  },

  renderLobby(ctx, view) { waiting(ctx, W, H, view.now); },

  render(ctx, s, view) {
    const me = view.seat ?? 0;
    const myTurn = s.winner == null && view.seat === s.turn;
    const sown = new Set(s.sown);
    const captured = new Set(s.captured ?? []);

    rrect(ctx, 40, 60, W - 80, H - 120, 60);
    ctx.fillStyle = BOARD_BG;
    ctx.fill();

    for (const seat of [0, 1]) {
      const [x, y, w, h] = storeRect(seat, me);
      rrect(ctx, x, y, w, h, 56);
      ctx.fillStyle = CELL_BG;
      ctx.fill();
      ctx.strokeStyle = view.colors[seat];
      ctx.lineWidth = sown.has(store(seat)) ? 8 : 4;
      ctx.stroke();
      text(ctx, s.pits[store(seat)], x + w / 2, y + h / 2, { size: 56, weight: 700 });
    }

    for (let i = 0; i < 14; i++) {
      if (i === 6 || i === 13) continue;
      const [x, y] = pitPos(i, me);
      const owner = ownerOf(i);
      const playable = myTurn && owner === me && s.pits[i] > 0;
      ctx.fillStyle = CELL_BG;
      ctx.beginPath(); ctx.arc(x, y, PIT_R, 0, Math.PI * 2); ctx.fill();
      ring(ctx, x, y, PIT_R, playable ? view.colors[me] : 'rgba(255,255,255,.12)', playable ? 5 : 3);
      if (captured.has(i)) ring(ctx, x, y, PIT_R + 8, '#ff3b3b', 4);
      else if (sown.has(i)) ring(ctx, x, y, PIT_R + 8, 'rgba(255,255,255,.35)', 3);
      drawSeeds(ctx, x, y, s.pits[i], PIT_R - 8);
      // número del lado de afuera de la columna
      const nx = x === COL_R ? COL_R + 90 : COL_L - 90;
      text(ctx, s.pits[i], nx, y, { size: 30, color: owner === me ? '#fff' : 'rgba(255,255,255,.6)' });
    }
  },

  rulesHtml: `
    <p>Cada jugador tiene ${PITS} hoyos (con ${SEEDS} semillas cada uno) y un granero. Tus hoyos son los de la derecha y tu granero el de abajo.</p>
    <ul>
      <li><b>Sembrar:</b> elegís uno de tus hoyos, sacás todas sus semillas y las vas dejando de a una en los hoyos siguientes, en sentido del recorrido, incluido tu granero. El granero rival se saltea.</li>
      <li><b>Turno extra:</b> si la última semilla cae en tu granero, volvés a jugar.</li>
      <li><b>Captura:</b> si la última semilla cae en un hoyo tuyo que estaba vacío y el hoyo de enfrente tiene semillas, te llevás todas (las de los dos hoyos) a tu granero.</li>
      <li><b>Fin:</b> cuando uno de los dos lados se queda sin semillas, cada jugador guarda en su granero las que quedan de su lado. Gana quien tiene más.</li>
    </ul>`,
};
