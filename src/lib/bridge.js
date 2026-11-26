// Talking to the service worker: one request helper and one live channel.

/** Sends a request and unwraps the worker's `{ ok, data, error }` envelope. */
export async function call(type, payload = {}) {
  const response = await chrome.runtime.sendMessage({ type, payload });
  if (!response) throw new Error('worker_unavailable');
  if (!response.ok) throw Object.assign(new Error(response.error), { status: response.status ?? 0 });
  return response.data;
}

/**
 * Opens the persistent channel that streams job state. The port doubles as the
 * worker's keep-alive, so it is re-established if MV3 ever tears it down.
 */
export function connectLive(handlers) {
  let port = null;
  let heartbeat = null;

  const open = () => {
    port = chrome.runtime.connect({ name: 'live' });
    port.onMessage.addListener((message) => handlers[message.type]?.(message));
    port.onDisconnect.addListener(() => {
      clearInterval(heartbeat);
      port = null;
      setTimeout(open, 400);
    });
    heartbeat = setInterval(() => {
      try {
        port?.postMessage({ type: 'ping' });
      } catch {
        /* the disconnect handler will reopen */
      }
    }, 15_000);
  };

  open();
  return () => {
    clearInterval(heartbeat);
    port?.disconnect();
  };
}
