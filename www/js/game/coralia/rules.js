// Coralia: reglas puras (sin DOM). Las usa el anfitrión para validar/aplicar
// y todos los clientes para mostrar las jugadas posibles. Ver docs/coralia.md.
//
// Coordenadas axiales [q, r]. Las casillas ocupadas viven en state.cells["q,r"] = pieceId.
// Acciones:
//   { type: 'place', kind, to: [q,r] }
//   { type: 'move',  from: [q,r], to: [q,r] }
//   { type: 'swap',  from: [q,r], to: [q,r] }   (Pulpo intercambia con una ficha propia vecina)

export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export const KINDS = {
  P: { name: 'Perla', count: 1 },
  C: { name: 'Caballito', count: 2 },
  O: { name: 'Pulpo', count: 2 },
  K: { name: 'Cangrejo', count: 3 },
  E: { name: 'Erizo', count: 2 },
};
export const KIND_ORDER = ['P', 'C', 'O', 'K', 'E'];

export const PERLA_DEADLINE = 3;  // la Perla tiene que entrar a más tardar en tu 3er turno
export const MAX_TURNS = 200;     // tope de seguridad: empate

export const key = ([q, r]) => `${q},${r}`;
export const parse = (k) => k.split(',').map(Number);
const add = (a, d) => [a[0] + d[0], a[1] + d[1]];
export const neighbors = (c) => DIRS.map((d) => add(c, d));
const owner = (s, id) => s.pieces[id].owner;
const kindOf = (s, id) => s.pieces[id].kind;

export function newGame(first = 0) {
  const counts = () => Object.fromEntries(KIND_ORDER.map((k) => [k, KINDS[k].count]));
  return {
    cells: {},
    pieces: {},
    reserve: [counts(), counts()],
    turn: first,
    turns: [0, 0],
    total: 0,
    winner: null,     // null | 0 | 1 | 'draw'
    reason: null,
    last: null,       // { from?, to, seat }
    skipped: null,    // jugador que tuvo que pasar en la última vuelta
  };
}

// ───────────── Consultas ─────────────

function occupiedSet(s, without = null) {
  const set = new Set(Object.keys(s.cells));
  if (without) set.delete(without);
  return set;
}

function isConnected(occ) {
  const [start] = occ;
  if (!start) return true;
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    for (const n of neighbors(parse(stack.pop()))) {
      const k = key(n);
      if (occ.has(k) && !seen.has(k)) { seen.add(k); stack.push(k); }
    }
  }
  return seen.size === occ.size;
}

/** Paso por el suelo de a → b: b libre y exactamente uno de los dos laterales ocupado. */
function canSlide(occ, a, b) {
  if (occ.has(key(b))) return false;
  const i = DIRS.findIndex((d) => a[0] + d[0] === b[0] && a[1] + d[1] === b[1]);
  const l1 = occ.has(key(add(a, DIRS[(i + 1) % 6])));
  const l2 = occ.has(key(add(a, DIRS[(i + 5) % 6])));
  return l1 !== l2;
}

/** ¿La casilla está pegada a un Erizo rival de `seat`? (no se puede pasar por ahí) */
function inUrchinZone(s, cell, seat) {
  return neighbors(cell).some((n) => {
    const id = s.cells[key(n)];
    return id && kindOf(s, id) === 'E' && owner(s, id) !== seat;
  });
}

function perlaCell(s, seat) {
  const id = `${seat}P1`;
  const k = Object.keys(s.cells).find((c) => s.cells[c] === id);
  return k ? parse(k) : null;
}

export function perlaPressure(s, seat) {
  const c = perlaCell(s, seat);
  return c ? neighbors(c).filter((n) => s.cells[key(n)]).length : 0;
}

// ───────────── Generación de jugadas ─────────────

function placementTargets(s, seat) {
  const cells = Object.keys(s.cells);
  if (cells.length === 0) return [[0, 0]];
  if (cells.length === 1) return neighbors(parse(cells[0]));
  const rivalPerla = perlaCell(s, 1 - seat);
  const banned = new Set(rivalPerla ? neighbors(rivalPerla).map(key) : []);
  const out = new Map();
  for (const k of cells) {
    if (owner(s, s.cells[k]) !== seat) continue;
    for (const n of neighbors(parse(k))) {
      const nk = key(n);
      if (!s.cells[nk] && !banned.has(nk)) out.set(nk, n);
    }
  }
  return [...out.values()];
}

