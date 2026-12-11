// Contrato común de un transporte:
//   host(room) → Promise<selfId>      join(room) → Promise<selfId>
//   send(to|null, msg)                close()
//   eventos: 'message'(from, msg) · 'peer-join'(id) · 'peer-leave'(id) · 'error'(err) · 'close'()
import { CONFIG, defaultRelayUrl } from '../../config.js';
import { PeerTransport } from './peer.js';
import { WsTransport } from './ws.js';
import { LocalTransport } from './local.js';

export function createTransport(kind, { relayUrl } = {}) {
  const common = { appId: CONFIG.APP_ID, timeoutMs: CONFIG.CONNECT_TIMEOUT_MS };
  switch (kind) {
    case 'peer': return new PeerTransport({ ...common, peerOptions: CONFIG.PEER_OPTIONS });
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
