// Cinco en línea (gomoku libre) en 15×15: gana quien forma una línea de cinco o más.
// Como las intersecciones son chicas en un celular, se juega en dos toques:
// el primero muestra la ficha y el segundo (en el mismo lugar) la confirma.
import { BOARD_BG, LINE, rrect, disc, ring, pulse, turnStatus, turnError, waiting } from './common.js';

const N = 15;
const W = 1000, H = 1000;
const GAP = 64;
const O = (W - (N - 1) * GAP) / 2;
const STARS = [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]];
const AXES = [[1, 0], [0, 1], [1, 1], [1, -1]];

const pos = (i) => [O + (i % N) * GAP, O + Math.floor(i / N) * GAP];
const ui = { preview: null }; // local de este celular

/** Línea ganadora [desde, hasta] que pasa por i, o null. */
export function fiveThrough(cells, i) {
  const seat = cells[i];
  const c0 = i % N, r0 = Math.floor(i / N);
  const same = (c, r) => { const k = idxOrNull(c, r); return k != null && cells[k] === seat; };
  for (const [dc, dr] of AXES) {
    let a = 0, b = 0;
    while (same(c0 + (a + 1) * dc, r0 + (a + 1) * dr)) a++;
    while (same(c0 - (b + 1) * dc, r0 - (b + 1) * dr)) b++;
    if (a + b + 1 >= 5) return [(r0 - b * dr) * N + (c0 - b * dc), (r0 + a * dr) * N + (c0 + a * dc)];
  }
  return null;
}
function idxOrNull(c, r) { return c >= 0 && c < N && r >= 0 && r < N ? r * N + c : null; }

function nearest(x, y) {
  const c = Math.round((x - O) / GAP), r = Math.round((y - O) / GAP);
  return idxOrNull(c, r);
}

export default {
  name: 'Cinco en línea',
  description: 'Tablero de 15×15: el primero en alinear cinco fichas gana.',
  minPlayers: 2,
  maxPlayers: 2,
  world: { width: W, height: H },

  setup() {
    ui.preview = null;
    return { cells: Array(N * N).fill(null), turn: 0, winner: null, line: null, last: null, moves: 0 };
  },

  moves(s) {
    if (s.winner != null) return [];
    const out = [];
    s.cells.forEach((v, i) => { if (v == null) out.push({ type: 'place', cell: i }); });
    return out;
  },

  isOver: (s) => s.winner != null,

  validate(s, a, seat) {
    const err = turnError(s, seat);
    if (err) return err;
    if (a?.type !== 'place' || !Number.isInteger(a.cell) || a.cell < 0 || a.cell >= N * N) return 'Casilla inválida';
    if (s.cells[a.cell] != null) return 'Ya hay una ficha ahí';
    return null;
  },

  apply(s, a, seat) {
    s.cells[a.cell] = seat;
    s.last = a.cell;
    s.moves++;
    const line = fiveThrough(s.cells, a.cell);
    if (line) { s.winner = seat; s.line = line; }
    else if (s.moves === N * N) s.winner = 'draw';
    else s.turn = 1 - seat;
    return s;
  },

  taps: (s, a) => [pos(a.cell), pos(a.cell)], // elegir y confirmar

  pointer(s, e, view) {
    if (e.type !== 'down') return null; // pointerup/move no tocan la selección
    if (s.winner != null || view.seat !== s.turn) { ui.preview = null; return null; }
    const i = nearest(e.x, e.y);
    if (i == null || s.cells[i] != null) { ui.preview = null; return null; }
    if (ui.preview === i) { ui.preview = null; return { type: 'place', cell: i }; }
    ui.preview = i;
    return null;
  },

  status(s, view) {
    return turnStatus(s, view, { hint: s.moves === 0 && s.turn === view.seat ? 'dos toques: elegir y confirmar' : '' });
  },

  renderLobby(ctx, view) { waiting(ctx, W, H, view.now); },

  render(ctx, s, view) {
    rrect(ctx, O - 44, O - 44, (N - 1) * GAP + 88, (N - 1) * GAP + 88, 28);
    ctx.fillStyle = BOARD_BG;
    ctx.fill();

    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k < N; k++) {
      ctx.moveTo(O + k * GAP, O); ctx.lineTo(O + k * GAP, O + (N - 1) * GAP);
      ctx.moveTo(O, O + k * GAP); ctx.lineTo(O + (N - 1) * GAP, O + k * GAP);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    for (const [c, r] of STARS) { ctx.beginPath(); ctx.arc(O + c * GAP, O + r * GAP, 6, 0, Math.PI * 2); ctx.fill(); }

    s.cells.forEach((v, i) => {
      if (v == null) return;
      const [x, y] = pos(i);
      disc(ctx, x, y, GAP * 0.44, view.colors[v]);
      if (i === s.last) ring(ctx, x, y, GAP * 0.14, 'rgba(255,255,255,.9)', 4);
    });

    if (s.line) {
      const [x1, y1] = pos(s.line[0]), [x2, y2] = pos(s.line[1]);
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }

    // Ficha a confirmar (si cambió el estado y ya no vale, se descarta).
    if (ui.preview != null && (s.cells[ui.preview] != null || s.turn !== view.seat || s.winner != null)) ui.preview = null;
    if (ui.preview != null) {
      const [x, y] = pos(ui.preview);
      disc(ctx, x, y, GAP * 0.44, view.colors[view.seat], 0.55);
      ring(ctx, x, y, GAP * 0.5, `rgba(255,255,255,${pulse(view.now)})`, 4);
    }
  },

  rulesHtml: `
    <p>Tablero de ${N}×${N}. Las fichas van en las intersecciones de las líneas.</p>
    <ul>
      <li>Por turno ponés una ficha en una intersección libre. Las fichas no se mueven ni se capturan.</li>
      <li><b>Gana</b> el primero en formar una línea de <b>cinco o más</b> fichas propias seguidas: horizontal, vertical o diagonal.</li>
      <li>Si se llena el tablero sin ninguna línea, es empate.</li>
      <li>Para no equivocarte en el celular: el primer toque muestra la ficha y el segundo, en el mismo lugar, la confirma.</li>
    </ul>`,
};
