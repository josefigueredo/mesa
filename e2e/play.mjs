// Prueba de punta a punta en navegador (Playwright + Chromium móvil):
// dos "celulares" en contextos separados se conectan por el link del QR, eligen
// cada juego del catálogo y lo juegan TOCANDO el canvas. Verifica que cada toque
// produzca exactamente la jugada esperada y que los dos vean el mismo estado.
//
//   npm run e2e                 relay WebSocket local (no necesita internet)
//   npm run e2e -- --peer       WebRTC con PeerJS (necesita internet)
//   npm run e2e -- --headed     mirando el navegador
//
// Capturas en e2e/output/.
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { GAMES } from '../www/js/game/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = fileURLToPath(new URL('./output/', import.meta.url));
// Puerto libre cualquiera, para no chocar con otros servicios.
const PORT = await new Promise((res) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => res(port)); }); });
const BASE = `http://localhost:${PORT}`;
const TRANSPORT = process.argv.includes('--peer') ? 'peer' : 'ws';
const MOVES = { coralia: 10, dots: 14, default: 8 };

let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const failures = [];
const check = (ok, msg) => { if (!ok) { failures.push(msg); console.log(`   ✖ ${msg}`); } };

// ───────────── Server ─────────────
const server = spawn(process.execPath, ['server/server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) } });
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => d.toString().includes('Local:') && res());
  server.on('exit', (c) => rej(new Error(`el server terminó (${c})`)));
});
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({
  headless: !process.argv.includes('--headed'),
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], // permiso de micrófono sin audio real
});
try {
  const phone = devices['Pixel 7'];
  const [host, guest] = await Promise.all([0, 1].map(async (n) => {
    const page = await (await browser.newContext({ ...phone, permissions: ['microphone'] })).newPage();
    page.label = n === 0 ? 'anfitrión' : 'invitado';
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
    page.on('dialog', (d) => d.accept()); // "¿Dejar la partida actual…?"
    return page;
  }));
  const both = [host, guest];
  const shot = (page, name) => page.screenshot({ path: `${OUT}${name}-${page === host ? 'anfitrion' : 'invitado'}.png`, scale: 'css' });
  const room = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__mesa.session.room)));

  // ───────────── Conexión por QR ─────────────
  console.log(`Transporte: ${TRANSPORT}`);
  await host.goto(`${BASE}/?debug&t=${TRANSPORT}`);
  await host.fill('#name', 'Ana');
  await host.tap('#btn-create');
  await host.waitForSelector('#lobby:not([hidden]) #qr svg', { timeout: 20000 });
  const qrUrl = await host.locator('#qr description').textContent();
  console.log(`QR → ${qrUrl}`);
  check(/room=[A-Z0-9]+/.test(qrUrl) && qrUrl.includes(`t=${TRANSPORT}`), 'el QR no tiene sala/transporte');
  await shot(host, '00-qr');

  await guest.goto(`${qrUrl}&debug`);
  await guest.waitForSelector('#join:not([hidden])');
  await shot(guest, '01-unirse');
  await guest.fill('#join-name', 'Beto');
  await guest.tap('#join-name-form button');
  await Promise.all(both.map((p) => p.waitForSelector('#picker:not([hidden])', { timeout: 20000 })));
  await shot(guest, '02-selector');
  const seatOf = { [await host.evaluate(() => window.__mesa.session.seat)]: host, [await guest.evaluate(() => window.__mesa.session.seat)]: guest };
  console.log('Conectados; los dos ven el selector.\n');

  // ───────────── Cada juego ─────────────
  let chooser = guest;
  for (const [id, game] of Object.entries(GAMES)) {
    console.log(`▶ ${game.name}`);
    if (await chooser.locator('#picker').isHidden()) await chooser.tap('#btn-games');
    await chooser.tap(`.game-card[data-id="${id}"]`);
    await Promise.all(both.map((p) => p.waitForFunction((g) => {
      const r = window.__mesa.session.room;
      return r.gameId === g && r.phase === 'playing';
    }, id, { timeout: 5000 })));
    await Promise.all(both.map((p) => p.waitForSelector('#picker', { state: 'hidden' })));
    chooser = chooser === host ? guest : host;

    let played = 0;
    for (; played < (MOVES[id] ?? MOVES.default); played++) {
      const r = await room(host);
      if (game.isOver(r.game)) break;
      const seat = r.game.turn;
      const page = seatOf[seat];
      const moves = game.moves(r.game);
      const action = moves[Math.floor(rand() * moves.length)];
      const expected = JSON.stringify(game.apply(structuredClone(r.game), action, seat));

      await page.waitForTimeout(id === 'coralia' ? 700 : 60); // Coralia: esperar que la cámara se acomode
      const points = await page.evaluate((a) => {
        const { session, board } = window.__mesa;
        const view = { seat: session.seat, players: session.room.players };
        return session.game.taps(session.room.game, a, view).map(([x, y]) => board.toClient(x, y));
      }, action);
      for (const p of points) { await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(120); }

      const ok = await Promise.all(both.map((p) => p.waitForFunction((seq) => window.__mesa.session.room.seq > seq, r.seq, { timeout: 4000 })
        .then(() => true, () => false)));
      if (!ok.every(Boolean)) {
        check(false, `${game.name}: tocar ${JSON.stringify(points.map((p) => [Math.round(p.x), Math.round(p.y)]))} no produjo ${JSON.stringify(action)} (${page.label})`);
        break;
      }
      const [a, b] = await Promise.all(both.map((p) => room(p).then((x) => JSON.stringify(x.game))));
      check(a === b, `${game.name}: los dos celulares ven estados distintos`);
      check(a === expected, `${game.name}: el toque produjo otra jugada que ${JSON.stringify(action)}`);
    }

    const status = await guest.textContent('#hud-status');
    console.log(`   ${played} jugadas por toque · invitado ve: "${status}"`);
    await Promise.all(both.map((p) => shot(p, `10-${id}`)));
  }

  // ───────────── Reglas ─────────────
  await guest.tap('#btn-help');
  await guest.waitForSelector('#help:not([hidden])');
  await shot(guest, '20-reglas');
  await guest.tap('#btn-close-help');

  for (const p of both) {
    const fits = await p.evaluate(() => document.getElementById('board').getBoundingClientRect().bottom <= innerHeight + 1);
    check(fits, `el canvas es más grande que la pantalla en el ${p.label}`);
    check(p.errors.length === 0, `errores en el ${p.label}: ${p.errors.join(' | ')}`);
    check(await p.locator('#fatal').isHidden(), `el recuadro de errores quedó visible en el ${p.label}`);
  }
  const latency = await guest.textContent('#hud-latency');
  console.log(`\nLatencia mostrada: ${latency || '(sin dato)'} · capturas en e2e/output/`);
} catch (err) {
  failures.push(err.message);
  console.error(err);
} finally {
  await browser.close();
  server.kill();
}

console.log(failures.length ? `\n✖ ${failures.length} problema(s)` : '\n✔ Todo bien');
process.exit(failures.length ? 1 : 0);
