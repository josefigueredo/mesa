// npm test: pruebas comunes a todos los juegos del catálogo + reglas puntuales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES } from '../www/js/game/index.js';
import { winningPath } from '../www/js/game/hex.js';
import { flips } from '../www/js/game/reversi.js';
import { fiveThrough } from '../www/js/game/gomoku.js';

const players = [{ seat: 0, name: 'Ana' }, { seat: 1, name: 'Beto' }];
const colors = ['#ff6b4a', '#3ec7c2'];
const view = (seat, hover = null) => ({ seat, players, colors, hover, now: 1234, phase: 'playing' });

/** Canvas 2D falso: acepta todo y falla si algún número llega como NaN/Infinity. */
const ctx = new Proxy({}, {
  get(t, p) {
    if (p in t) return t[p];
    if (p === 'createRadialGradient') return () => ({ addColorStop() {} });
    return (...args) => {
      for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${String(p)}(${args})`);
    };
  },
  set(t, p, v) { t[p] = v; return true; },
});

let seed = 1;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

for (const [id, game] of Object.entries(GAMES)) {
  test(`${id}: interfaz completa`, () => {
    for (const k of ['name', 'description', 'rulesHtml']) assert.equal(typeof game[k], 'string', k);
    for (const k of ['setup', 'validate', 'apply', 'pointer', 'render', 'status', 'moves', 'isOver']) assert.equal(typeof game[k], 'function', k);
    assert.ok(game.world.width > 0 && game.world.height > 0);
  });

  test(`${id}: partidas al azar terminan, con jugadas válidas, dibujo y toques sin errores`, () => {
    const games = id === 'coralia' ? 3 : 25;
    for (let g = 0; g < games; g++) {
      let s = game.setup({ players });
      game.renderLobby?.(ctx, view(0));
      for (let step = 0; !game.isOver(s); step++) {
        assert.ok(step < 2000, 'la partida no termina');
        const moves = game.moves(s);
        assert.ok(moves.length > 0, 'sin jugadas y sin terminar');
        assert.equal(game.validate(s, moves[0], 1 - s.turn), 'No es tu turno');

        // Un toque al azar del jugador de turno: si genera una acción, tiene que ser válida.
        const x = rand() * game.world.width, y = rand() * game.world.height;
        let tap = game.pointer(s, { type: 'down', x, y }, view(s.turn));
        if (!tap && id === 'gomoku') tap = game.pointer(s, { type: 'down', x, y }, view(s.turn)); // segundo toque
        if (tap) assert.equal(game.validate(s, tap, s.turn), null, `toque inválido: ${JSON.stringify(tap)}`);

        const a = pick(moves);
        assert.equal(game.validate(s, a, s.turn), null, JSON.stringify(a));
        s = game.apply(structuredClone(s), a, s.turn);
        if (step % 7 === 0) for (const seat of [0, 1, null]) { game.render(ctx, s, view(seat, { x, y })); game.status(s, view(seat)); }
      }
      assert.ok([0, 1, 'draw'].includes(s.winner));
      assert.deepEqual(game.moves(s), []);
      game.render(ctx, s, view(0));
      assert.match(game.status(s, view(0)), /Ganaste|Ganó|Empate/);
    }
  });
}

// ───────────── Hex ─────────────

test('hex: la cadena tiene que unir los dos lados propios', () => {
  const N = 9, cells = Array(N * N).fill(null);
  for (let r = 0; r < N - 1; r++) cells[r * N + 4] = 0;           // columna 4, filas 0..7
  assert.equal(winningPath(cells, 0), null);
  cells[(N - 1) * N + 4] = 0;                                     // completa hasta la fila 8
  assert.equal(winningPath(cells, 0).length, N);
  assert.equal(winningPath(cells, 1), null);
});

test('hex: regla del pastel', () => {
  const g = GAMES.hex;
  let s = g.apply(g.setup(), { type: 'place', cell: 40 }, 0);
  assert.equal(g.validate(s, { type: 'swap' }, 1), null);
  s = g.apply(s, { type: 'swap' }, 1);
  assert.equal(s.cells[40], 1);
  assert.equal(s.turn, 0);
  assert.notEqual(g.validate(s, { type: 'swap' }, 0), null);
});

// ───────────── Mancala ─────────────

test('mancala: la última semilla en tu granero da turno extra', () => {
  const g = GAMES.mancala;
  const s = g.apply(g.setup(), { type: 'sow', pit: 2 }, 0);     // 4 semillas: 3, 4, 5, granero
  assert.deepEqual(s.pits.slice(0, 7), [4, 4, 0, 5, 5, 5, 1]);
  assert.equal(s.again, true);
  assert.equal(s.turn, 0);
});

test('mancala: captura desde un hoyo propio vacío', () => {
  const g = GAMES.mancala;
  const s = g.setup();
  s.pits = [1, 0, 3, 3, 3, 3, 0, 3, 3, 3, 3, 5, 3, 0];          // hoyo 1 vacío, enfrente (11) hay 5
  g.apply(s, { type: 'sow', pit: 0 }, 0);
  assert.deepEqual(s.captured, [1, 11]);
  assert.equal(s.pits[6], 6);
  assert.equal(s.pits[1] + s.pits[11], 0);
});

test('mancala: el granero rival se saltea y al vaciarse un lado termina', () => {
  const g = GAMES.mancala;
  const s = g.setup();
  s.pits = [0, 0, 0, 0, 0, 9, 10, 1, 1, 1, 1, 1, 1, 10];
  g.apply(s, { type: 'sow', pit: 5 }, 0);                       // 9 semillas: 6, 7..12, (salta 13), 0, 1
  assert.equal(s.pits[13] >= 10, true);
  assert.equal(s.winner, null);
  const t = g.setup();
  t.pits = [0, 0, 0, 0, 0, 1, 20, 2, 0, 0, 0, 0, 0, 5];
  g.apply(t, { type: 'sow', pit: 5 }, 0);                       // vacía su lado → fin
  assert.equal(t.pits[6], 21);
  assert.equal(t.pits[13], 7);
  assert.equal(t.winner, 0);
});

// ───────────── Reversi ─────────────

test('reversi: apertura con 4 jugadas y volteo en línea', () => {
  const g = GAMES.reversi;
  const s = g.setup();
  assert.equal(g.moves(s).length, 4);
  const a = g.moves(s)[0];
  assert.equal(flips(s.cells, a.cell, 0).length, 1);
  g.apply(s, a, 0);
  assert.equal(s.cells.filter((v) => v === 0).length, 4);
  assert.equal(s.cells.filter((v) => v === 1).length, 1);
  assert.equal(s.turn, 1);
});

test('reversi: si el rival no puede jugar, se pasa automáticamente', () => {
  const g = GAMES.reversi;
  const s = g.setup();
  s.cells.fill(null);
  s.cells[0] = 0; s.cells[1] = 1;                                // 0 juega en 2 y el 1 queda sin fichas
  g.apply(s, { type: 'place', cell: 2 }, 0);
  assert.equal(s.winner, 0);
});

// ───────────── Cinco en línea ─────────────

test('cinco en línea: cuatro no alcanza, cinco o más gana', () => {
  const cells = Array(225).fill(null);
  for (let c = 0; c < 4; c++) cells[7 * 15 + c] = 1;
  assert.equal(fiveThrough(cells, 7 * 15 + 3), null);
  cells[7 * 15 + 4] = 1;
  assert.deepEqual(fiveThrough(cells, 7 * 15 + 2), [7 * 15, 7 * 15 + 4]);
  for (let k = 0; k < 6; k++) cells[k * 15 + k] = 0;            // diagonal de seis
  assert.ok(fiveThrough(cells, 3 * 15 + 3));
});

test('cinco en línea: hacen falta dos toques en el mismo lugar', () => {
  const g = GAMES.gomoku;
  const s = g.setup();
  const tap = { type: 'down', x: 500, y: 500 };
  assert.equal(g.pointer(s, tap, view(0)), null);
  assert.equal(g.pointer(s, { ...tap, type: 'up' }, view(0)), null); // soltar el dedo no cancela
  assert.deepEqual(g.pointer(s, tap, view(0)), { type: 'place', cell: 7 * 15 + 7 });
});

// ───────────── Puntos y cajas ─────────────

test('puntos y cajas: cerrar una caja da turno extra; una línea puede cerrar dos', () => {
  const g = GAMES.dots;
  const s = g.setup();
  // Caja (0,0): h0, h5, v0, v1. Caja (0,1): h1, h6, v1, v2.
  for (const [dir, i] of [['h', 0], ['h', 5], ['v', 0], ['h', 1], ['h', 6], ['v', 2]]) s[dir][i] = 1;
  g.apply(s, { type: 'line', dir: 'v', i: 1 }, 0);
  assert.equal(s.boxes[0], 0);
  assert.equal(s.boxes[1], 0);
  assert.equal(s.turn, 0);
  assert.equal(s.again, true);
  g.apply(s, { type: 'line', dir: 'h', i: 20 }, 0);
  assert.equal(s.turn, 1);
});
