// Conexión en la misma Wi-Fi.
//
// Por privacidad, Chrome no comparte la IP local en WebRTC: la reemplaza por un nombre
// al azar terminado en .local (mDNS) que el otro dispositivo tiene que resolver. Muchos
// routers no lo permiten y entonces la conexión directa falla aunque estén en la misma red.
// Si la página tiene permiso de micrófono, Chrome usa la IP local real. No se graba ni se
// envía audio: se pide el permiso y se suelta el micrófono al instante.

/** 'granted' | 'prompt' | 'denied' | 'unsupported' */
export async function localNetState() {
  if (!navigator.mediaDevices?.getUserMedia || !navigator.permissions) return 'unsupported';
  try {
    return (await navigator.permissions.query({ name: 'microphone' })).state;
  } catch {
    return 'unsupported';
  }
}

/**
 * Pide el permiso (si hace falta) y suelta el micrófono. Devuelve si quedó concedido.
 * Si la persona no contesta el pedido en `waitMs`, sigue sin el permiso.
 */
export async function requestLocalNet(waitMs = 20000) {
  const ask = navigator.mediaDevices.getUserMedia({ audio: true }).then(
    (stream) => { stream.getTracks().forEach((t) => t.stop()); return true; },
    () => false,
  );
  return Promise.race([ask, new Promise((res) => setTimeout(() => res(false), waitMs))]);
}
