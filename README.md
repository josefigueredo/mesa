# Mesa: juegos de mesa entre dos celulares por QR

**Jugar:** https://josefigueredo.github.io/mesa/

Una página web que muestra un QR. Otro celular lo escanea,
abre **la misma página** y los dos quedan conectados alrededor de un canvas común.
Cuando están los dos conectados, eligen el juego. Se puede cambiar en cualquier momento con el botón **Juegos**. Cualquiera de los dos jugadores puede elegir y al otro le llega un aviso. Hoy hay siete:

- **Coralia:** juego original de fichas hexagonales. Reglas en [docs/coralia.md](docs/coralia.md).
- **Hex:** unir tus dos lados del rombo; con regla del pastel.
- **Reversi:** encerrar fichas rivales para darlas vuelta.
- **Cinco en línea:** 15×15; se juega con dos toques (elegir y confirmar).
- **Puntos y cajas:** 5×5 cajas; cerrar una caja da turno extra.
- **Mancala:** variante Kalah, 6 hoyos × 4 semillas.
- **Ta-te-ti:** tres en línea, útil para probar la conexión.

Las reglas de cada uno están en el botón «?» de la partida.

Sin build: HTML + ES modules + dos librerías vendorizadas (PeerJS, qrcode-generator).

## Probarlo

```bash
npm install
npm start            # http://localhost:8080  (imprime también la URL de LAN)
npm test             # reglas y partidas al azar de todos los juegos (Node, sin navegador)
npm run e2e          # dos celulares simulados en Chromium juegan todo tocando la pantalla
```

`npm run e2e` usa Playwright. La primera vez hay que bajar el navegador con `npx playwright install chromium`. Por defecto va por el relay local; con `npm run e2e -- --peer` prueba WebRTC (necesita internet) y con `-- --headed` muestra el navegador. Deja capturas de cada juego en `e2e/output/`. Para eso cada juego implementa `taps()`, y la página expone su sesión en `window.__mesa` solo si la URL tiene `?debug`.

1. En la compu (o en un celu) abrí la URL y tocá **Crear partida**.
2. Escaneá el QR con otro celular **en la misma Wi-Fi**. Los dos se conectan por WebRTC, así que necesitan internet para la señalización de PeerJS. El server le dice a la página su IP de LAN, así que el QR no apunta a `localhost`.
3. Cuando entran 2 jugadores aparece el selector de juego. Cada uno ve el cursor del otro.

Sin celulares: abrí `http://localhost:8080/?t=local`, creá la partida y abrí el link en otra pestaña.

## Cómo se conectan

| Transporte | Cuándo | Server |
|---|---|---|
| `peer` | **Por defecto.** WebRTC P2P vía PeerJS | Señalización pública de PeerJS (o la tuya) |
| `ws` | Con `?t=ws` o `TRANSPORT: 'ws'` | `server/server.js` |
| `local` | Con `?t=local`: dos pestañas del mismo navegador | Ninguno |

`CONFIG.TRANSPORT` está en `'peer'`. Con `'auto'`, el anfitrión prueba primero el relay y, si no lo encuentra, usa PeerJS. El parámetro `?t=` en la URL del anfitrión pisa la configuración. El transporte elegido viaja en el QR (`?room=CODE&t=peer`), así el invitado usa el mismo.

**Modelo:** el anfitrión es autoritativo. Los invitados mandan *acciones*. El anfitrión las valida (`game.validate`), las aplica (`game.apply`) y difunde el estado completo. Si un invitado recarga la página, recupera su asiento (identidad en `sessionStorage`).

## Publicar

Cada push a `main` corre `npm test` y, si pasa, publica `www/` en GitHub Pages (`.github/workflows/pages.yml`). El QR usa la dirección de la página, así que en la versión publicada apunta a la versión publicada y en desarrollo, a la IP de tu red local.

## Hacer tu juego

Copiá `www/js/game/tateti.js` (simple) o `www/js/game/coralia/` (reglas separadas del dibujo, con tests) e implementá la interfaz que está documentada arriba de `tateti.js`. Después sumalo al catálogo en `www/js/game/index.js`; ahí también podés fijar `DEFAULT_GAME` para saltear el selector.

- `setup / validate / apply` corren **solo en el anfitrión**. El estado tiene que ser JSON serializable.
- `render / pointer / status` corren en todos. Dibujás en coordenadas de `world` y el escalado y el DPR los resuelve `board.js`.
- Para efectos que no tocan el estado (animaciones, "señalar" una pieza, chat) usá `session.fx(data)` y escuchá `session.on('fx', (seat, data) => …)`.

## Estructura

```
www/
  index.html, css/style.css
  js/config.js               ← transporte, PeerJS/TURN, prefijo de salas
  js/main.js                 ← flujo: inicio → QR (anfitrión) / conectando (invitado) → mesa
  js/board.js                ← canvas compartido, escalado, input, cursores remotos
  js/net/session.js          ← sala, asientos, acciones, sync, ping
  js/net/transports/         ← peer.js · ws.js · local.js (misma interfaz)
  js/game/index.js           ← catálogo de juegos (GAMES) y juego por defecto
  js/game/coralia/rules.js   ← reglas puras de Coralia (corren en el anfitrión y en Node)
  js/game/coralia/index.js   ← dibujo, bandejas, selección, cámara, texto de reglas
  js/game/tateti.js          ← ta-te-ti (el ejemplo más simple de la interfaz)
  js/game/hex.js, reversi.js, gomoku.js, dots.js, mancala.js
  js/game/common.js          ← utilidades de dibujo y texto compartidas
  vendor/                    ← peerjs.min.js 1.5.5, qrcode.mjs 2.0.4 (MIT)
docs/coralia.md              ← reglamento
tests/                       ← tests de reglas y de todos los juegos del catálogo (npm test)
e2e/play.mjs                 ← prueba en navegador con Playwright (npm run e2e)
.github/workflows/pages.yml  ← tests + publicación en GitHub Pages
server/server.js             ← estáticos + /lan.json + relay WebSocket
```

## Conexión entre dispositivos

WebRTC conecta los dos dispositivos directo. Hay tres casos que conviene conocer:

- **Misma Wi-Fi:** por privacidad, Chrome oculta la IP local detrás de un nombre `.local`, y muchos routers no dejan resolverlo. Por eso, al unirse, la página pide permiso de micrófono: con ese permiso Chrome usa la IP local real. No se graba ni se envía audio; se puede entrar sin darlo (`www/js/net/localnet.js`).
- **Datos móviles o redes distintas:** muchas veces la conexión directa no se puede y hace falta un servidor TURN que retransmita. Los TURN que trae PeerJS ya no existen, así que hay que configurar uno propio en `www/js/config.js`: `ICE_SERVERS` (fijos) o `ICE_SERVERS_URL` (una URL que devuelve credenciales, como la de Metered).
- **Si falla:** la pantalla muestra un «Diagnóstico» con las rutas que probó WebRTC (`host(mdns)` IP local oculta, `host(ip)` IP local real, `srflx` IP pública, `relay` TURN), sin mostrar direcciones.

## Tené en cuenta

- **El servidor público de PeerJS** (señalización) sirve para prototipar. Para producción levantá tu propio `peerjs-server` y apuntá `PEER_OPTIONS` a él.
- El `clientId` no es un secreto: alcanza para recuperar el asiento, pero no sirve como autenticación.
