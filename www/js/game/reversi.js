// Reversi 8×8: encerrá fichas rivales entre dos tuyas para darlas vuelta.
import { BOARD_BG, CELL_BG, rrect, disc, ring, pulse, turnStatus, turnError, waiting, scoreFor } from './common.js';

const N = 8;
const W = 1000, H = 1000;
const CELL = 110;
const O = (W - N * CELL) / 2;
const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

const center = (i) => [O + (i % N) * CELL + CELL / 2, O + Math.floor(i / N) * CELL + CELL / 2];

/** Fichas que se darían vuelta si `seat` juega en i (vacío si no es jugada legal). */
export function flips(cells, i, seat) {
  if (cells[i] != null) return [];
  const c0 = i % N, r0 = Math.floor(i / N);
  const out = [];
  for (const [dc, dr] of DIRS) {
    const line = [];
    let c = c0 + dc, r = r0 + dr;
    while (c >= 0 && c < N && r >= 0 && r < N && cells[r * N + c] === 1 - seat) {
      line.push(r * N + c);
      c += dc; r += dr;
    }
    if (line.length && c >= 0 && c < N && r >= 0 && r < N && cells[r * N + c] === seat) out.push(...line);
  }
  return out;
}

const legalCells = (cells, seat) => cells.map((_, i) => i).filter((i) => flips(cells, i, seat).length > 0);
const count = (cells, seat) => cells.filter((v) => v === seat).length;

export default {
  name: 'Reversi',
  description: 'Encerrá fichas rivales entre dos tuyas para darlas vuelta. Gana quien tiene más.',
  minPlayers: 2,
  maxPlayers: 2,
  world: { width: W, height: H },

  setup() {
    const cells = Array(N * N).fill(null);
    const m = N / 2;
    cells[(m - 1) * N + (m - 1)] = cells[m * N + m] = 1;
    cells[(m - 1) * N + m] = cells[m * N + (m - 1)] = 0;
    return { cells, turn: 0, winner: null, last: null, flipped: [], passed: null };
  },

  moves(s) {
    return s.winner != null ? [] : legalCells(s.cells, s.turn).map((cell) => ({ type: 'place', cell }));
  },

  isOver: (s) => s.winner != null,

  validate(s, a, seat) {
    const err = turnError(s, seat);
    if (err) return err;
    if (a?.type !== 'place' || !Number.isInteger(a.cell) || a.cell < 0 || a.cell >= N * N) return 'Casilla inválida';
    if (!flips(s.cells, a.cell, seat).length) return 'Tenés que encerrar al menos una ficha rival';
    return null;
  },

  apply(s, a, seat) {
    const f = flips(s.cells, a.cell, seat);
    s.cells[a.cell] = seat;
    for (const i of f) s.cells[i] = seat;
    s.last = a.cell;
    s.flipped = f;
    s.passed = null;
    const next = 1 - seat;
    if (legalCells(s.cells, next).length) s.turn = next;
    else if (legalCells(s.cells, seat).length) { s.turn = seat; s.passed = next; }
    else {
      const a0 = count(s.cells, 0), a1 = count(s.cells, 1);
      s.winner = a0 === a1 ? 'draw' : a0 > a1 ? 0 : 1;
    }
    return s;
  },

  taps: (s, a) => [center(a.cell)],

  pointer(s, e, view) {
    if (e.type !== 'down' || s.winner != null || view.seat !== s.turn) return null;
    const c = Math.floor((e.x - O) / CELL), r = Math.floor((e.y - O) / CELL);
    if (c < 0 || c >= N || r < 0 || r >= N) return null;
    const cell = r * N + c;
    return flips(s.cells, cell, view.seat).length ? { type: 'place', cell } : null;
  },

  status(s, view) {
    return turnStatus(s, view, {
      score: scoreFor(view, count(s.cells, 0), count(s.cells, 1)),
      hint: s.passed != null && s.passed !== view.seat ? 'el rival no tenía jugada' : '',
    });
  },

  renderLobby(ctx, view) { waiting(ctx, W, H, view.now); },

  render(ctx, s, view) {
    rrect(ctx, O - 20, O - 20, N * CELL + 40, N * CELL + 40, 28);
    ctx.fillStyle = BOARD_BG;
    ctx.fill();
    for (let i = 0; i < N * N; i++) {
      const [x, y] = center(i);
      rrect(ctx, x - CELL / 2 + 3, y - CELL / 2 + 3, CELL - 6, CELL - 6, 10);
      ctx.fillStyle = CELL_BG;
      ctx.fill();
    }

    const flipped = new Set(s.flipped);
    s.cells.forEach((v, i) => {
      if (v == null) return;
      const [x, y] = center(i);
      disc(ctx, x, y, CELL * 0.4, view.colors[v]);
      if (i === s.last) ring(ctx, x, y, CELL * 0.12, 'rgba(255,255,255,.9)', 4);
      else if (flipped.has(i)) ring(ctx, x, y, CELL * 0.44, 'rgba(255,255,255,.35)', 3);
    });

    if (s.winner == null && view.seat === s.turn) {
      const p = pulse(view.now);
      for (const i of legalCells(s.cells, view.seat)) {
        const [x, y] = center(i);
        disc(ctx, x, y, CELL * 0.14, view.colors[view.seat], p);
      }
    }
  },

  rulesHtml: `
    <p>Tablero de ${N}×${N}. Empiezan dos fichas de cada color en el centro.</p>
    <ul>
      <li>Ponés una ficha de forma que <b>encierre</b> en línea recta (horizontal, vertical o diagonal) una o más fichas rivales entre la nueva y otra tuya. Todas las encerradas se dan vuelta y pasan a ser tuyas.</li>
      <li>Sólo podés jugar donde des vuelta al menos una ficha. Los puntos marcan tus jugadas posibles.</li>
      <li>Si no tenés ninguna jugada, pasás automáticamente.</li>
      <li>Cuando ninguno puede jugar, gana quien tiene más fichas.</li>
    </ul>`,
};
