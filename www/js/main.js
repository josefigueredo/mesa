import { CONFIG, resolvePublicBase } from './config.js';
import { createTransport, pickHostTransportKind } from './net/transports/index.js';
import { Session } from './net/session.js';
import { Board, seatColor } from './board.js';
import { localNetState, requestLocalNet } from './net/localnet.js';
import { GAMES, DEFAULT_GAME } from './game/index.js';
import qrcode from '../vendor/qrcode.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

// Identidad por pestaña: sobrevive a un reload (para recuperar el asiento) pero
// dos pestañas del mismo navegador son jugadores distintos.
// Ojo: crypto.randomUUID() sólo existe en contextos seguros (HTTPS/localhost) y el
// celular entra por http://IP-de-LAN; getRandomValues sí está siempre.
const randomId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const clientId = sessionStorage.clientId ??= randomId();
const savedName = localStorage.playerName || `Jugador ${Math.floor(Math.random() * 900 + 100)}`;

let session = null;
let board = null;

// ───────────── Pantallas ─────────────

function show(panelId) {
  for (const id of ['boot', 'home', 'join', 'lobby', 'status-panel', 'help', 'picker']) $(id).hidden = id !== panelId;
}

function showStatus(text, { error = false, retry = null, retryLabel = 'Reintentar', detail = '' } = {}) {
  show('status-panel');
  $('status-text').textContent = text;
  $('status-detail').textContent = detail ? `Diagnóstico: ${detail}` : '';
  $('status-detail').hidden = !detail;
  $('status-spinner').hidden = error;
  $('btn-retry').hidden = !retry;
  $('btn-retry').onclick = retry;
  $('btn-retry').textContent = retryLabel;
  $('btn-home').hidden = !error;
}

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function goHome() {
  location.href = location.pathname; // sin ?room
}

// ───────────── Anfitrión ─────────────

function randomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I
  const bytes = crypto.getRandomValues(new Uint8Array(CONFIG.ROOM_CODE_LENGTH));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

async function createGame() {
  const name = saveName($('name'));
  showStatus('Creando sala…');
  try {
    const kind = await pickHostTransportKind(params.get('t') || CONFIG.TRANSPORT);
    for (let attempt = 0; ; attempt++) {
      const code = randomCode();
      const s = new Session({ transport: createTransport(kind), games: GAMES, gameId: DEFAULT_GAME, clientId, name });
      try {
        await s.host(code);
        session = s;
        break;
      } catch (err) {
        s.close();
        if (attempt < 3 && /en uso/.test(err.message)) continue;
        throw err;
      }
    }
    startTable();
    await showLobby();
  } catch (err) {
    console.error(err);
    showStatus(`No se pudo crear la sala: ${err.message}`, { error: true, retry: createGame });
  }
}

async function buildJoinUrl() {
  const url = new URL(await resolvePublicBase());
  url.search = '';
  url.searchParams.set('room', session.code);
  url.searchParams.set('t', session.transport.kind);
  if (session.transport.kind === 'ws' && CONFIG.RELAY_URL) url.searchParams.set('relay', CONFIG.RELAY_URL);
  return url.toString();
}

async function showLobby() {
  show('lobby');
  $('lobby-code').textContent = session.code;
  $('lobby-transport').textContent = {
    peer: 'Conexión directa P2P (WebRTC · PeerJS)',
    ws: `Relay WebSocket · ${session.transport.url}`,
    local: 'Modo local: abrí el link en otra pestaña de este navegador',
  }[session.transport.kind];

  const url = await buildJoinUrl();
  const warn = $('lobby-warn');
  warn.hidden = true;
  if (/^https?:\/\/(localhost|127\.|\[::1\])/.test(url) && session.transport.kind !== 'local') {
    warn.hidden = false;
    warn.textContent = 'El link apunta a localhost: otro celular no va a poder abrirlo. Usá `npm start` (detecta la IP de LAN) o la página publicada.';
  }

  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true, alt: url });

  $('btn-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast('Link copiado'); }
    catch { prompt('Copiá el link:', url); }
  };
  $('btn-share').hidden = !navigator.share;
  $('btn-share').onclick = () => navigator.share({ title: 'Sumate a la partida', url }).catch(() => {});
  renderLobbyPlayers();
}

