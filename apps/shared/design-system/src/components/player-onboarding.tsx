"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { DeadlineCountdown } from "./deadline-countdown";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Logo } from "./logo";
import { StatusDot } from "./status-badge";
import { cx } from "./utils";

/**
 * Screens 01 to 06 (FXP Portal proposal screens): the onboarding pieces of the lean player frame (`PlayerShell lean`). Each screen leads with its own header, so these
 * replace the top bar, the journey tracker and the hero there. Markup only; the look is in player-onboarding.css (the base) and the `lean` block of player-theme.css.
 */

/** The FXP logo as a round mark, `size` px wide (52 centred on 01 Accepted, 46 in a top row). */
export function LogoMark({ size = 46, className }: { size?: number; className?: string }) {
  return <span className={cx("ds-logo-mark", className)} style={{ ["--mark" as string]: `${size}px` }}><Logo width={size} /></span>;
}

/**
 * 01 Accepted: the deadline strip at the very top: a pulsing red dot, the line ("Spot held until Fri 27 Nov") and the live red flip countdown in one row (HH:MM:SS, with a
 * days pair while a day or more is left). The countdown's own label is for assistive technology only; the line is the visible label.
 */
export function CountdownStrip({ line, deadlineMs, initialNowMs, label = "Time left", expiredLabel = "Ended", className }: {
  line: ReactNode; deadlineMs: number; initialNowMs?: number; label?: string; expiredLabel?: string; className?: string;
}) {
  return (
    <div className={cx("ds-countdown-strip", className)} role="group" aria-label={label}>
      <span className="ds-countdown-strip__line"><StatusDot tone="urgent" />{line}</span>
      <DeadlineCountdown className="ds-countdown-strip__clock" variant="flip" size="inline" tone="urgent" deadlineMs={deadlineMs} initialNowMs={initialNowMs} label={label} expiredLabel={expiredLabel} />
    </div>
  );
}

/**
 * 03 Released: a fixed time shown as red flip tiles ("24:00:00"), without a clock: nothing counts down until a reopen is approved. `label` is the spoken text ("24 hours").
 */
