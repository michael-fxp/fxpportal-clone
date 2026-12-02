"use client";
import { Fragment, useEffect, useState } from "react";
import { Icon } from "./icons";
import { cn } from "./ui/utils";

/** Days, hours, minutes and seconds left until `deadlineMs` from `nowMs`, never below zero. */
export function timeLeft(deadlineMs: number, nowMs: number): { days: number; hours: number; minutes: number; seconds: number; done: boolean } {
  const total = Math.max(0, Math.floor((deadlineMs - nowMs) / 1000));
  return { days: Math.floor(total / 86_400), hours: Math.floor((total % 86_400) / 3600), minutes: Math.floor((total % 3600) / 60), seconds: total % 60, done: total === 0 };
}
/** "2d 04h 13m 22s" (no days part under a day). */
export function timeLeftText(deadlineMs: number, nowMs: number): string {
  const left = timeLeft(deadlineMs, nowMs), pad = (value: number) => String(value).padStart(2, "0");
  return `${left.days ? `${left.days}d ` : ""}${pad(left.hours)}h ${pad(left.minutes)}m ${pad(left.seconds)}s`;
}

/**
 * Issue #362: the readable countdown: "7d 15h 26m"; under a day "15h 26m"; under an hour "26m"; in the last minute "45s". Units, no colons and no leading zeros. Empty once the time is up
 * (the caller shows its expired label).
 */
export function countdownText(deadlineMs: number, nowMs: number): string {
  const left = timeLeft(deadlineMs, nowMs);
  if (left.done) return "";
  if (left.days) return `${left.days}d ${left.hours}h ${left.minutes}m`;
  if (left.hours) return `${left.hours}h ${left.minutes}m`;
  return left.minutes ? `${left.minutes}m` : `${left.seconds}s`;
}

/** The digits of a flip countdown, as two-digit groups with their units; days only while a day or more is left. */
export function flipGroups(deadlineMs: number, nowMs: number): { unit: "days" | "hours" | "min" | "sec"; digits: string }[] {
  const left = timeLeft(deadlineMs, nowMs), pad = (value: number) => String(value).padStart(2, "0");
  return [...(left.days ? [{ unit: "days" as const, digits: pad(left.days) }] : []), { unit: "hours", digits: pad(left.hours) }, { unit: "min", digits: pad(left.minutes) }, { unit: "sec", digits: pad(left.seconds) }];
}

/**
 * A live countdown to a deadline (issue #173: the offer's 23:59 in the player's country). Ticks once a second from the wall clock, so a throttled tab does not drift. The server
 * render shows the time left at `initialNowMs`; the screen-reader text is the label and the time left, read politely once a minute rather than every second.
 * Issue #300: `variant="flip"` shows glass digit tiles (player frame): `size="large"` with a unit under each pair, `size="inline"` in one row; the digits are gold highlight,
 * or red with a dot with `tone="urgent"`. A changed digit flips in (not under reduced motion). The visible digits are hidden from assistive technology; the polite text stays.
 * Issue #362: `variant="units"` reads like "7d 15h 26m" (`countdownText`), in gold, or red with a dot with `tone="urgent"`: no colon-split tiles.
 */
export function DeadlineCountdown({ deadlineMs, label = "Time left", initialNowMs, expiredLabel = "Ended", className, variant = "pill", size = "large", tone = "gold" }: {
  deadlineMs: number; label?: string; initialNowMs?: number; expiredLabel?: string; className?: string;
  /** `pill` (default): the clock, the label and "2d 04h 13m 22s". `flip`: digit tiles. `units` (issue #362): the label and "7d 15h 26m". */
  variant?: "pill" | "flip" | "units";
  /** Flip only: `large` tiles with units, or `inline` small tiles in a row. */
  size?: "large" | "inline";
  /** Flip and units: `gold` (default) or `urgent` red with a dot, for a deadline that is about to pass. */
  tone?: "gold" | "urgent";
}) {
  const [now, setNow] = useState(() => initialNowMs ?? deadlineMs);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs]);
  const left = timeLeft(deadlineMs, now);
  const spoken = <span className="sr-only" aria-live="polite">{left.done ? expiredLabel : `${left.days} days, ${left.hours} hours and ${left.minutes} minutes`}</span>;
  if (variant === "units") {
    return (
      <div className={cn("ds-deadline-countdown ds-deadline-countdown--units", tone === "urgent" && "ds-deadline-countdown--urgent", left.done && "is-done", className)}>
        <span className="ds-deadline-countdown-label">{tone === "urgent" && <span className="ds-status-dot ds-status-dot--urgent" aria-hidden="true" />}{label}</span>
        <span className="ds-deadline-countdown-value" aria-hidden="true">{left.done ? expiredLabel : countdownText(deadlineMs, now)}</span>
        {spoken}
      </div>
    );
  }
  if (variant === "flip") {
    const groups = flipGroups(deadlineMs, now);
    return (
      <div className={cn("ds-deadline-countdown ds-deadline-countdown--flip", `ds-deadline-countdown--${size}`, tone === "urgent" && "ds-deadline-countdown--urgent", left.done && "is-done", className)}>
        <span className="ds-deadline-countdown-label">{tone === "urgent" && <span className="ds-status-dot ds-status-dot--urgent" aria-hidden="true" />}{label}</span>
        {left.done ? <span className="ds-flip__done" aria-hidden="true">{expiredLabel}</span> : (
          <span className="ds-flip" aria-hidden="true">
            {groups.map((group, index) => (
              <Fragment key={group.unit}>
                {size === "inline" && index > 0 && <span className="ds-flip__colon">:</span>}
                <span className="ds-flip__group">
                  <span className="ds-flip__pair">{[...group.digits].map((digit, place) => <span key={place} className="ds-flip__tile"><span key={digit} className="ds-flip__digit">{digit}</span></span>)}</span>
                  {size === "large" && <span className="ds-flip__unit">{group.unit}</span>}
                </span>
              </Fragment>
            ))}
          </span>
        )}
        {spoken}
      </div>
    );
  }
  return (
    <div className={cn("ds-deadline-countdown", left.done && "is-done", className)}>
      <Icon name="clock" />
      <span className="ds-deadline-countdown-label">{label}</span>
      <span className="ds-deadline-countdown-value" aria-hidden="true">{left.done ? expiredLabel : timeLeftText(deadlineMs, now)}</span>
      {spoken}
    </div>
  );
}