function renderLobbyPlayers() {
  if (!session) return;
  const { players, phase } = session.room;
  $('lobby-players').innerHTML = players.map((p) =>
    `<li><span class="dot ${p.connected ? '' : 'off'}" style="background:${seatColor(p.seat ?? 0)}"></span>${escapeHtml(p.name)}${p.seat == null ? ' (espectador)' : ''}${p.clientId === clientId ? ' · vos' : ''}</li>`,
  ).join('');
  $('btn-close-lobby').hidden = phase === 'lobby';
}

// ───────────── Invitado ─────────────

/** Pantalla del invitado al abrir el link del QR: pide el nombre antes de conectar. */
async function showJoinPrompt(code) {
  show('join');
  $('join-room').textContent = code;
  $('join-name').value = savedName;
  // Permiso de micrófono para que Chrome use la IP local real (ver net/localnet.js).
  const askMic = (await localNetState()) === 'prompt';
  $('join-mic-note').hidden = !askMic;
  $('btn-join-nomic').hidden = !askMic;
  $('join-name-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = saveName($('join-name'));
    if (askMic) await requestLocalNet();
    joinGame(code, name);
  };
  $('btn-join-nomic').onclick = () => joinGame(code, saveName($('join-name')));
}

async function joinGame(code, name) {
  showStatus(`Conectando a la sala ${code}…`);
  let s = null;
  try {
    const kind = params.get('t') || (await pickHostTransportKind(CONFIG.TRANSPORT));
    s = new Session({ transport: createTransport(kind, { relayUrl: params.get('relay') }), games: GAMES, clientId, name });
    await s.join(code);
    session = s;
    session.on('disconnected', () =>
      showStatus('Se perdió la conexión con el anfitrión.', { error: true, retry: () => location.reload() }));
    show(null);
    startTable();
  } catch (err) {
    console.error(err);
    s?.close();
    // Si falló la conexión directa y todavía no hay permiso de micrófono, ofrecer reintentar con él.
    const offerMic = err.code === 'p2p' && (await localNetState()) === 'prompt';
    showStatus(`No se pudo conectar: ${err.message}`, {
      error: true,
      detail: err.detail,
      retryLabel: offerMic ? 'Reintentar con micrófono' : 'Reintentar',
      retry: async () => { if (offerMic) await requestLocalNet(); joinGame(code, name); },
    });
  }
}

// ───────────── Mesa (común a ambos) ─────────────

let lobbyAutoClosed = false;
let pickerManual = false;

function startTable() {
  $('hud').hidden = false;
  $('btn-show-qr').hidden = !session.isHost;
  board = new Board($('board'), { session });

  session.on('sync', onRoomChange);
  session.on('notice', (text) => toast(text));
  if (session.isHost) {
    session.transport.on('peer-connecting', () => toast('Alguien se está conectando…'));
    session.transport.on('peer-failed', (_id, detail) => {
      toast('Un invitado no pudo conectarse');
      $('lobby-warn').hidden = false;
      $('lobby-warn').textContent = 'Un invitado intentó entrar pero no se pudo abrir la conexión directa entre los dispositivos.';
      $('lobby-diag').hidden = !detail;
      $('lobby-diag').textContent = detail ? `Diagnóstico: ${detail}` : '';
    });
  }
  session.on('reject', (reason) => toast(reason));
  session.on('player-join', (p) => p.clientId !== clientId && toast(`${p.name} se unió`));
  session.on('player-leave', (p) => toast(`${p.name} se desconectó`));
  session.on('latency', (ms) => { $('hud-latency').textContent = `${ms} ms`; });
  session.on('error', (err) => console.warn('transport error', err));
  onRoomChange(session.room);
}

