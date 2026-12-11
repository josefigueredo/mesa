// Coralia: dibujo e interacción en el canvas. Las reglas están en rules.js.
import {
  KIND_ORDER, key, parse, neighbors, newGame, legalActions, isLegal, applyAction, perlaPressure,
  PERLA_DEADLINE,
} from './rules.js';

const W = 1000, H = 1500;
const TRAY_H = 180;
const BOARD = { x: 20, y: TRAY_H + 10, w: W - 40, h: H - 2 * TRAY_H - 20 };
const MAX_HEX = 72;
const SQ3 = Math.sqrt(3);
const GLYPH = { C: '♞', O: '🐙', K: '🦀', E: '🦔' };
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",system-ui,sans-serif';

// Estado de interfaz LOCAL de este celular (no se sincroniza).
const ui = { sel: null, cam: null };
const actsCache = new WeakMap();

// ───────────── Geometría ─────────────

const unit = ([q, r]) => [SQ3 * (q + r / 2), 1.5 * r];
const toPx = (c, cam) => { const [ux, uy] = unit(c); return [cam.cx + ux * cam.size, cam.cy + uy * cam.size]; };

function toHex(x, y, cam) {
  const px = (x - cam.cx) / cam.size, py = (y - cam.cy) / cam.size;
  const q = (SQ3 / 3) * px - py / 3, r = (2 / 3) * py;
  let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r);
  const dx = Math.abs(rx - q), dz = Math.abs(rz - r), dy = Math.abs(ry + q + r);
  if (dx > dy && dx > dz) rx = -ry - rz; else if (dz >= dy) rz = -rx - ry;
  return [rx, rz];
}

function hexPath(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  ctx.closePath();
}

/** Cámara objetivo: encuadra las fichas y su anillo de casillas vecinas. */
function targetCamera(s) {
  const cells = Object.keys(s.cells).map(parse);
  const frame = new Map();
  for (const c of cells.length ? cells : [[0, 0]]) for (const n of [c, ...neighbors(c)]) frame.set(key(n), n);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const c of frame.values()) {
    const [ux, uy] = unit(c);
    minX = Math.min(minX, ux); maxX = Math.max(maxX, ux);
    minY = Math.min(minY, uy); maxY = Math.max(maxY, uy);
  }
  const size = Math.min(MAX_HEX, BOARD.w / (maxX - minX + SQ3), BOARD.h / (maxY - minY + 2));
  return {
    size,
    cx: BOARD.x + BOARD.w / 2 - ((minX + maxX) / 2) * size,
    cy: BOARD.y + BOARD.h / 2 - ((minY + maxY) / 2) * size,
  };
}

function stepCamera(s) {
  const t = targetCamera(s);
  if (!ui.cam) return (ui.cam = t);
  for (const k of ['size', 'cx', 'cy']) ui.cam[k] += (t[k] - ui.cam[k]) * 0.18;
  return ui.cam;
}

// ───────────── Jugadas disponibles para este celular ─────────────

function myActions(s, view) {
  if (s.winner != null || view.seat == null || view.seat !== s.turn) return [];
  if (!actsCache.has(s)) actsCache.set(s, legalActions(s));
  return actsCache.get(s);
}

function selectedActions(s, view) {
  const sel = ui.sel;
  if (!sel) return [];
  return myActions(s, view).filter((a) =>
    sel.kind ? a.type === 'place' && a.kind === sel.kind : a.from && key(a.from) === key(sel.from));
}

// ───────────── Bandejas de reserva ─────────────

const SLOT_W = 190;
const slotX = (i) => W / 2 + (i - (KIND_ORDER.length - 1) / 2) * SLOT_W;
const trayY = (bottom) => (bottom ? H - TRAY_H / 2 : TRAY_H / 2) + 8;

function traySlotAt(x, y) {
  if (y < H - TRAY_H) return null;
  const i = Math.round((x - slotX(0)) / SLOT_W);
  return i >= 0 && i < KIND_ORDER.length ? KIND_ORDER[i] : null;
}

