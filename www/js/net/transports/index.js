// Contrato común de un transporte:
//   host(room) → Promise<selfId>      join(room) → Promise<selfId>
//   send(to|null, msg)                close()
//   eventos: 'message'(from, msg) · 'peer-join'(id) · 'peer-leave'(id) · 'error'(err) · 'close'()
import { CONFIG, defaultRelayUrl } from '../../config.js';
import { PeerTransport } from './peer.js';
import { WsTransport } from './ws.js';
import { LocalTransport } from './local.js';

let iceServers;
/** Servidores ICE: los fijos más los que devuelva ICE_SERVERS_URL (una sola vez por carga). */
export function loadIceServers() {
  return (iceServers ??= (async () => {
    const list = [...CONFIG.ICE_SERVERS];
    if (CONFIG.ICE_SERVERS_URL) {
      try {
        const r = await fetch(CONFIG.ICE_SERVERS_URL, { signal: AbortSignal.timeout(5000) });
        if (r.ok) list.push(...(await r.json()));
      } catch (err) {
        console.warn('No se pudieron obtener servidores TURN', err);
      }
    }
    return list;
  })());
}

export function createTransport(kind, { relayUrl } = {}) {
  const common = { appId: CONFIG.APP_ID, timeoutMs: CONFIG.CONNECT_TIMEOUT_MS };
  switch (kind) {
    case 'peer': return new PeerTransport({ ...common, peerOptions: CONFIG.PEER_OPTIONS, getIceServers: loadIceServers });
    case 'ws': return new WsTransport({ ...common, url: relayUrl || defaultRelayUrl() });
    case 'local': return new LocalTransport(common);
    default: throw new Error(`Transporte desconocido: ${kind}`);
  }
}

/** Para el anfitrión: resuelve 'auto' según lo que haya disponible. */
export async function pickHostTransportKind(requested = CONFIG.TRANSPORT) {
  if (requested !== 'auto') return requested;
  const relay = defaultRelayUrl();
  if (relay && (await WsTransport.probe(relay))) return 'ws';
  return 'peer';
}