function onRoomChange(room) {
  updateHud();
  updateHelp();
  renderLobbyPlayers();
  $('btn-games').hidden = session.seat == null || room.phase === 'lobby';

  // Cuando llegan todos, el anfitrión pasa solo del QR a lo que sigue.
  if (session.isHost && room.phase !== 'lobby' && !lobbyAutoClosed && !$('lobby').hidden) {
    lobbyAutoClosed = true;
    show(null);
  }
  const panelOpen = ['lobby', 'help', 'picker', 'status-panel', 'boot'].some((id) => !$(id).hidden);
  if (room.phase === 'picking' && session.seat != null && !panelOpen) openPicker(false);
  // Si el otro eligió mientras yo tenía el selector abierto por la fase de elección, lo cierro.
  if (room.phase === 'playing' && !$('picker').hidden && !pickerManual) show(null);
}

// ───────────── Selector de juego ─────────────

function openPicker(manual) {
  pickerManual = manual;
  const { gameId, phase } = session.room;
  $('picker-list').innerHTML = Object.entries(GAMES).map(([id, g]) => `
    <button class="game-card ${id === gameId ? 'current' : ''}" data-id="${id}">
      <b>${escapeHtml(g.name)}</b>
      <span class="dim small">${escapeHtml(g.description ?? '')}</span>
      ${id === gameId ? '<span class="small tag">En juego · elegirlo empieza una partida nueva</span>' : ''}
    </button>`).join('');
  $('btn-close-picker').hidden = !(manual && phase === 'playing');
  show('picker');
}

function onPick(e) {
  const id = e.target.closest('[data-id]')?.dataset.id;
  if (!id) return;
  const { phase, game: state } = session.room;
  const inProgress = phase === 'playing' && state && !session.game?.isOver?.(state);
  if (inProgress && !confirm(`¿Dejar la partida actual y empezar ${GAMES[id].name}?`)) return;
  pickerManual = false;
  show(null);
  session.chooseGame(id);
}

function updateHelp() {
  const g = session?.game;
  $('btn-help').hidden = !g?.rulesHtml;
  $('help-title').textContent = g?.name ?? '';
  $('help-body').innerHTML = g?.rulesHtml ?? '';
}

function updateHud() {
  const { room, seat } = session;
  $('hud-code').textContent = session.code;
  $('hud-status').textContent =
    room.phase === 'playing' ? session.game?.status?.(room.game, { seat, players: room.players, phase: room.phase }) ?? ''
    : room.phase === 'picking' ? 'Eligiendo juego…'
    : 'Esperando jugadores…';
  $('hud-players').innerHTML = room.players.filter((p) => p.seat != null).map((p) =>
    `<span class="dot ${p.connected ? '' : 'off'}" title="${escapeHtml(p.name)}" style="background:${seatColor(p.seat)}"></span>`,
  ).join('');
}

// ───────────── Utilidades / arranque ─────────────

function saveName(input) {
  const name = input.value.trim() || savedName;
  localStorage.playerName = name;
  return name;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

$('name').value = savedName;
$('btn-create').onclick = createGame;
$('btn-home').onclick = goHome;
$('btn-show-qr').onclick = showLobby;
const closePanel = () => { pickerManual = false; show(null); if (session) onRoomChange(session.room); };
$('btn-close-lobby').onclick = closePanel;
$('btn-restart').onclick = () => session?.restart();
$('btn-help').onclick = () => show('help');
$('btn-games').onclick = () => openPicker(true);
$('picker-list').onclick = onPick;
$('btn-close-picker').onclick = closePanel;
$('btn-close-help').onclick = closePanel;
$('join-form').onsubmit = (e) => {
  e.preventDefault();
  const code = $('join-code').value.trim().toUpperCase();
  if (!code) return;
  const next = new URLSearchParams({ room: code });
  for (const k of ['t', 'debug']) if (params.has(k)) next.set(k, params.get(k)); // conservar modo de prueba
  location.search = `?${next}`;
};

// Gancho para pruebas automáticas (tests/e2e.mjs): sólo con ?debug en la URL.
if (params.has('debug')) window.__mesa = { GAMES, get session() { return session; }, get board() { return board; } };

const room = params.get('room');
if (room) showJoinPrompt(room.toUpperCase());
else show('home');
