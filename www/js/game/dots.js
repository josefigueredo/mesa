// Puntos y cajas (5×5 cajas): cada uno traza una línea por turno; quien cierra
// una caja se la queda y vuelve a jugar.
//
// Líneas horizontales h[r*N + c] (r 0..N, c 0..N-1) y verticales v[r*(N+1) + c] (r 0..N-1, c 0..N).
// Cada línea guarda quién la trazó (o null).
import { BOARD_BG, LINE, rrect, text, turnStatus, turnError, waiting, scoreFor } from './common.js';

const N = 5;
const W = 1000, H = 1000;
const GAP = 160;
const O = (W - N * GAP) / 2;

const boxLines = (r, c) => [['h', r * N + c], ['h', (r + 1) * N + c], ['v', r * (N + 1) + c], ['v', r * (N + 1) + c + 1]];
const boxesOf = (dir, i) => {
  if (dir === 'h') {
    const r = Math.floor(i / N), c = i % N;
    return [[r - 1, c], [r, c]].filter(([br]) => br >= 0 && br < N);
  }
  const r = Math.floor(i / (N + 1)), c = i % (N + 1);
  return [[r, c - 1], [r, c]].filter(([, bc]) => bc >= 0 && bc < N);
};
const count = (boxes, seat) => boxes.filter((b) => b === seat).length;

function lineEnds(dir, i) {
  if (dir === 'h') { const r = Math.floor(i / N), c = i % N; return [O + c * GAP, O + r * GAP, O + (c + 1) * GAP, O + r * GAP]; }
  const r = Math.floor(i / (N + 1)), c = i % (N + 1);
  return [O + c * GAP, O + r * GAP, O + c * GAP, O + (r + 1) * GAP];
}

function nearestLine(s, x, y) {
  let best = null, bestD = GAP * 0.38;
  for (const dir of ['h', 'v']) {
    s[dir].forEach((owner, i) => {
      if (owner != null) return;
      const [x1, y1, x2, y2] = lineEnds(dir, i);
      const d = Math.hypot((x1 + x2) / 2 - x, (y1 + y2) / 2 - y);
      if (d < bestD) { bestD = d; best = { type: 'line', dir, i }; }
    });
  }
  return best;
}

export default {
  name: 'Puntos y cajas',
  description: 'Trazá líneas entre puntos; quien cierra una caja se la queda y vuelve a jugar.',
  minPlayers: 2,
  maxPlayers: 2,
  world: { width: W, height: H },

  setup() {
    return {
      h: Array((N + 1) * N).fill(null),
      v: Array(N * (N + 1)).fill(null),
      boxes: Array(N * N).fill(null),
      turn: 0, winner: null, again: false, last: null,
    };
  },

  moves(s) {
    if (s.winner != null) return [];
    const out = [];
    for (const dir of ['h', 'v']) s[dir].forEach((o, i) => { if (o == null) out.push({ type: 'line', dir, i }); });
    return out;
  },

  isOver: (s) => s.winner != null,

  validate(s, a, seat) {
    const err = turnError(s, seat);
    if (err) return err;
    if (a?.type !== 'line' || !['h', 'v'].includes(a.dir) || !Number.isInteger(a.i) || a.i < 0 || a.i >= s[a.dir].length) return 'Línea inválida';
    if (s[a.dir][a.i] != null) return 'Esa línea ya está trazada';
    return null;
  },

  apply(s, a, seat) {
    s[a.dir][a.i] = seat;
    s.last = { dir: a.dir, i: a.i };
    let closed = 0;
    for (const [r, c] of boxesOf(a.dir, a.i)) {
      if (s.boxes[r * N + c] == null && boxLines(r, c).every(([d, k]) => s[d][k] != null)) {
        s.boxes[r * N + c] = seat;
        closed++;
      }
    }
    if (s.boxes.every((b) => b != null)) {
      const a0 = count(s.boxes, 0), a1 = count(s.boxes, 1);
      s.winner = a0 === a1 ? 'draw' : a0 > a1 ? 0 : 1;
      s.again = false;
      return s;
    }
    s.again = closed > 0;
    s.turn = s.again ? seat : 1 - seat;
    return s;
  },

  taps: (s, a) => { const [x1, y1, x2, y2] = lineEnds(a.dir, a.i); return [[(x1 + x2) / 2, (y1 + y2) / 2]]; },

  pointer(s, e, view) {
    if (e.type !== 'down' || s.winner != null || view.seat !== s.turn) return null;
    return nearestLine(s, e.x, e.y);
  },

  status(s, view) {
    return turnStatus(s, view, {
      score: scoreFor(view, count(s.boxes, 0), count(s.boxes, 1)),
      again: s.again && s.turn === view.seat,
    });
  },

  renderLobby(ctx, view) { waiting(ctx, W, H, view.now); },

  render(ctx, s, view) {
    rrect(ctx, O - 60, O - 60, N * GAP + 120, N * GAP + 120, 28);
    ctx.fillStyle = BOARD_BG;
    ctx.fill();

    // Cajas cerradas
    s.boxes.forEach((owner, k) => {
      if (owner == null) return;
      const r = Math.floor(k / N), c = k % N;
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = view.colors[owner];
      ctx.fillRect(O + c * GAP + 6, O + r * GAP + 6, GAP - 12, GAP - 12);
      ctx.globalAlpha = 1;
      const name = view.players.find((p) => p.seat === owner)?.name ?? '';
      text(ctx, name.slice(0, 1).toUpperCase(), O + c * GAP + GAP / 2, O + r * GAP + GAP / 2,
        { size: 56, weight: 700, color: 'rgba(255,255,255,.75)' });
    });

    // Líneas: libres punteadas (y la más cercana al dedo resaltada), trazadas del color de quien las hizo.
    const myTurn = s.winner == null && view.seat === s.turn;
    const hover = myTurn && view.hover ? nearestLine(s, view.hover.x, view.hover.y) : null;
    ctx.lineCap = 'round';
    for (const dir of ['h', 'v']) {
      s[dir].forEach((owner, i) => {
        const [x1, y1, x2, y2] = lineEnds(dir, i);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        if (owner == null) {
          const hot = hover && hover.dir === dir && hover.i === i;
          ctx.strokeStyle = hot ? view.colors[view.seat] : LINE;
          ctx.lineWidth = hot ? 10 : 4;
          ctx.setLineDash(hot ? [] : [6, 14]);
        } else {
          const isLast = s.last && s.last.dir === dir && s.last.i === i;
          ctx.strokeStyle = view.colors[owner];
          ctx.lineWidth = isLast ? 16 : 11;
          ctx.setLineDash([]);
        }
        ctx.stroke();
      });
    }
    ctx.setLineDash([]);

    ctx.fillStyle = '#e8ecf3';
    for (let r = 0; r <= N; r++) for (let c = 0; c <= N; c++) {
      ctx.beginPath(); ctx.arc(O + c * GAP, O + r * GAP, 11, 0, Math.PI * 2); ctx.fill();
    }
  },

  rulesHtml: `
    <p>Una grilla de ${N + 1}×${N + 1} puntos forma ${N * N} cajas.</p>
    <ul>
      <li>Por turno trazás una línea entre dos puntos vecinos (horizontal o vertical). Tocá cerca del medio de la línea.</li>
      <li>Si tu línea cierra el cuarto lado de una caja, la caja es tuya y <b>volvés a jugar</b>. Una línea puede cerrar dos cajas a la vez.</li>
      <li>Cuando todas las cajas están cerradas, gana quien tiene más.</li>
    </ul>`,
};
