"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "./button";
import { Icon } from "./icons";

/** The timer functions the countdown uses; tests pass mocked ones. */
export type CountdownClock = { now: () => number; setTimeout: (run: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void };
const systemClock: CountdownClock = { now: () => Date.now(), setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: id => clearTimeout(id as ReturnType<typeof setTimeout>) };

export type Countdown = {
  /** Whole seconds left, rounded up. */
  remaining: () => number;
  /** Stops or resumes the count. A pause freezes the time left; resuming continues from it. Resuming when it was already due calls `onElapsed` once. */
  setPaused: (paused: boolean) => void;
  /** Back to the full time; counts on unless paused. */
  reset: () => void;
  /** Clears the pending timeout. */
  dispose: () => void;
};

/**
 * A countdown with no React in it (plan 0100). One chained timeout per tick, never an interval. The time left comes from a wall-clock deadline,
 * so a throttled tab does not drift. A pause freezes the time left and nothing fires; resuming sets the deadline to now + the frozen time left,
 * so a pause never makes it due. If it was already due when the pause began, resuming calls `onElapsed` once. At 0 it calls `onElapsed` once and stays at 0 until `reset`. Starts paused, at the full time.
 */
export function createCountdown({ seconds, onElapsed, onTick, clock = systemClock }: { seconds: number; onElapsed: () => void; onTick?: (remaining: number) => void; clock?: CountdownClock }): Countdown {
  const full = seconds * 1000;
  let deadline = clock.now() + full, paused = true, fired = false, frozen = seconds, frozenMs = full, timer: unknown;
  const stop = () => { if (timer !== undefined) clock.clearTimeout(timer); timer = undefined; };
  const live = () => Math.max(0, Math.ceil((deadline - clock.now()) / 1000));
  const remaining = () => (fired ? 0 : paused ? frozen : live());
  const tick = () => {
    timer = undefined;
    if (paused || fired) return;
    const ms = deadline - clock.now();
    if (ms <= 0) { fired = true; onTick?.(0); onElapsed(); return; }
    onTick?.(Math.ceil(ms / 1000));
    // Wake when the shown second changes.
    timer = clock.setTimeout(tick, ms - (Math.ceil(ms / 1000) - 1) * 1000);
  };
  return {
    remaining,
    setPaused(next) {
      if (next === paused) return;
      paused = next;
      if (next) { frozenMs = fired ? 0 : Math.max(0, deadline - clock.now()); frozen = Math.ceil(frozenMs / 1000); stop(); }
      else { deadline = clock.now() + frozenMs; stop(); tick(); }
    },
    reset() { stop(); deadline = clock.now() + full; fired = false; frozen = seconds; frozenMs = full; onTick?.(seconds); if (!paused) tick(); },
    dispose: () => { paused = true; stop(); },
  };
}

/** `m:ss`, for example `5:00` and `0:07`. */
export const formatCountdown = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** True while the browser tab is hidden; listens to `visibilitychange`. */
function useHidden() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const update = () => setHidden(document.visibilityState === "hidden");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return hidden;
}

/** A countdown in React. Pauses while `paused` or the tab is hidden; at 0 calls `onElapsed` once, or once right after the pause ends. */
export function useCountdown({ seconds, paused = false, onElapsed }: { seconds: number; paused?: boolean; onElapsed: () => void }) {
  const [remaining, setRemaining] = useState(seconds);
  const elapsed = useRef(onElapsed);
  elapsed.current = onElapsed;
  const countdown = useRef<Countdown | null>(null);
  const hidden = useHidden();
  useEffect(() => {
    const created = createCountdown({ seconds, onElapsed: () => elapsed.current(), onTick: setRemaining });
    countdown.current = created;
    setRemaining(seconds);
    return () => { created.dispose(); countdown.current = null; };
  }, [seconds]);
  useEffect(() => { countdown.current?.setPaused(paused || hidden); }, [paused, hidden, seconds]);
  const reset = useCallback(() => countdown.current?.reset(), []);
  return { remaining, reset };
}

/** Runs `task` with at most one run at a time: a call while one runs is ignored. Calls `onSettled` when it settles, failed or not. */
export function singleFlight(task: () => Promise<unknown>, onStart: () => void, onSettled: () => void) {
  let running = false;
  return async () => {
    if (running) return;
    running = true; onStart();
    try { await task(); } catch { /* the caller reports its own failures */ } finally { running = false; onSettled(); }
  };
}

/**
 * A refresh button that counts down (plan 0100): `Refresh` with an arrow and `m:ss`. At 0:00, or on a click, it runs `onRefresh`, disabled while that runs,
 * and starts again from the full time when it settles. The accessible name stays "Refresh board"; the digits are hidden from it and nothing announces each second.
 */
export function RefreshCountdown({ seconds = 300, onRefresh, paused = false, label = "Refresh", accessibleName = "Refresh board", title }: {
  seconds?: number; onRefresh: () => Promise<unknown>; paused?: boolean; label?: string; accessibleName?: string; title?: string;
}) {
  const [loading, setLoading] = useState(false);
  const work = useRef(onRefresh);
  work.current = onRefresh;
  const resetRef = useRef<() => void>(() => undefined);
  const refresh = useRef(singleFlight(() => work.current(), () => setLoading(true), () => { setLoading(false); resetRef.current(); })).current;
  const { remaining, reset } = useCountdown({ seconds, paused: paused || loading, onElapsed: () => void refresh() });
  resetRef.current = reset;
  const minutes = Math.round(seconds / 60);
  return (
    <Button type="button" size="small" variant="secondary" className="ds-refresh-countdown" disabled={loading} aria-busy={loading || undefined}
      aria-label={accessibleName} title={title ?? `Refreshes automatically every ${minutes} minute${minutes === 1 ? "" : "s"}`} onClick={() => void refresh()}>
      <Icon name="refresh" size={14} />{label}<span className="ds-refresh-countdown__time" aria-hidden="true">{formatCountdown(remaining)}</span>
    </Button>
  );
}
