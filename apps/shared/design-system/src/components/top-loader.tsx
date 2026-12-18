"use client";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

/**
 * Issue #372: a thin bar across the top of the window while the next page loads (like YouTube's), in the portal gold. It shows only after 150 ms, so a fast page change shows
 * nothing; it creeps toward 90% with slowing steps, then fills to 100% and fades out over 200 ms. A 15-second limit ends it if the page never comes. With reduced motion it is
 * a still bar at 30% with no creep and no fade. It is hidden from screen readers: the page change is announced as before.
 */
export const TOP_LOADER_DELAY = 150;
export const TOP_LOADER_LIMIT = 15_000;
export const TOP_LOADER_FADE = 200;
const CREEP_EVERY = 250, CREEP_TO = 0.9, START_AT = 0.08, STILL_AT = 0.3;

export type TopLoaderState = { phase: "idle" | "waiting" | "running" | "done"; progress: number };
type Timers = { setTimeout: (run: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void; setInterval: (run: () => void, ms: number) => unknown; clearInterval: (id: unknown) => void };
export type TopLoaderController = { start: () => void; done: () => void; state: () => TopLoaderState; subscribe: (listener: () => void) => () => void };

const IDLE: TopLoaderState = { phase: "idle", progress: 0 };
const realTimers: Timers = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms), clearTimeout: id => globalThis.clearTimeout(id as never),
  setInterval: (run, ms) => globalThis.setInterval(run, ms), clearInterval: id => globalThis.clearInterval(id as never),
};

/** The bar's clock, with no DOM: `start()` and `done()` drive it; `reducedMotion` is read at each start. Timers can be swapped in tests. */
export function createTopLoader({ timers = realTimers, reducedMotion = () => false }: { timers?: Timers; reducedMotion?: () => boolean } = {}): TopLoaderController {
  let current = IDLE, show: unknown, limit: unknown, creep: unknown, finish: unknown;
  const listeners = new Set<() => void>();
  const set = (next: TopLoaderState) => { current = next; listeners.forEach(listener => listener()); };
  const clear = () => { timers.clearTimeout(show); timers.clearTimeout(limit); timers.clearInterval(creep); timers.clearTimeout(finish); show = limit = creep = finish = undefined; };
  const done = () => {
    if (current.phase === "idle" || current.phase === "done") return;
    const shown = current.phase === "running";
    clear();
    if (!shown || reducedMotion()) { set(IDLE); return; }
    set({ phase: "done", progress: 1 });
    finish = timers.setTimeout(() => { finish = undefined; set(IDLE); }, TOP_LOADER_FADE);
  };
  const start = () => {
    if (current.phase === "waiting" || current.phase === "running") return;
    clear();
    set({ phase: "waiting", progress: 0 });
    limit = timers.setTimeout(done, TOP_LOADER_LIMIT);
    show = timers.setTimeout(() => {
      show = undefined;
      if (reducedMotion()) { set({ phase: "running", progress: STILL_AT }); return; }
      set({ phase: "running", progress: START_AT });
      creep = timers.setInterval(() => set({ phase: "running", progress: current.progress + (CREEP_TO - current.progress) * 0.12 }), CREEP_EVERY);
    }, TOP_LOADER_DELAY);
  };
  return { start, done, state: () => current, subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
}

const reduced = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The one bar of the page. `startTopLoader()` and `doneTopLoader()` work from anywhere (an upload, an export, a full page load). */
export const topLoader = createTopLoader({ reducedMotion: reduced });
export const startTopLoader = () => topLoader.start();
export const doneTopLoader = () => topLoader.done();
/** The bar's `start()` and `done()`, for a long action that is not a page change. */
export const useTopLoader = () => ({ start: topLoader.start, done: topLoader.done });

type ClickLike = { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean };
type AnchorLike = { href: string; target?: string; hasAttribute: (name: string) => boolean };
/**
 * Whether a click on this link opens another page of this site in this tab: a plain left click, no new tab or window, no download, same origin, and not the same page (a `#`
 * link on this page or this very address).
 */
export function linkStartsLoader(event: ClickLike, anchor: AnchorLike, here: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if ((anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download") || !anchor.href) return false;
  let to: URL, from: URL;
  try { from = new URL(here); to = new URL(anchor.href, from); } catch { return false; }
  if (to.origin !== from.origin || !/^https?:$/.test(to.protocol)) return false;
  return to.pathname !== from.pathname || to.search !== from.search;
}

/** The frame on screen and its fill token: the brushed gold of the player frame, the auth screen's gold, or the portal gold of the root. */
const FRAMES = [["player", ".ds-player-shell", "--brush", "--brush-mid"], ["auth", ".auth-screen", "--accent", "--accent"]] as const;
function paint(bar: HTMLElement) {
  const found = FRAMES.map(([frame, selector, fill, glow]) => ({ frame, scope: document.querySelector(selector), fill, glow })).find(item => item.scope);
  bar.dataset.frame = found?.frame ?? "staff";
  const style = found?.scope ? getComputedStyle(found.scope) : null;
  for (const [name, token] of [["--top-loader-fill", found?.fill], ["--top-loader-glow", found?.glow]] as const) {
    const value = style && token ? style.getPropertyValue(token).trim() : "";
    if (value) bar.style.setProperty(name, value); else bar.style.removeProperty(name);
  }
}

/**
 * Mount once, in the root layout. It starts on a click on a link to another page of the site and on Back and Forward, and ends when `routeKey` (the path and query) changes.
 */
export function TopLoader({ routeKey }: { routeKey: string }) {
  const state = useSyncExternalStore(topLoader.subscribe, topLoader.state, () => IDLE);
  const here = useRef(""), bar = useRef<HTMLDivElement>(null);
  const shown = state.phase === "running" || state.phase === "done";
  useLayoutEffect(() => { if (shown && bar.current) paint(bar.current); }, [shown]);
  useEffect(() => { here.current = location.pathname + location.search; topLoader.done(); }, [routeKey]);
  useEffect(() => {
    const click = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (anchor instanceof HTMLAnchorElement && linkStartsLoader(event, anchor, location.href)) topLoader.start();
    };
    const back = () => { if (location.pathname + location.search !== here.current) topLoader.start(); };
    document.addEventListener("click", click, true);
    window.addEventListener("popstate", back);
    return () => { document.removeEventListener("click", click, true); window.removeEventListener("popstate", back); };
  }, []);
  if (!shown) return null;
  return (
    <div ref={bar} className="ds-top-loader" data-phase={state.phase} aria-hidden="true">
      <div className="ds-top-loader__bar" style={{ width: `${(state.progress * 100).toFixed(2)}%` }} />
    </div>
  );
}
