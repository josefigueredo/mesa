// Hex: cada jugador intenta unir con una cadena de fichas sus dos lados del rombo.
// No hay empates. Regla del pastel: en su primer turno, el segundo jugador puede
// quedarse con la primera ficha del rival en vez de jugar.
import { BOARD_BG, CELL_BG, disc, ring, pulse, turnStatus, turnError, waiting } from './common.js';

const N = 9;
const S = 40;                       // radio del hexágono (hexágonos con lado plano arriba)
const SQ3 = Math.sqrt(3);
const W = 700, H = 1060;
const OX = (W - 1.5 * S * (N - 1)) / 2;
const OY = (H - SQ3 * S * 1.5 * (N - 1)) / 2;
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

const idx = (c, r) => r * N + c;
const colRow = (i) => [i % N, Math.floor(i / N)];
const center = (i) => { const [c, r] = colRow(i); return [OX + 1.5 * S * c, OY + SQ3 * S * (r + c / 2)]; };
const inside = (c, r) => c >= 0 && c < N && r >= 0 && r < N;

function neighbors(i) {
  const [c, r] = colRow(i);
  return DIRS.map(([dc, dr]) => [c + dc, r + dr]).filter(([a, b]) => inside(a, b)).map(([a, b]) => idx(a, b));
}

// Jugador 0 une la fila 0 con la fila N-1; jugador 1 une la columna 0 con la columna N-1.
const touchesStart = (seat, i) => (seat === 0 ? colRow(i)[1] === 0 : colRow(i)[0] === 0);
const touchesEnd = (seat, i) => (seat === 0 ? colRow(i)[1] === N - 1 : colRow(i)[0] === N - 1);

/** Camino ganador (lista de casillas) o null. */
export function winningPath(cells, seat) {
  const prev = new Map();
  const queue = [];
  for (let i = 0; i < N * N; i++) if (cells[i] === seat && touchesStart(seat, i)) { prev.set(i, -1); queue.push(i); }
  while (queue.length) {
    const i = queue.shift();
    if (touchesEnd(seat, i)) {
      const path = [];
      for (let k = i; k !== -1; k = prev.get(k)) path.push(k);
      return path;
    }
    for (const n of neighbors(i)) if (cells[n] === seat && !prev.has(n)) { prev.set(n, i); queue.push(n); }
  }
  return null;
}

function hexPath(ctx, x, y, r) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) ctx.lineTo(x + r * Math.cos((k * Math.PI) / 3), y + r * Math.sin((k * Math.PI) / 3));
  ctx.closePath();
}

