import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Issue #536 (PRD #535, decision 12): a `Server-Timing` header on portal page responses, so a browser, the baseline script and production web-vitals can tell
 * server time from network and browser time.
 * - `gate`: how long the `(app)` layout took to pass its session, role and redirect gates (`markGate`). Present only on `(app)` pages whose gates ended before the
 *   response headers were sent (today the layout awaits everything first, so it always is).
 * - `total`: from the Worker receiving the request to the response headers (the server part of TTFB).
 *
 * The Worker entry (worker.ts) runs each request inside `withServerTiming`; the layout calls `markGate` within the same request. worker.ts and the Next.js server
 * bundle each get their own copy of this module, so the store lives on `globalThis` under a fixed symbol and both copies share it.
 * Next.js cannot set a header from a layout, which is why the header is added in the Worker. `next dev` does not use worker.ts, so it sends no header.
 */
type Timing = { start: number; gate?: number };
const KEY = Symbol.for("fxp.server-timing");
const store = (): AsyncLocalStorage<Timing> => {
  const global = globalThis as unknown as Record<symbol, AsyncLocalStorage<Timing> | undefined>;
  return (global[KEY] ??= new AsyncLocalStorage<Timing>());
};

/** Records the gate time for this request. Outside `withServerTiming` (next dev, tests) it does nothing. */
export function markGate(now = performance.now()) {
  const timing = store().getStore();
  if (timing && timing.gate === undefined) timing.gate = now - timing.start;
}

/** The header value: `gate;dur=12.3, total;dur=45.6` (milliseconds, one decimal). */
export function serverTimingHeader(timing: { gate?: number; total: number }) {
  const dur = (value: number) => Math.max(0, Math.round(value * 10) / 10);
  return [timing.gate === undefined ? null : `gate;dur=${dur(timing.gate)}`, `total;dur=${dur(timing.total)}`].filter(Boolean).join(", ");
}

/** By content type: HTML and RSC responses get the header (a redirect with an HTML body too, such as the one to /login); a socket upgrade (101), JSON, assets and a body-less redirect are left as they are. */
const timed = (response: Response) => response.status !== 101 && /^(text\/html|text\/x-component)/.test(response.headers.get("content-type") ?? "");

/** Runs `handle` for one request and adds `Server-Timing` to its response. The body is passed through as a stream (nothing is buffered). */
export async function withServerTiming(handle: () => Promise<Response>, now: () => number = () => performance.now()): Promise<Response> {
  const timing: Timing = { start: now() };
  const response = await store().run(timing, handle);
  if (!timed(response)) return response;
  const value = serverTimingHeader({ gate: timing.gate, total: now() - timing.start });
  const headers = new Headers(response.headers);
  headers.append("server-timing", value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
