import type { ReactNode } from "react";
import { Icon } from "./icons";
import { PrimaryAction } from "./player-shell";
import { ProgressRing } from "./progress-ring";
import { StatusBadge, StatusDot } from "./status-badge";
import type { StatusTone } from "./status-badge";
import { cx } from "./utils";

/** A row's state: `done` (a gold tick, counted), `current` (the next row, gold open circle), `team` (sent, waiting on the team), `todo` (open circle), `locked` (dimmed). */
export type ReadinessRowState = "done" | "current" | "team" | "todo" | "locked";
export type ReadinessRowItem = { key: string; label: string; points: number; state: ReadinessRowState;
  /** A short state line under the label, for example "With the team". */ note?: string };

const STATE_TEXT: Record<ReadinessRowState, string> = { done: "Done", current: "Next", team: "With the team", todo: "To do", locked: "Locked" };

/**
 * A readiness score with its checklist (issue #227, pack screen 04), mobile first in the player shell: an optional meta line at the top right ("Onboard by Fri 27 Nov"), the score
 * ring with its caption, one line under it, the rows with their points and state (a tick when done, an open circle otherwise), any extra content (a video card) and a primary action
 * pinned at the bottom on a phone. The ring's label reads "Window ready, 60 of 100".
 * Issue #368: `items` is optional. The player's Home passes none (the journey tracker is the one step list there); the parent page keeps its rows.
 */
export function ReadinessPanel({ score, total = 100, caption, label, meta, metaTone, line, items, action, children, className, ringSize = 208 }: {
  score: number; total?: number; caption: string; label?: string; meta?: ReactNode;
  /** Screen 04: the ring's size in px (220 on the player's Home). */ ringSize?: number;
  /** Issue #300: `urgent` (a deadline such as "Onboard by") shows the meta line as a red chip with a dot. */ metaTone?: "urgent"; line?: ReactNode; items?: readonly ReadinessRowItem[];
  action?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <section className={cx("ds-readiness", "ds-readiness--score", className)} aria-label={caption}>
      {meta && <p className={cx("ds-readiness__meta", metaTone && `ds-readiness__meta--${metaTone}`)}>{metaTone && <StatusDot tone={metaTone} />}{meta}</p>}
      <ProgressRing className="ds-readiness__ring" done={score} total={total} size={ringSize} caption={caption} label={label ?? `${caption}, ${score} of ${total}`} />
      {line && <p className="ds-readiness__line">{line}</p>}
      {items && items.length > 0 && <ul className="ds-readiness__rows">
        {items.map(item => (
          <li key={item.key} className="ds-readiness__row" data-state={item.state}>
            <span className="ds-readiness__mark" aria-hidden="true">{item.state === "done" && <Icon name="check" size={14} weight="bold" />}</span>
            <span className="ds-readiness__label">{item.label}<span className="sr-only">, {STATE_TEXT[item.state]}</span>{item.note && <span className="ds-readiness__note" aria-hidden="true">{item.note}</span>}</span>
            <span className="ds-readiness__points">+{item.points}<span className="sr-only"> points</span></span>
          </li>
        ))}
      </ul>}
      {children}
      {action && <PrimaryAction className="ds-readiness__action">{action}</PrimaryAction>}
    </section>
  );
}

/** The staff summary's state chip: the words and the tone for each row state. */
const SUMMARY_TONE: Record<ReadinessRowState, StatusTone> = { done: "success", current: "warning", team: "info", todo: "neutral", locked: "neutral" };

/**
 * Issue #250: a readiness score for the staff pages, compact and in the staff palette (light and dark): a small score ring on the left, the rows on the right, each with its
 * points and its state as a chip ("Done", "With the team", "To do"), then optional facts under them ("Onboard by", "Live since"). Same rows as `ReadinessPanel`, so the
 * staff see the score the player sees. Below 560px the ring sits above the rows. The ring's label reads "Window ready, 60 of 100".
 */
export function ReadinessSummary({ score, total = 100, caption, label, items, facts, stateText, className }: {
  score: number; total?: number; caption: string; label?: string; items: readonly ReadinessRowItem[];
  /** Label and value pairs under the rows; a pair with an empty value is left out. */ facts?: readonly { label: string; value: ReactNode }[];
  /** The words of each state's chip, when the page has its own. */ stateText?: Partial<Record<ReadinessRowState, string>>; className?: string;
}) {
  const shown = (facts ?? []).filter(fact => fact.value !== "" && fact.value !== null && fact.value !== undefined);
  return (
    <section className={cx("ds-readiness-summary", className)} aria-label={caption}>
      <ProgressRing className="ds-readiness-summary__ring" done={score} total={total} size={112} caption={caption} label={label ?? `${caption}, ${score} of ${total}`} />
      <div className="ds-readiness-summary__body">
        <ul className="ds-readiness-summary__rows">
          {items.map(item => (
            <li key={item.key} className="ds-readiness-summary__row" data-state={item.state}>
              <span className="ds-readiness-summary__mark" aria-hidden="true">{item.state === "done" && <Icon name="check" size={12} weight="bold" />}</span>
              <span className="ds-readiness-summary__label">{item.label}</span>
              <span className="ds-readiness-summary__points">+{item.points}<span className="sr-only"> points</span></span>
              <span className="ds-readiness-summary__state"><StatusBadge tone={SUMMARY_TONE[item.state]}>{stateText?.[item.state] ?? STATE_TEXT[item.state]}</StatusBadge></span>
            </li>
          ))}
        </ul>
        {shown.length > 0 && <dl className="ds-readiness-summary__facts">{shown.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>}
      </div>
    </section>
  );
}

/**
 * A video as a card (issue #227: "Your first week, from Jay"): a play tile, the title and a meta line. With `src` the card opens the embedded video below it (a native disclosure,
 * no script); without it the card is a placeholder that says the video is coming.
 */
export function VideoCard({ title, meta, src, placeholder = "Coming soon", className }: { title: string; meta?: string; src?: string | null; placeholder?: string; className?: string }) {
  const head = (
    <>
      <span className="ds-video-card__tile" aria-hidden="true"><Icon name="play" size={18} weight="fill" /></span>
      <span className="ds-video-card__text"><strong>{title}</strong><span>{src ? meta : placeholder}</span></span>
    </>
  );
  return src
    ? <details className={cx("ds-video-card", className)}><summary className="ds-video-card__head">{head}</summary>
        <iframe className="ds-video-card__frame" src={src} title={title} allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" /></details>
    : <div className={cx("ds-video-card", "ds-video-card--placeholder", className)}><div className="ds-video-card__head">{head}</div></div>;
}