function drawTray(ctx, s, seat, bottom, view) {
  const y = trayY(bottom);
  const playable = bottom ? myActions(s, view) : [];
  const player = view.players.find((p) => p.seat === seat);
  ctx.fillStyle = 'rgba(255,255,255,.45)';
  ctx.font = '600 26px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(player?.name ?? `Jugador ${seat + 1}`, 24, bottom ? H - TRAY_H + 18 : 30);

  KIND_ORDER.forEach((kind, i) => {
    const n = s.reserve[seat][kind];
    const canPlace = playable.some((a) => a.type === 'place' && a.kind === kind);
    const selected = bottom && ui.sel?.kind === kind;
    ctx.globalAlpha = n === 0 ? 0.15 : bottom && !canPlace ? 0.45 : 1;
    drawPiece(ctx, slotX(i), y, bottom ? 58 : 46, kind, seat, view.colors, { selected });
    ctx.globalAlpha = 1;
    if (n > 0) {
      ctx.fillStyle = '#0f141d';
      ctx.beginPath(); ctx.arc(slotX(i) + 46, y + 40, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(n, slotX(i) + 46, y + 49);
    }
  });
}

// ───────────── Fichas ─────────────

function drawPiece(ctx, x, y, r, kind, seat, colors, { selected = false } = {}) {
  hexPath(ctx, x, y, r * 0.94);
  ctx.fillStyle = colors[seat];
  ctx.fill();
  ctx.lineWidth = selected ? 8 : 4;
  ctx.strokeStyle = selected ? '#fff' : 'rgba(0,0,0,.35)';
  ctx.stroke();

  if (kind === 'P') {
    const g = ctx.createRadialGradient(x - r * 0.15, y - r * 0.15, r * 0.05, x, y, r * 0.45);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#e9e4f2'); g.addColorStop(1, '#b9b2c9');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r * 0.42, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = '#fff';
    ctx.font = `${Math.round(r * 0.95)}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(GLYPH[kind], x, y + r * 0.04);
    ctx.textBaseline = 'alphabetic';
  }
}

// ───────────── Objeto del juego ─────────────

export default {
  name: 'Coralia',
  description: 'Fichas hexagonales que forman un arrecife. Ganás rodeando la Perla rival.',
  minPlayers: 2,
  maxPlayers: 2,
  world: { width: W, height: H },

  setup() {
    ui.sel = null;
    return newGame(0);
  },

  isOver: (s) => s.winner != null,
  moves: (s) => legalActions(s),

  validate(s, action, seat) {
    if (s.winner != null) return 'La partida terminó';
    if (seat !== s.turn) return 'No es tu turno';
    return isLegal(s, action) ? null : 'Jugada no válida';
  },

  apply(s, action) {
    return applyAction(s, action);
  },

  /** Usa la cámara actual: llamalo con la cámara ya quieta. */
  taps(s, a) {
    const cam = ui.cam ?? targetCamera(s);
    if (a.type === 'place') return [[slotX(KIND_ORDER.indexOf(a.kind)), trayY(true)], toPx(a.to, cam)];
    return [toPx(a.from, cam), toPx(a.to, cam)];
  },

  pointer(s, e, view) {
    if (e.type !== 'down') return null;
    const mine = myActions(s, view);
    if (!mine.length) { ui.sel = null; return null; }

    const kind = traySlotAt(e.x, e.y);
    if (kind) {
      const ok = mine.some((a) => a.type === 'place' && a.kind === kind);
      ui.sel = ok && ui.sel?.kind !== kind ? { kind } : null;
      return null;
    }

    if (!ui.cam) return null;
    const cell = toHex(e.x, e.y, ui.cam);
    const ck = key(cell);
    const hit = selectedActions(s, view).find((a) => key(a.to) === ck);
    if (hit) { ui.sel = null; return { ...hit }; }

    if (mine.some((a) => a.from && key(a.from) === ck)) {
      ui.sel = ui.sel?.from && key(ui.sel.from) === ck ? null : { from: cell };
      return null;
    }
    ui.sel = null;
    return null;
  },

  status(s, view) {
    const name = (seat) => view.players.find((p) => p.seat === seat)?.name ?? `Jugador ${seat + 1}`;
    if (s.winner === 'draw') return `Empate · ${s.reason}`;
    if (s.winner != null) return s.winner === view.seat ? '¡Ganaste!' : `Ganó ${name(s.winner)}`;
    if (view.seat !== s.turn) return `Turno de ${name(s.turn)}`;
    if (s.reserve[s.turn].P > 0 && s.turns[s.turn] >= PERLA_DEADLINE - 1) return 'Tu turno: colocá la Perla';
    if (s.skipped === 1 - s.turn) return 'Tu turno (el rival no tenía jugadas)';
    return 'Tu turno';
  },

  renderLobby(ctx, view) {
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.font = '600 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Esperando jugadores…', W / 2, H / 2 + Math.sin(view.now / 300) * 6);
  },

  render(ctx, s, view) {
    const me = view.seat ?? 0;
    const cam = stepCamera(s);

    // Fondo del tablero
    ctx.fillStyle = '#132235';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(BOARD.x, BOARD.y, BOARD.w, BOARD.h, 32); else ctx.rect(BOARD.x, BOARD.y, BOARD.w, BOARD.h);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.rect(BOARD.x, BOARD.y, BOARD.w, BOARD.h);
    ctx.clip();

    // Última jugada
    if (s.last) {
      for (const c of [s.last.from, s.last.to].filter(Boolean)) {
        const [x, y] = toPx(c, cam);
        hexPath(ctx, x, y, cam.size * 0.98);
        ctx.strokeStyle = c === s.last.to ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.25)';
        ctx.setLineDash(c === s.last.to ? [] : [8, 8]);
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Fichas
    for (const [k, id] of Object.entries(s.cells)) {
      const c = parse(k);
      const p = s.pieces[id];
      const [x, y] = toPx(c, cam);
      const selected = ui.sel?.from && key(ui.sel.from) === k;
      drawPiece(ctx, x, y, cam.size, p.kind, p.owner, view.colors, { selected });
    }
    // Presión sobre cada Perla (segunda pasada para que ninguna ficha la tape)
    for (const [k, id] of Object.entries(s.cells)) {
      const p = s.pieces[id];
      const [x, y] = toPx(parse(k), cam);
      if (p.kind === 'P') {
        const n = perlaPressure(s, p.owner);
        ctx.fillStyle = n >= 5 ? '#ff3b3b' : '#0f141d';
        ctx.beginPath(); ctx.arc(x + cam.size * 0.55, y - cam.size * 0.55, cam.size * 0.26, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.round(cam.size * 0.3)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(`${n}/6`, x + cam.size * 0.55, y - cam.size * 0.45);
      }
    }

    // Destinos posibles de la selección
    const pulse = 0.6 + 0.25 * Math.sin(view.now / 220);
    for (const a of selectedActions(s, view)) {
      const [x, y] = toPx(a.to, cam);
      if (a.type === 'swap') {
        hexPath(ctx, x, y, cam.size * 0.9);
        ctx.strokeStyle = `rgba(255,255,255,${pulse})`;
        ctx.setLineDash([10, 8]);
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        hexPath(ctx, x, y, cam.size * 0.9);
        ctx.fillStyle = `rgba(255,255,255,${0.12 * pulse + 0.05})`;
        ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${pulse})`;
        ctx.beginPath(); ctx.arc(x, y, cam.size * 0.16, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    drawTray(ctx, s, 1 - me, false, view);
    drawTray(ctx, s, me, true, view);
  },

  rulesHtml: `
    <p>Dos jugadores arman un arrecife de fichas hexagonales. <b>Ganás si las seis casillas alrededor de la Perla rival quedan ocupadas</b> (por fichas de cualquier color). Si las dos Perlas quedan rodeadas en la misma jugada, es empate.</p>
    <h3>Turno</h3>
    <p>En tu turno colocás una ficha de tu reserva <b>o</b> movés una tuya. No hay capturas.</p>
    <ul>
      <li><b>Colocar:</b> la primera ficha va al centro; la segunda, pegada a ella. Después, la ficha nueva tiene que tocar una tuya y no puede quedar pegada a la Perla rival.</li>
      <li><b>Perla:</b> tiene que entrar a más tardar en tu ${PERLA_DEADLINE}.º turno. Hasta que esté en juego no podés mover fichas.</li>
      <li><b>Un solo arrecife:</b> no podés mover una ficha si al sacarla el arrecife queda partido en dos.</li>
      <li><b>Deslizar:</b> al deslizarse, una ficha pasa de una casilla a la vecina sólo si exactamente una de las dos casillas que comparten con ese paso está ocupada: no pasa por huecos cerrados ni se despega del arrecife.</li>
      <li>Si no tenés ninguna jugada, pasás automáticamente.</li>
    </ul>
    <h3>Fichas (por jugador)</h3>
    <ul>
      <li><b>Perla ×1:</b> se desliza un paso.</li>
      <li><b>${GLYPH.C} Caballito ×2:</b> salta a una de las seis casillas a distancia 2 que no están en línea recta. Ignora los huecos, pero tiene que caer pegado al arrecife.</li>
      <li><b>${GLYPH.O} Pulpo ×2:</b> se desliza uno o dos pasos, <i>o</i> intercambia su lugar con una ficha propia vecina (no con un Erizo ni otro Pulpo). El intercambio no cambia la forma del arrecife, así que se puede aunque el Pulpo esté trabado.</li>
      <li><b>${GLYPH.K} Cangrejo ×3:</b> se desliza en línea recta hacia la izquierda o la derecha, todos los pasos que quiera.</li>
      <li><b>${GLYPH.E} Erizo ×2:</b> nunca se mueve. Las fichas rivales que se deslizan no pueden <i>pasar</i> por casillas pegadas a él: pueden terminar ahí, pero no seguir de largo.</li>
    </ul>
    <p class="dim small">Tocá una ficha de tu reserva o del tablero para ver adónde puede ir, y después tocá el destino.</p>`,
};
