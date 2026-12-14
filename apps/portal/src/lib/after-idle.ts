/**
 * Issue #537 (PRD #535, decision 10): polls, sockets and the page-focus refetch start after hydration, once the browser is idle, never in the first-paint path.
 * `afterIdle` runs `run` once at the next idle period (`requestIdleCallback`), or after `timeout` ms at the latest, and answers a cancel. Browsers without
 * `requestIdleCallback` (Safari) wait `fallback` ms instead. Pure, with the host injected, so the tests drive it in Node.
 */
export type IdleHost = {
  requestIdle?: (run: () => void, timeout: number) => unknown; cancelIdle?: (handle: never) => void;
  set: (run: () => void, ms: number) => unknown; clear: (handle: never) => void;
};
/** At most this long after hydration before a poll or socket starts, even on a busy page. */
export const IDLE_TIMEOUT_MS = 1500;
/** Without `requestIdleCallback`: a short wait, past the first paint and hydration work. */
export const IDLE_FALLBACK_MS = 200;

/** The real browser host. Each function is called bare (wrapped in an arrow): Chrome throws "Illegal invocation" when a timer runs with `this` set to another object (#541). */
export function browserIdleHost(): IdleHost {
  const idle = typeof window !== "undefined" && typeof window.requestIdleCallback === "function";
  return {
    ...(idle ? { requestIdle: (run: () => void, timeout: number) => window.requestIdleCallback(() => run(), { timeout }), cancelIdle: (handle: never) => window.cancelIdleCallback(handle) } : {}),
    set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle),
  };
}

export function afterIdle(run: () => void, host: IdleHost = browserIdleHost(), timeout = IDLE_TIMEOUT_MS): () => void {
  let done = false;
  const once = () => { if (!done) { done = true; run(); } };
  if (host.requestIdle && host.cancelIdle) {
    const handle = host.requestIdle(once, timeout), cancel = host.cancelIdle;
    return () => { if (!done) { done = true; cancel(handle as never); } };
  }
  const handle = host.set(once, IDLE_FALLBACK_MS);
  return () => { if (!done) { done = true; host.clear(handle as never); } };
}