function cellAt(x, y) {
  let best = -1, bestD = S * 0.9;
  for (let i = 0; i < N * N; i++) {
    const [cx, cy] = center(i);
    const d = Math.hypot(cx - x, cy - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

function drawEdge(ctx, from, to, [nx, ny], color) {
  const [x1, y1] = center(from), [x2, y2] = center(to);
  const o = S * 1.15;
  ctx.strokeStyle = color;
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1 + nx * o, y1 + ny * o);
  ctx.lineTo(x2 + nx * o, y2 + ny * o);
  ctx.stroke();
}

export default {
  name: 'Hex',
  description: 'Uní tus dos lados del rombo con una cadena de fichas. Nunca hay empate.',
  minPlayers: 2,
  maxPlayers: 2,
  world: { width: W, height: H },

  setup() {
    return { cells: Array(N * N).fill(null), turn: 0, moves: 0, winner: null, path: null, last: null, swapped: false };
  },

  moves(s) {
    if (s.winner != null) return [];
    const out = [];
    s.cells.forEach((v, i) => { if (v == null) out.push({ type: 'place', cell: i }); });
    if (s.moves === 1) out.push({ type: 'swap' });
    return out;
  },

  isOver: (s) => s.winner != null,

  validate(s, a, seat) {
    const err = turnError(s, seat);
    if (err) return err;
    if (a?.type === 'swap') return s.moves === 1 ? null : 'Sólo se puede cambiar en la primera respuesta';
    if (a?.type !== 'place') return 'Acción desconocida';
    if (!Number.isInteger(a.cell) || a.cell < 0 || a.cell >= N * N) return 'Casilla inválida';
    if (s.cells[a.cell] != null) return 'Casilla ocupada';
    return null;
  },

  apply(s, a, seat) {
    if (a.type === 'swap') {
      const i = s.cells.findIndex((v) => v != null);
      s.cells[i] = seat;
      s.swapped = true;
      s.last = i;
    } else {
      s.cells[a.cell] = seat;
      s.last = a.cell;
      const path = winningPath(s.cells, seat);
      if (path) { s.winner = seat; s.path = path; }
    }
    s.moves++;
    s.turn = 1 - seat;
    return s;
  },

  taps: (s, a) => [center(a.type === 'swap' ? s.cells.findIndex((v) => v != null) : a.cell)],

  pointer(s, e, view) {
    if (e.type !== 'down' || s.winner != null || view.seat !== s.turn) return null;
    const i = cellAt(e.x, e.y);
    if (i < 0) return null;
    if (s.cells[i] == null) return { type: 'place', cell: i };
    if (s.moves === 1 && s.cells[i] !== view.seat) return { type: 'swap' };
    return null;
  },

  status(s, view) {
    const canSwap = s.moves === 1 && s.turn === view.seat && s.winner == null;
    return turnStatus(s, view, { hint: canSwap ? 'podés quedarte con su ficha' : '' });
  },

  renderLobby(ctx, view) { waiting(ctx, W, H, view.now); },

  render(ctx, s, view) {
    const [c0, c1] = view.colors;
    // Bordes: jugador 0 arriba/abajo (diagonales), jugador 1 izquierda/derecha.
    drawEdge(ctx, idx(0, 0), idx(N - 1, 0), [0.5, -SQ3 / 2], c0);
    drawEdge(ctx, idx(0, N - 1), idx(N - 1, N - 1), [-0.5, SQ3 / 2], c0);
    drawEdge(ctx, idx(0, 0), idx(0, N - 1), [-1, 0], c1);
    drawEdge(ctx, idx(N - 1, 0), idx(N - 1, N - 1), [1, 0], c1);

    const myTurn = s.winner == null && view.seat === s.turn;
    const hover = myTurn && view.hover ? cellAt(view.hover.x, view.hover.y) : -1;
    const onPath = new Set(s.path ?? []);
    const p = pulse(view.now);

    for (let i = 0; i < N * N; i++) {
      const [x, y] = center(i);
      hexPath(ctx, x, y, S * 0.96);
      ctx.fillStyle = s.cells[i] == null ? (i === hover ? '#33415a' : CELL_BG) : BOARD_BG;
      ctx.fill();
      ctx.strokeStyle = BOARD_BG;
      ctx.lineWidth = 3;
      ctx.stroke();
      if (s.cells[i] != null) {
        disc(ctx, x, y, S * 0.68, view.colors[s.cells[i]]);
        if (onPath.has(i)) ring(ctx, x, y, S * 0.74, '#fff', 5);
        else if (i === s.last) ring(ctx, x, y, S * 0.18, 'rgba(255,255,255,.8)', 4);
        if (myTurn && s.moves === 1) ring(ctx, x, y, S * 0.8, `rgba(255,255,255,${p})`, 4);
      }
    }
  },

  rulesHtml: `
    <p>Tablero en forma de rombo de ${N}×${N}. Cada jugador tiene dos lados opuestos, marcados con su color.</p>
    <ul>
      <li>Por turno ponés una ficha en cualquier casilla libre. Las fichas no se mueven ni se capturan.</li>
      <li><b>Ganás</b> si formás una cadena de fichas tuyas, vecinas entre sí, que una tus dos lados.</li>
      <li>Nunca hay empate: cuando el tablero se llena, alguien sí o sí unió sus lados.</li>
      <li><b>Regla del pastel:</b> como empezar da ventaja, en su primer turno el segundo jugador puede tocar la ficha rival para quedársela (pasa a ser de su color) en lugar de jugar.</li>
    </ul>`,
};
