import { SOCKET_CLOSE_REMOVED, reconnectDelay } from "./messages";

/**
 * Issue #375: the live socket's connect and reconnect loop, with the browser parts injected so the tests drive it in Node. It reconnects with backoff (1 s, doubling, up to 30 s);
 * a "ping" every 25 s keeps idle proxies from dropping it; a player removed from a group gets close code 4003 and it stops.
 * Issue #533: a browser cannot read the HTTP status of a refused upgrade (the close is 1006). So when a socket closes without having opened, `probe` asks the same address
 * as a plain GET (the portal's ticket check, no upgrade): 401 (signed out) or 403 (no access) stops the loop for good. Any other answer, or a failed probe, keeps the backoff.
 */
export type SocketState = "off" | "connecting" | "open" | "closed";
export type SocketLike = {
  onopen: (() => void) | null; onmessage: ((message: { data: unknown }) => void) | null; onclose: ((close: { code: number }) => void) | null;
  send: (data: string) => void; close: (code?: number, reason?: string) => void;
};
export const PING_MS = 25_000;
/**
 * The real timers, each called bare. Never pass `setTimeout` itself as an object member: Chrome throws "Illegal invocation" when it runs with `this` set to that object
 * (QA of #541: no ping, no reconnect and no count read on every page).
 */
export type Timers = { set: (run: () => void, ms: number) => unknown; clear: (handle: never) => void; every: (run: () => void, ms: number) => unknown; stopEvery: (handle: never) => void };
export const BROWSER_TIMERS: Timers = {
  set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle), every: (run, ms) => setInterval(run, ms), stopEvery: handle => clearInterval(handle),
};
/** The handshake answers after which the client never tries again: signed out, or no access to the room. */
export const givesUp = (status: number | null) => status === 401 || status === 403;

export function runSocketLoop({ open, probe, onEvent, onState, timers = BROWSER_TIMERS }: {
  open: () => SocketLike; /** The plain GET of the socket address: its status, or null when it failed. */ probe: () => Promise<number | null>;
  onEvent: (data: string) => void; onState: (update: (current: SocketState) => SocketState) => void;
  timers?: Timers;
}): () => void {
  let socket: SocketLike | null = null, retry: unknown, ping: unknown, delay: number | null = null, stopped = false;
  const later = () => { delay = reconnectDelay(delay); retry = timers.set(connect, delay); };
  function connect() {
    if (stopped) return;
    onState(current => current === "open" ? "closed" : current === "off" ? "connecting" : current);
    let opened = false;
    const current = socket = open();
    current.onopen = () => { opened = true; delay = null; onState(() => "open"); ping = timers.every(() => { try { current.send("ping"); } catch { /* closing */ } }, PING_MS); };
    current.onmessage = message => { if (typeof message.data === "string" && message.data !== "pong") onEvent(message.data); };
    current.onclose = close => {
      if (ping !== undefined) timers.stopEvery(ping as never);
      ping = undefined;
      onState(() => "closed");
      if (stopped || close.code === SOCKET_CLOSE_REMOVED) return;
      if (opened) { later(); return; }
      void probe().catch(() => null).then(status => { if (stopped) return; if (givesUp(status)) { stopped = true; return; } later(); });
    };
  }
  connect();
  return () => {
    stopped = true;
    if (retry !== undefined) timers.clear(retry as never);
    if (ping !== undefined) timers.stopEvery(ping as never);
    try { socket?.close(1000, "left"); } catch { /* closed */ }
  };
}
