// npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGame, legalActions, applyAction, isLegal, key } from '../www/js/game/coralia/rules.js';

/** Posición directa: entradas [q, r, id] con id = dueño + tipo + número (ej. '0K2'). */
function position(entries, { turn = 0, turns = [5, 5] } = {}) {
  const s = newGame();
  s.turn = turn;
  s.turns = [...turns];
  for (const [q, r, id] of entries) {
    const owner = Number(id[0]), kind = id[1];
    s.pieces[id] = { id, owner, kind };
    s.cells[key([q, r])] = id;
    s.reserve[owner][kind]--;
  }
  return s;
}

const dests = (s, from, type = 'move') =>
  legalActions(s).filter((a) => a.type === type && key(a.from) === key(from)).map((a) => key(a.to)).sort();

function play(s, ...actions) {
  for (const a of actions) {
    assert.ok(isLegal(s, a), `ilegal: ${JSON.stringify(a)}`);
    applyAction(s, a);
  }
  return s;
}

test('apertura: la primera ficha va al centro', () => {
  const acts = legalActions(newGame());
  assert.equal(acts.length, 5);
  assert.ok(acts.every((a) => a.type === 'place' && key(a.to) === '0,0'));
});

test('el segundo jugador coloca pegado a la primera ficha', () => {
  const s = play(newGame(), { type: 'place', kind: 'K', to: [0, 0] });
  const targets = new Set(legalActions(s).map((a) => key(a.to)));
  assert.equal(targets.size, 6);
  assert.ok(!targets.has('0,0'));
});

test('colocar: toca una propia y nunca pegado a la Perla rival', () => {
  const s = position([[0, 0, '0P1'], [1, 0, '1P1'], [-1, 0, '0K1'], [2, 0, '1K1']]);
  const targets = new Set(legalActions(s).filter((a) => a.type === 'place').map((a) => key(a.to)));
  assert.ok(targets.has('-2,0'));
  assert.ok(!targets.has('1,-1') && !targets.has('0,1'), 'pegado a la Perla rival');
  assert.ok(!targets.has('3,0'), 'sólo toca fichas rivales');
});

test('sin Perla en juego no se mueve; en el 3er turno propio hay que colocarla', () => {
  const s = play(newGame(), { type: 'place', kind: 'K', to: [0, 0] }, { type: 'place', kind: 'K', to: [1, 0] });
  assert.ok(legalActions(s).every((a) => a.type === 'place'));
  play(s, { type: 'place', kind: 'K', to: [-1, 0] }, { type: 'place', kind: 'K', to: [2, 0] });
  const acts = legalActions(s);
  assert.ok(acts.length > 0 && acts.every((a) => a.type === 'place' && a.kind === 'P'));
});

test('un solo arrecife: una ficha puente no se mueve', () => {
  const s = position([[-1, 0, '0P1'], [0, 0, '0K1'], [1, 0, '1P1']]);
  assert.deepEqual(dests(s, [0, 0]), []);
});

test('deslizar: un paso con los dos laterales ocupados está bloqueado', () => {
  // La Perla en 0,0 sólo podría salir a 1,0, pero 1,-1 y 0,1 cierran el paso.
  const s = position([
    [0, 0, '0P1'], [1, -1, '1K1'], [0, -1, '1P1'], [-1, 0, '0K1'], [-1, 1, '0K2'], [0, 1, '0K3'],
  ]);
  assert.deepEqual(dests(s, [0, 0]), []);
});

test('Caballito: salta a distancia 2 fuera de línea y cae pegado al arrecife', () => {
  const s = position([[0, 0, '0C1'], [1, 0, '0P1'], [2, 0, '1P1']]);
  assert.deepEqual(dests(s, [0, 0]), ['1,1', '2,-1']);
});

test('Pulpo: se desliza 1 o 2 pasos o intercambia con una ficha propia vecina', () => {
  const s = position([[0, 0, '0O1'], [1, 0, '0P1'], [2, 0, '1P1']]);
  assert.deepEqual(dests(s, [0, 0]), ['0,1', '1,-1', '1,1', '2,-1']);
  assert.deepEqual(dests(s, [0, 0], 'swap'), ['1,0']);
  play(s, { type: 'swap', from: [0, 0], to: [1, 0] });
  assert.equal(s.cells['0,0'], '0P1');
  assert.equal(s.cells['1,0'], '0O1');
});