function slideMoves(s, from, seat, occ, maxSteps, dirs = null) {
  const out = new Map();
  if (dirs) {
    // Línea recta: el Cangrejo avanza mientras cada paso sea legal.
    for (const d of dirs) {
      let cur = from;
      for (;;) {
        if (cur !== from && inUrchinZone(s, cur, seat)) break; // no puede seguir de largo
        const nxt = add(cur, d);
        if (!canSlide(occ, cur, nxt)) break;
        out.set(key(nxt), nxt);
        cur = nxt;
      }
    }
  } else {
    let frontier = [from];
    const seen = new Set([key(from)]);
    for (let step = 1; step <= maxSteps; step++) {
      const next = [];
      for (const cur of frontier) {
        if (cur !== from && inUrchinZone(s, cur, seat)) continue;
        for (const n of neighbors(cur)) {
          const nk = key(n);
          if (seen.has(nk) || !canSlide(occ, cur, n)) continue;
          seen.add(nk);
          out.set(nk, n);
          next.push(n);
        }
      }
      frontier = next;
    }
  }
  out.delete(key(from));
  return [...out.values()];
}

function jumpMoves(occ, from) {
  // Caballito: las 6 casillas a distancia 2 que NO están en línea recta.
  return DIRS.map((d, i) => add(add(from, d), DIRS[(i + 1) % 6]))
    .filter((t) => !occ.has(key(t)) && neighbors(t).some((n) => occ.has(key(n))));
}

export function legalActions(s, seat = s.turn) {
  if (s.winner != null) return [];
  const acts = [];
  const res = s.reserve[seat];

  // Colocaciones
  const mustPlacePerla = res.P > 0 && s.turns[seat] >= PERLA_DEADLINE - 1;
  const kinds = KIND_ORDER.filter((k) => res[k] > 0 && (!mustPlacePerla || k === 'P'));
  if (kinds.length) {
    const targets = placementTargets(s, seat);
    for (const kind of kinds) for (const to of targets) acts.push({ type: 'place', kind, to });
  }

  // Movimientos: sólo con la Perla en juego
  if (res.P > 0) return acts;
  for (const [k, id] of Object.entries(s.cells)) {
    if (owner(s, id) !== seat) continue;
    const kind = kindOf(s, id);
    if (kind === 'E') continue;
    const from = parse(k);

    if (kind === 'O') {
      for (const n of neighbors(from)) {
        const other = s.cells[key(n)];
        if (other && owner(s, other) === seat && !['E', 'O'].includes(kindOf(s, other))) {
          acts.push({ type: 'swap', from, to: n });
        }
      }
    }

    const occ = occupiedSet(s, k);
    if (!isConnected(occ)) continue; // regla de un solo arrecife
    let dests;
    if (kind === 'P') dests = slideMoves(s, from, seat, occ, 1);
    else if (kind === 'O') dests = slideMoves(s, from, seat, occ, 2);
    else if (kind === 'K') dests = slideMoves(s, from, seat, occ, Infinity, [[1, 0], [-1, 0]]);
    else if (kind === 'C') dests = jumpMoves(occ, from);
    for (const to of dests) acts.push({ type: 'move', from, to });
  }
  return acts;
}

export const sameAction = (a, b) =>
  a.type === b.type && (a.kind ?? null) === (b.kind ?? null) &&
  key(a.to) === key(b.to) && (a.from ? key(a.from) : null) === (b.from ? key(b.from) : null);

export function isLegal(s, action) {
  return legalActions(s).some((a) => sameAction(a, action));
}

// ───────────── Aplicar ─────────────

/** Muta y devuelve s. Asume que la acción ya fue validada. */
export function applyAction(s, a) {
  const seat = s.turn;
  if (a.type === 'place') {
    const n = KINDS[a.kind].count - s.reserve[seat][a.kind] + 1;
    const id = `${seat}${a.kind}${n}`;
    s.reserve[seat][a.kind]--;
    s.pieces[id] = { id, owner: seat, kind: a.kind };
    s.cells[key(a.to)] = id;
    s.last = { to: a.to, seat };
  } else if (a.type === 'move') {
    s.cells[key(a.to)] = s.cells[key(a.from)];
    delete s.cells[key(a.from)];
    s.last = { from: a.from, to: a.to, seat };
  } else if (a.type === 'swap') {
    const fk = key(a.from), tk = key(a.to);
    [s.cells[fk], s.cells[tk]] = [s.cells[tk], s.cells[fk]];
    s.last = { from: a.from, to: a.to, seat };
  }
  s.turns[seat]++;
  s.total++;

  const lost = [0, 1].filter((p) => perlaCell(s, p) && perlaPressure(s, p) === 6);
  if (lost.length === 2) return end(s, 'draw', 'Las dos Perlas quedaron rodeadas');
  if (lost.length === 1) return end(s, 1 - lost[0], 'Perla rodeada');
  if (s.total >= MAX_TURNS) return end(s, 'draw', `Se llegó a ${MAX_TURNS} turnos`);

  // Pase automático: si el rival no tiene jugadas, vuelve a jugar el mismo.
  const next = 1 - seat;
  s.skipped = null;
  s.turn = next;
  if (legalActions(s, next).length === 0) {
    s.turns[next]++;
    s.skipped = next;
    s.turn = seat;
    if (legalActions(s, seat).length === 0) return end(s, 'draw', 'Ningún jugador puede mover');
  }
  return s;
}

function end(s, winner, reason) {
  s.winner = winner;
  s.reason = reason;
  return s;
}
