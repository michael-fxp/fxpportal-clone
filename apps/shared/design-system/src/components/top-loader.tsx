"use client";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

/**
 * Issue #372: a thin bar across the top of the window while the next page loads (like YouTube's), in the portal gold. It shows only after 150 ms, so a fast page change shows
 * nothing; it creeps toward 90% with slowing steps, then fills to 100% and fades out over 200 ms. A 15-second limit ends it if the page never comes. With reduced motion it is
 * a still bar at 30% with no creep and no fade. It is hidden from screen readers: the page change is announced as before.
 * Issue #898: the bar also runs while a button's action runs. Each action opens a hold (`hold()`), and the bar ends when the page change is over and every hold is released, so
 * the first of two actions to finish, or a page change, does not end it early. A hold has its own 2-minute limit; the 15 seconds are for page changes only.
 */
export const TOP_LOADER_DELAY = 150;
export const TOP_LOADER_LIMIT = 15_000;
export const TOP_LOADER_HOLD_LIMIT = 120_000;
export const TOP_LOADER_FADE = 200;
/** What the hidden status line says while an action's bar shows. */
export const TOP_LOADER_WORKING = "Working…";
const CREEP_EVERY = 250, CREEP_TO = 0.9, START_AT = 0.08, STILL_AT = 0.3;

export type TopLoaderState = { phase: "idle" | "waiting" | "running" | "done"; progress: number };
type Timers = { setTimeout: (run: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void; setInterval: (run: () => void, ms: number) => unknown; clearInterval: (id: unknown) => void };
export type TopLoaderController = {
  /** A page change starts. */ start: () => void;
  /** The page change is over (the next page shows, or it never came). */ done: () => void;
  /** An action starts: the bar runs until the returned function is called (or 2 minutes pass). Calling it twice does nothing. */ hold: () => () => void;
  /** Whether the bar shows for an action, not only for a page change. */ working: () => boolean;
  /** The next page shows, or this page is back from the browser's history: ends the page change and tells the `onArrive` listeners. */ arrive: () => void;
  onArrive: (listener: () => void) => () => void;
  state: () => TopLoaderState; subscribe: (listener: () => void) => () => void;
};

const IDLE: TopLoaderState = { phase: "idle", progress: 0 };
const realTimers: Timers = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms), clearTimeout: id => globalThis.clearTimeout(id as never),
  setInterval: (run, ms) => globalThis.setInterval(run, ms), clearInterval: id => globalThis.clearInterval(id as never),
};

/** The bar's clock, with no DOM: a page change (`start()`, `done()`) and the open holds drive it; `reducedMotion` is read each time it begins. Timers can be swapped in tests. */
export function createTopLoader({ timers = realTimers, reducedMotion = () => false }: { timers?: Timers; reducedMotion?: () => boolean } = {}): TopLoaderController {
  let current = IDLE, page = false, show: unknown, limit: unknown, creep: unknown, finish: unknown;
  const holds = new Set<symbol>(), listeners = new Set<() => void>(), arrivals = new Set<() => void>();
  const tell = () => listeners.forEach(listener => listener());
  const set = (next: TopLoaderState) => { current = next; tell(); };
  const begin = () => {
    if (current.phase === "waiting" || current.phase === "running") return;
    timers.clearTimeout(finish); finish = undefined;
    set({ phase: "waiting", progress: 0 });
    show = timers.setTimeout(() => {
      show = undefined;
      if (reducedMotion()) { set({ phase: "running", progress: STILL_AT }); return; }
      set({ phase: "running", progress: START_AT });
      creep = timers.setInterval(() => set({ phase: "running", progress: current.progress + (CREEP_TO - current.progress) * 0.12 }), CREEP_EVERY);
    }, TOP_LOADER_DELAY);
  };
  /** Ends the bar once nothing needs it: no page change and no open hold. */
  const end = () => {
    if (page || holds.size || current.phase === "idle" || current.phase === "done") return;
    const shown = current.phase === "running";
    timers.clearTimeout(show); timers.clearInterval(creep); show = creep = undefined;
    if (!shown || reducedMotion()) { set(IDLE); return; }
    set({ phase: "done", progress: 1 });
    finish = timers.setTimeout(() => { finish = undefined; set(IDLE); }, TOP_LOADER_FADE);
  };
  const done = () => { page = false; timers.clearTimeout(limit); limit = undefined; end(); };
  const start = () => {
    if (page) return;
    page = true;
    limit = timers.setTimeout(done, TOP_LOADER_LIMIT);
    begin();
  };
  const hold = () => {
    const key = Symbol("hold");
    const release = () => {
      if (!holds.delete(key)) return;
      timers.clearTimeout(expiry);
      // The status line reads `working()`, which can change while the bar's own state stays the same (a page change is still pending).
      if (page && holds.size === 0) tell();
      end();
    };
    holds.add(key);
    const expiry = timers.setTimeout(release, TOP_LOADER_HOLD_LIMIT);
    if (current.phase === "running") tell(); else begin();
    return release;
  };
  return {
    start, done, hold, working: () => holds.size > 0 && current.phase === "running", state: () => current,
    arrive: () => { done(); arrivals.forEach(listener => listener()); },
    onArrive: listener => { arrivals.add(listener); return () => { arrivals.delete(listener); }; },
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

const reduced = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The one bar of the page. `startTopLoader()` and `doneTopLoader()` work from anywhere (an upload, an export, a full page load). */
export const topLoader = createTopLoader({ reducedMotion: reduced });
export const startTopLoader = () => topLoader.start();
export const doneTopLoader = () => topLoader.done();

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
const FRAMES = [["player", ".ds-player-shell", "--brush", "--brush-mid"], ["auth", ".auth-shell", "--accent", "--accent"]] as const;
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
 * Issue #898: next to the bar is one hidden status line. It says "Working…" while the bar shows for an action, so a screen reader hears that the portal is working; the bar itself stays hidden from it.
 */
export function TopLoader({ routeKey }: { routeKey: string }) {
  const state = useSyncExternalStore(topLoader.subscribe, topLoader.state, () => IDLE);
  const here = useRef(""), bar = useRef<HTMLDivElement>(null);
  const working = useSyncExternalStore(topLoader.subscribe, topLoader.working, () => false);
  const shown = state.phase === "running" || state.phase === "done";
  useLayoutEffect(() => { if (shown && bar.current) paint(bar.current); }, [shown]);
  useEffect(() => { here.current = location.pathname + location.search; topLoader.arrive(); }, [routeKey]);
  useEffect(() => {
    const click = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (anchor instanceof HTMLAnchorElement && linkStartsLoader(event, anchor, location.href)) topLoader.start();
    };
    const back = () => { if (location.pathname + location.search !== here.current) topLoader.start(); };
    // The browser's Back can show this page again as it was left (a button still busy, the bar still on): it has arrived.
    const restored = (event: PageTransitionEvent) => { if (event.persisted) topLoader.arrive(); };
    document.addEventListener("click", click, true);
    window.addEventListener("popstate", back);
    window.addEventListener("pageshow", restored);
    return () => { document.removeEventListener("click", click, true); window.removeEventListener("popstate", back); window.removeEventListener("pageshow", restored); };
  }, []);
  return (
    <>
      <span className="ds-top-loader-status" role="status">{working ? TOP_LOADER_WORKING : ""}</span>
      {shown && (
        <div ref={bar} className="ds-top-loader" data-phase={state.phase} aria-hidden="true">
          <div className="ds-top-loader__bar" style={{ width: `${(state.progress * 100).toFixed(2)}%` }} />
        </div>
      )}
    </>
  );
}
