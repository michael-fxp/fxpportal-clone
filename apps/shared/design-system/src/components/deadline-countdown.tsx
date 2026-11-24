"use client";
import { useEffect, useState } from "react";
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
 * A live countdown to a deadline (issue #173: the offer's 23:59 in the player's country). Ticks once a second from the wall clock, so a throttled tab does not drift. The server
 * render shows the time left at `initialNowMs`; the screen-reader text is the label and the time left, read politely once a minute rather than every second.
 */
export function DeadlineCountdown({ deadlineMs, label = "Time left", initialNowMs, expiredLabel = "Ended", className }: {
  deadlineMs: number; label?: string; initialNowMs?: number; expiredLabel?: string; className?: string;
}) {
  const [now, setNow] = useState(() => initialNowMs ?? deadlineMs);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs]);
  const left = timeLeft(deadlineMs, now);
  return (
    <div className={cn("ds-deadline-countdown", left.done && "is-done", className)}>
      <Icon name="clock" />
      <span className="ds-deadline-countdown-label">{label}</span>
      <span className="ds-deadline-countdown-value" aria-hidden="true">{left.done ? expiredLabel : timeLeftText(deadlineMs, now)}</span>
      <span className="sr-only" aria-live="polite">{left.done ? expiredLabel : `${left.days} days, ${left.hours} hours and ${left.minutes} minutes`}</span>
    </div>
  );
}
