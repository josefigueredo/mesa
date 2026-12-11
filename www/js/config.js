// Configuración. Es lo único que normalmente hay que tocar.
export const CONFIG = {
  // Prefijo de los IDs de sala. En PeerJS los IDs son globales en el servidor
  // público, así que conviene que sea algo propio de tu juego.
  APP_ID: 'mesa-juegos',

  // Cómo se comunican los dos celulares:
  //   'auto'  → usa el relay WebSocket si está disponible, si no PeerJS (WebRTC P2P)
  //   'peer'  → WebRTC P2P con PeerJS (no necesita server propio)
  //   'ws'    → relay WebSocket propio (server/server.js)
  //   'local' → BroadcastChannel: dos pestañas del mismo navegador (para desarrollo)
  // Se puede pisar por URL con ?t=ws / ?t=local (útil para desarrollo).
  TRANSPORT: 'peer',

  // URL del relay WebSocket. Vacía = mismo origen que la página (/relay).
  RELAY_URL: '',

  // Opciones para new Peer(): servidor PeerJS propio y/o servidores TURN.
  // Ej: { host: 'mi-peer.example.com', secure: true, config: { iceServers: [...] } }
  PEER_OPTIONS: { debug: 1 },

  ROOM_CODE_LENGTH: 5,
  CONNECT_TIMEOUT_MS: 20000,
};

/** URL base que va en el QR (sin query): la página actual, o la IP de LAN con el server de desarrollo. */
export async function resolvePublicBase() {
  const here = location.origin + location.pathname;
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    // Server de desarrollo: nos dice la IP de LAN para que el otro celu llegue.
    try {
      const r = await fetch('lan.json', { cache: 'no-store' });
      if (r.ok) {
        const { url } = await r.json();
        if (url) return url + location.pathname;
      }
    } catch { /* sin server de desarrollo */ }
  }
  return here;
}

export function defaultRelayUrl() {
  if (CONFIG.RELAY_URL) return CONFIG.RELAY_URL;
  if (!/^https?:$/.test(location.protocol)) return null;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}${location.pathname.replace(/[^/]*$/, '')}relay`;
}
