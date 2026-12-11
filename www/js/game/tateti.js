// Juego de ejemplo: ta-te-ti. Reemplazalo por tu juego de mesa.
//
// Un juego es un objeto con:
//   name, minPlayers, maxPlayers
//   world: {width, height}          tamaño lógico del tablero (se escala solo)
//   setup({players}) → state        estado inicial (debe ser JSON serializable)
//   validate(state, action, seat)   → null si es válida, o un string con el motivo
//   apply(state, action, seat)      → nuevo state (recibe una copia, podés mutarla)
//   pointer(state, {type,x,y}, view)→ acción a despachar o null   (type: down|move|up)
//   render(ctx, state, view)        dibuja en coordenadas del mundo
//   renderLobby(ctx, view)          opcional, mientras se espera a los jugadores
//   status(state, view) → string    texto para la barra superior
//   moves(state) → [acciones]       opcional: jugadas legales del jugador de turno (tests, IA)
//   taps(state, action, view) → [[x,y],…]  opcional: dónde tocar para hacer esa jugada (e2e, tutoriales)
//   isOver(state) → bool            opcional: si la partida terminó (no pide confirmación al cambiar de juego)
//   description, rulesHtml          opcionales: texto del selector de juegos y del botón «?»
//
// view = { seat, players, phase, hover, now, colors }
// validate/apply corren SÓLO en el anfitrión; render/pointer/status en todos.

const N = 3;
const SIZE = 900;
const CELL = SIZE / N;
const PAD = 60;
const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

const cellAt = (x, y) => {
  const c = Math.floor(x / CELL), r = Math.floor(y / CELL);
  return c >= 0 && c < N && r >= 0 && r < N ? r * N + c : -1;
};
const center = (i) => ({ x: (i % N) * CELL + CELL / 2, y: Math.floor(i / N) * CELL + CELL / 2 });

export default {
  name: 'Ta-te-ti',
  description: 'Tres en línea en un tablero de 3×3. Rápido, para probar la conexión.',
  minPlayers: 2,
  maxPlayers: 2,
  world: { width: SIZE, height: SIZE },

  setup({ players }) {
    return { cells: Array(N * N).fill(null), turn: players[0].seat, winner: null, line: null, moves: 0 };
  },

  isOver: (s) => s.winner != null,

  moves(s) {
    if (s.winner != null) return [];
    return s.cells.flatMap((v, cell) => (v == null ? [{ type: 'place', cell }] : []));
  },

  validate(s, a, seat) {
    if (s.winner != null) return 'La partida terminó';
    if (a?.type !== 'place') return 'Acción desconocida';
    if (seat !== s.turn) return 'No es tu turno';
    if (!Number.isInteger(a.cell) || a.cell < 0 || a.cell >= N * N) return 'Casilla inválida';
    if (s.cells[a.cell] != null) return 'Casilla ocupada';
    return null;
  },

  apply(s, a, seat) {
    s.cells[a.cell] = seat;
    s.moves++;
    const line = LINES.find((l) => l.every((i) => s.cells[i] === seat));
    if (line) { s.winner = seat; s.line = line; }
    else if (s.moves === N * N) s.winner = 'draw';
    else s.turn = 1 - s.turn;
    return s;
  },

  taps: (s, a) => { const { x, y } = center(a.cell); return [[x, y]]; },

  pointer(s, e, view) {
    if (e.type !== 'down' || s.winner != null || view.seat !== s.turn) return null;
    const cell = cellAt(e.x, e.y);
    return cell >= 0 && s.cells[cell] == null ? { type: 'place', cell } : null;
  },

  status(s, view) {
    const name = (seat) => view.players.find((p) => p.seat === seat)?.name ?? `Jugador ${seat + 1}`;
    if (s.winner === 'draw') return 'Empate';
    if (s.winner != null) return s.winner === view.seat ? '¡Ganaste!' : `Ganó ${name(s.winner)}`;
    if (view.seat == null) return `Turno de ${name(s.turn)}`;
    return s.turn === view.seat ? 'Tu turno' : `Turno de ${name(s.turn)}`;
  },

  rulesHtml: `
    <ul>
      <li>Por turno marcás una casilla libre del tablero de 3×3.</li>
      <li>Gana el primero en tener tres en línea: horizontal, vertical o diagonal.</li>
      <li>Si se llenan las nueve casillas sin línea, es empate.</li>
    </ul>`,

  renderLobby(ctx, view) {
    drawGrid(ctx);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.font = '600 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Esperando jugadores…', SIZE / 2, SIZE / 2 + 15 + Math.sin(view.now / 300) * 6);
  },

  render(ctx, s, view) {
    drawGrid(ctx);

    // Resaltado de la casilla bajo el dedo/mouse si es mi turno.
    const h = view.hover && cellAt(view.hover.x, view.hover.y);
    if (s.winner == null && s.turn === view.seat && h >= 0 && s.cells[h] == null) {
      ctx.fillStyle = 'rgba(255,255,255,.06)';
      ctx.fillRect((h % N) * CELL + 8, Math.floor(h / N) * CELL + 8, CELL - 16, CELL - 16);
    }

    s.cells.forEach((seat, i) => {
      if (seat == null) return;
      const { x, y } = center(i);
      const r = CELL / 2 - PAD;
      ctx.strokeStyle = view.colors[seat];
      ctx.lineWidth = 26;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (seat === 0) {
        ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r);
      } else {
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.stroke();
    });

    if (s.line) {
      const a = center(s.line[0]), b = center(s.line[2]);
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 14;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  },
};

function drawGrid(ctx) {
  ctx.fillStyle = '#1b2230';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(0, 0, SIZE, SIZE, 36); else ctx.rect(0, 0, SIZE, SIZE); // Safari < 16
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.18)';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 1; i < N; i++) {
    ctx.moveTo(i * CELL, 40); ctx.lineTo(i * CELL, SIZE - 40);
    ctx.moveTo(40, i * CELL); ctx.lineTo(SIZE - 40, i * CELL);
  }
  ctx.stroke();
}