test('Cangrejo: línea recta a izquierda o derecha', () => {
  const row = [[0, 1, '1K1'], [1, 1, '1K2'], [2, 1, '0E1'], [3, 1, '1K3'], [0, 2, '0P1'], [3, 2, '1P1']];
  const s = position([[0, 0, '0K1'], ...row]);
  assert.deepEqual(dests(s, [0, 0]), ['1,0', '2,0', '3,0', '4,0']);
});

test('Erizo rival: se puede terminar pegado a él, pero no pasar de largo', () => {
  const row = [[0, 1, '1K1'], [1, 1, '1K2'], [2, 1, '1E1'], [3, 1, '1K3'], [0, 2, '0P1'], [3, 2, '1P1']];
  const s = position([[0, 0, '0K1'], ...row]);
  assert.deepEqual(dests(s, [0, 0]), ['1,0', '2,0']);
});

test('gana quien completa el cerco de la Perla rival', () => {
  const s = position([
    [0, 0, '1P1'], [1, 0, '0K1'], [1, -1, '0K2'], [0, -1, '0K3'], [-1, 0, '0O1'], [-1, 1, '0O2'],
    [-1, 2, '0P1'], [-1, 3, '0C1'],
  ]);
  play(s, { type: 'move', from: [-1, 3], to: [0, 1] });
  assert.equal(s.winner, 0);
  assert.deepEqual(legalActions(s), []);
});

test('si las dos Perlas quedan rodeadas a la vez, es empate', () => {
  const s = position([
    [0, 0, '0P1'], [1, 0, '1P1'],
    [1, -1, '0K1'], [0, -1, '0K2'], [-1, 0, '0K3'], [-1, 1, '0O1'],
    [2, 0, '1K1'], [2, -1, '1K2'], [1, 1, '1K3'], [1, 2, '0C1'],
  ]);
  play(s, { type: 'move', from: [1, 2], to: [0, 1] });
  assert.equal(s.winner, 'draw');
});

test('pase automático cuando el rival no tiene jugadas', () => {
  const s = position([[-1, 0, '0P1'], [0, 0, '1P1'], [1, 0, '0K1']]);
  s.reserve[1] = { P: 0, C: 0, O: 0, K: 0, E: 0 }; // el rival sólo tiene su Perla, clavada como puente
  play(s, { type: 'place', kind: 'C', to: [-2, 0] });
  assert.equal(s.skipped, 1);
  assert.equal(s.turn, 0);
});

test('jugadas inválidas se rechazan', () => {
  const s = position([[0, 0, '0C1'], [1, 0, '0P1'], [2, 0, '1P1']]);
  assert.ok(!isLegal(s, { type: 'move', from: [0, 0], to: [-1, 0] }));
  assert.ok(!isLegal(s, { type: 'move', from: [2, 0], to: [3, 0] }), 'ficha rival');
});

test('60 partidas al azar: el arrecife nunca se parte y siempre hay final o jugadas', () => {
  let seed = 42;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const connected = (s) => {
    const occ = new Set(Object.keys(s.cells));
    const [start] = occ;
    if (!start) return true;
    const seen = new Set([start]), stack = [start];
    while (stack.length) {
      const [q, r] = stack.pop().split(',').map(Number);
      for (const [dq, dr] of [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]]) {
        const k = key([q + dq, r + dr]);
        if (occ.has(k) && !seen.has(k)) { seen.add(k); stack.push(k); }
      }
    }
    return seen.size === occ.size;
  };
  const results = { 0: 0, 1: 0, draw: 0 };
  for (let g = 0; g < 60; g++) {
    const s = newGame();
    while (s.winner == null) {
      const acts = legalActions(s);
      assert.ok(acts.length > 0, 'turno sin jugadas y sin final');
      applyAction(s, acts[Math.floor(rand() * acts.length)]);
      assert.ok(connected(s), 'arrecife partido');
    }
    results[s.winner]++;
  }
  assert.equal(results[0] + results[1] + results.draw, 60);
});