export function FlipTime({ value, label, className }: { value: string; label: string; className?: string }) {
  const groups = value.split(":");
  return (
    <span className={cx("ds-deadline-countdown ds-deadline-countdown--flip ds-deadline-countdown--inline ds-deadline-countdown--urgent ds-flip-time", className)} role="img" aria-label={label}>
      <span className="ds-flip" aria-hidden="true">
        {groups.map((digits, index) => (
          <span key={index} className="ds-flip-time__part">
            {index > 0 && <span className="ds-flip__colon">:</span>}
            <span className="ds-flip__group"><span className="ds-flip__pair">{[...digits].map((digit, place) => <span key={place} className="ds-flip__tile"><span className="ds-flip__digit">{digit}</span></span>)}</span></span>
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * 05 and 06: the thin gold step bar at the top of a step screen: one segment per step, the steps before `current` filled, the current one half filled. `current` is 1-based.
 */
export function StepSegments({ total, current, label }: { total: number; current: number; label: string }) {
  const count = Math.max(1, total), at = Math.min(Math.max(1, current), count);
  return (
    <div className="ds-step-segments" role="progressbar" aria-label={label} aria-valuemin={1} aria-valuemax={count} aria-valuenow={at} aria-valuetext={`Step ${at} of ${count}`}>
      {Array.from({ length: count }, (_, index) => <span key={index} className="ds-step-segments__segment" data-state={index + 1 < at ? "done" : index + 1 === at ? "current" : "upcoming"} />)}
    </div>
  );
}

/** 05 and 06: a step screen's eyebrow: the step bar over "Step 3 of 4 · Your CV". The numbers come from the caller's real step list, never fixed here. */
export function StepEyebrow({ current, total, step }: { current: number; total: number; step: string }) {
  return <span className="ds-step-eyebrow"><StepSegments total={total} current={current} label="Your steps" /><span className="ds-step-eyebrow__text">Step {current} of {total} · {step}</span></span>;
}

/**
 * 01 Accepted: the gold-rimmed glass video card: the video (or a play mark while there is none) over a hairline caption row with the title and an optional length.
 */
export function FeatureVideo({ title, meta, children, className }: { title: string; meta?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <figure className={cx("ds-feature-video", className)}>
      <div className="ds-feature-video__media">{children ?? <span className="ds-feature-video__play" aria-hidden="true"><Icon name="play" size={18} weight="fill" /></span>}</div>
      <figcaption className="ds-feature-video__caption"><span>{title}</span>{meta && <span className="ds-feature-video__meta">{meta}</span>}</figcaption>
    </figure>
  );
}

/** 01 Accepted: one locked preview tile of "Waiting for you inside" (2 by 2): a lock, the title and one line. A button when `onOpen` is given. */
export function LockedGridTile({ title, line, icon = "lock-simple", onOpen, locked = true, className }: { title: string; line: string; icon?: IconName; onOpen?: () => void; locked?: boolean; className?: string }) {
  const body = <>
    <Icon name={locked ? "lock-simple" : icon} size={18} className="ds-lock-tile__icon" />
    <span className="ds-lock-tile__title">{title}</span>
    <span className="ds-lock-tile__line">{line}</span>
  </>;
  return onOpen
    ? <button type="button" className={cx("ds-lock-tile", className)} onClick={onOpen} aria-label={`${title}${locked ? ", locked" : ""}. ${line}`}>{body}</button>
    : <div className={cx("ds-lock-tile", className)}>{body}</div>;
}
/** The 2 by 2 grid of `LockedGridTile`s, under its eyebrow. Empty slots (false or null) are left out. */
export function LockedGrid({ label, children }: { label: string; children: ReactNode[] }) {
  const tiles = children.filter(Boolean);
  return (
    <section className="ds-lock-grid" aria-label={label}>
      <h2 className="ds-lock-grid__title">{label}</h2>
      <ul className="ds-lock-grid__tiles" role="list">{tiles.map((tile, index) => <li key={index}>{tile}</li>)}</ul>
    </section>
  );
}

/** 01 Accepted: the warm gold-wash banner (the market line), with a globe. */
export function GoldBanner({ icon = "globe", children, className }: { icon?: IconName; children: ReactNode; className?: string }) {
  return <p className={cx("ds-gold-banner", className)}><Icon name={icon} size={16} />{children}</p>;
}

/** 04 Readiness: the top row: the logo on the left and a red deadline pill ("Onboard by Fri 27 Nov") on the right. */
export function DeadlineRow({ deadline, tone = "urgent", className }: { deadline?: ReactNode; tone?: "urgent" | "quiet"; className?: string }) {
  return (
    <div className={cx("ds-deadline-row", className)}>
      <LogoMark size={46} />
      {deadline && <span className={cx("ds-deadline-pill", tone === "urgent" && "ds-deadline-pill--urgent")}><Icon name="clock" size={14} />{deadline}</span>}
    </div>
  );
}

/**
 * 03 Released: the screen's lead: the logo on the left, the glass lock tile, the pulsing red eyebrow, the display title and the body copy. The caller adds the panel and
 * the actions under it.
 */
export function ReleasedLead({ eyebrow, title, children, className }: { eyebrow: string; title: string; children?: ReactNode; className?: string }) {
  return (
    <header className={cx("ds-released", className)}>
      <LogoMark size={46} />
      <span className="ds-released__lock" aria-hidden="true"><Icon name="lock-simple" size={26} /></span>
      <p className="ds-released__eyebrow"><StatusDot tone="urgent" />{eyebrow}</p>
      <h1 className="ds-released__title ds-display">{title}</h1>
      {children && <div className="ds-released__body">{children}</div>}
    </header>
  );
}

/** 03 Released: the hairline-gold "If reopened" panel: the label over the value on the left, any figure (a `FlipTime`) on the right; an optional note under it. */
export function TermsPanel({ label, value, aside, note, className }: { label: string; value: ReactNode; aside?: ReactNode; note?: ReactNode; className?: string }) {
  return (
    <div className={cx("ds-terms-panel", className)}>
      <div className="ds-terms-panel__card">
        <p className="ds-terms-panel__text"><span className="ds-terms-panel__label">{label}</span><strong className="ds-terms-panel__value">{value}</strong></p>
        {aside}
      </div>
      {note && <p className="ds-terms-panel__note">{note}</p>}
    </div>
  );
}

/** 02 Payment, "Copy all details": the rows as "Label: value" lines; rows without a value are left out. */
export function copyAllText(rows: readonly { label: string; value: string }[]): string {
  return rows.filter(row => row.value).map(row => `${row.label}: ${row.value}`).join("\n");
}

/** 02 Payment: "Copy all details" as a gold text button; says "Copied" for 2 seconds, or that it could not copy. */
export function CopyAllButton({ text, label = "Copy all details", className }: { text: string; label?: string; className?: string }) {
  const [state, setState] = useState<"" | "done" | "failed">("");
  useEffect(() => { if (!state) return; const timer = setTimeout(() => setState(""), 2000); return () => clearTimeout(timer); }, [state]);
  return (
    <button type="button" className={cx("ds-copy-all", className)} data-copied={state || undefined}
      onClick={() => { void navigator.clipboard.writeText(text).then(() => setState("done"), () => setState("failed")); }}>
      <Icon name={state === "done" ? "check" : "copy"} size={16} />{state === "done" ? "Copied" : state === "failed" ? "Could not copy" : label}
    </button>
  );
}
