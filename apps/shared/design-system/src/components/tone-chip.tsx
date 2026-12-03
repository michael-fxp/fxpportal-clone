"use client";
import type { ReactNode } from "react";
import { buttonClass } from "./button";
import { Icon } from "./icons";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { cx } from "./utils";

/**
 * Issue #356: one tone set for the small coloured chips of a record table (the Players table mockup). Each tone has a fill, a text colour and an edge, held as tokens
 * (`--chip-<tone>-bg|fg|line`) in light, dark and the player theme, so every chip reads at WCAG AA (tests/player-contrast.test.tsx checks the ratios).
 * `info` is blue (EU, Onboarding), `warning` amber (Non-EU, Paused, In progress, a data gap), `danger` red (Overdue, Broken, a critical issue), `success` green (Active,
 * Paid in full), `gold` the pro levels, `neutral` anything else.
 */
export type ChipTone = "neutral" | "info" | "warning" | "danger" | "success" | "gold";

/** A small square chip in one tone. `mono` sets numbers and codes in the mono face with tabular figures ("40 EU", "1 critical"). Colour is never the only signal: the text says it. */
export function ToneChip({ tone = "neutral", mono = false, title, className, children }: { tone?: ChipTone; mono?: boolean; title?: string; className?: string; children: ReactNode }) {
  return <span className={cx("ds-tone-chip", `ds-tone-chip--${tone}`, mono && "ds-tone-chip--mono", className)} title={title}>{children}</span>;
}

/**
 * Issue #334 (R2 §2.1): the small tag beside a field label that says where its value came from ("from application": filled from the lead's GHL answers). The field stays
 * editable; the caller drops the tag once the value changes. Text, never colour alone.
 */
export function SourceTag({ children = "from application" }: { children?: ReactNode }) {
  return <span className="ds-tone-chip ds-tone-chip--info ds-source-tag">{children}</span>;
}

export type IssueItem = { code: string; label: string; href: string; critical?: boolean };

/**
 * Issue #356: the Issues cell of a record. No items: a muted dash. Only data gaps: an amber mono chip with the count. One critical item or more: a red mono chip
 * "N critical" (N counts the critical items); the popover still lists every item, critical first. The chip is a button: a click, Enter or Space opens the popover, which
 * lists each item with a link to where it is fixed. Escape or a click outside closes it and focus goes back to the chip (Radix Popover).
 */
export function IssuesChip({ items, name, renderLink }: {
  items: readonly IssueItem[];
  /** Whose issues they are, for the button's accessible name ("Issues for Ada Lovelace"). */
  name: string;
  /** Renders a fix link (for example a Next.js Link). Defaults to a plain anchor. */
  renderLink?: (item: IssueItem, children: ReactNode) => ReactNode;
}) {
  if (!items.length) return <span className="muted">{"\u2014"}</span>;
  const critical = items.filter(item => item.critical), gaps = items.filter(item => !item.critical);
  const text = critical.length ? `${critical.length} critical` : String(items.length);
  const spoken = critical.length ? `${critical.length} critical ${critical.length === 1 ? "issue" : "issues"}${gaps.length ? `, ${gaps.length} more` : ""}` : `${items.length} ${items.length === 1 ? "issue" : "issues"}`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={cx("ds-issues-chip", "ds-tone-chip", "ds-tone-chip--mono", critical.length ? "ds-tone-chip--danger" : "ds-tone-chip--warning")} aria-label={`Issues for ${name}: ${spoken}`}>
          {text}
        </button>
      </PopoverTrigger>
      <PopoverContent className="ds-issues-popover" side="bottom" align="start" sideOffset={6} collisionPadding={12} aria-label={`Issues for ${name}`}>
        <IssuesList items={items} renderLink={renderLink} />
      </PopoverContent>
    </Popover>
  );
}

/** The popover's list (also usable on its own): every item, critical first, each with its tag and a link to the fix. */
export function IssuesList({ items, renderLink }: { items: readonly IssueItem[]; renderLink?: (item: IssueItem, children: ReactNode) => ReactNode }) {
  const link = renderLink ?? ((item: IssueItem, children: ReactNode) => <a href={item.href}>{children}</a>);
  const ordered = [...items.filter(item => item.critical), ...items.filter(item => !item.critical)];
  return (
    <ul className="ds-issues-popover__list">
      {ordered.map(item => (
        <li key={item.code} className="ds-issues-popover__item" data-critical={item.critical ? "true" : undefined}>
          <ToneChip tone={item.critical ? "danger" : "warning"} mono>{item.critical ? "Critical" : "Gap"}</ToneChip>
          {link(item, <>{item.label}<Icon name="arrow-right" size={14} /></>)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Issue #356: the "Needs Attention" header button with a mono count chip. `count` null (the count could not be worked out) shows no number; 0 shows "0" and is not red.
 * `pressed` marks the filter it sets as on (`aria-pressed`).
 */
export function AttentionButton({ count, pressed = false, onClick, children = "Needs Attention", className }: { count: number | null; pressed?: boolean; onClick: () => void; children?: ReactNode; className?: string }) {
  return (
    <button type="button" className={buttonClass({ variant: "secondary", size: "small", className: cx("ds-attention-button", className) })} aria-pressed={pressed} onClick={onClick}
      aria-label={count === null ? undefined : `${typeof children === "string" ? children : "Needs Attention"}, ${count} ${count === 1 ? "player" : "players"}`}>
      {children}
      {count !== null && <ToneChip tone={count > 0 ? "danger" : "neutral"} mono className="ds-attention-button__count">{count}</ToneChip>}
    </button>
  );
}
