// Utilidades de dibujo y texto compartidas por los juegos.

export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const BOARD_BG = '#1b2230';
export const CELL_BG = '#243044';
export const LINE = 'rgba(255,255,255,.18)';

export function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); // Safari < 16
}

export function text(ctx, str, x, y, { size = 32, color = '#fff', align = 'center', weight = 600 } = {}) {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(String(str), x, y);
  ctx.textBaseline = 'alphabetic';
}

/** Ficha redonda con un poco de volumen. */
export function disc(ctx, x, y, r, color, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, 'rgba(255,255,255,.45)');
  g.addColorStop(0.5, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(0,0,0,.25)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.globalAlpha = 1;
}

export function ring(ctx, x, y, r, color, width = 4) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
}

/** 0.6 → 0.85 → 0.6… para marcar jugadas posibles. */
export const pulse = (now) => 0.6 + 0.25 * Math.sin(now / 220);

export const playerName = (view, seat) =>
  view.players.find((p) => p.seat === seat)?.name ?? `Jugador ${seat + 1}`;

/** Texto estándar para la barra superior. score: texto opcional ("12–9"). */
export function turnStatus(s, view, { score = '', again = false, hint = '' } = {}) {
  const sfx = score ? ` · ${score}` : '';
  if (s.winner === 'draw') return `Empate${sfx}`;
  if (s.winner != null) return (s.winner === view.seat ? '¡Ganaste!' : `Ganó ${playerName(view, s.winner)}`) + sfx;
  if (s.turn !== view.seat) return `Turno de ${playerName(view, s.turn)}${sfx}`;
  return (again ? 'Jugás de nuevo' : 'Tu turno') + (hint ? ` (${hint})` : '') + sfx;
}

/** Marcador desde el punto de vista de quien mira: "propio–rival". */
export const scoreFor = (view, a, b) => ((view.seat ?? 0) === 0 ? `${a}–${b}` : `${b}–${a}`);

export function waiting(ctx, w, h, now) {
  text(ctx, 'Esperando jugadores…', w / 2, h / 2 + Math.sin(now / 300) * 6,
    { size: Math.round(w / 22), color: 'rgba(255,255,255,.5)' });
}

/** Validación común: partida terminada / turno. Devuelve el motivo o null. */
export function turnError(s, seat) {
  if (s.winner != null) return 'La partida terminó';
  if (seat !== s.turn) return 'No es tu turno';
  return null;
}
