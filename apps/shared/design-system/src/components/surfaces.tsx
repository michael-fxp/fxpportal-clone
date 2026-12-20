"use client";
import type { ReactNode } from "react";
import { useId } from "react";
import { cx } from "./internal";

/** Rounded surface used for forms and panels. */
export function Card({ children, className, highlight, id }: { children: ReactNode; className?: string; /** Issue #656: the anchor a link or button scrolls to. */ id?: string;
  /** Issue #300: the highlighted card in the player frame (a gold hairline and a gold wash from the top, no left bar); no change outside it. */ highlight?: boolean }) {
  return <section id={id} className={cx("form-card", highlight && "ds-glass--highlight", className)}>{children}</section>;
}

/** A horizontal line between two different blocks in one `Card` (plan 0088), in place of a box around each block. Dotted by default; `dashed` matches the receipt slip's total line. */
export function Divider({ className, variant = "solid" }: { className?: string; variant?: "solid" | "dotted" | "dashed" }) {
  return <hr className={cx("ds-divider", `ds-divider--${variant}`, className)} />;
}

/** Heading row for a `Card`: the title at the start and its action buttons (`Button`, optionally with an `Icon`) aligned to the end. Wraps on narrow screens. */
/** Notices (`Alert`s or a hint) shown inside a `Card` under its header: stacked with a gap, and a margin before the content that follows. Render it only when there is something to show. */
export function CardNotices({ children }: { children: ReactNode }) {
  return <div className="ds-card-notices">{children}</div>;
}

/** Issue #543: `count` is a small pill after the title (a number, or a placeholder such as "…" while it loads); `badge` sits after it, such as a `StatusBadge`. */
export function CardHeader({ title, count, badge, children }: { title: string; count?: ReactNode; badge?: ReactNode; children?: ReactNode }) {
  const heading = <h2 className="section-title">{title}</h2>;
  return (
    <div className="ds-card-header">
      {count === undefined && !badge ? heading : <div className="ds-card-header__title">{heading}{count !== undefined && <span className="ds-card-header__count">{count}</span>}{badge}</div>}
      {children && <div className="ds-card-header__actions">{children}</div>}
    </div>
  );
}

/** Issue #543: a titled group of cards on a single-column page (Needs action, Payment plan, Player). Render it only when it holds a card. */
export function CardZone({ title, children, className, id, titleHidden = false }: { title: string; children: ReactNode; className?: string; /** Issue #656: the anchor a section link scrolls to. */ id?: string;
  /** Issue #656: the title is for screen readers only, when a tab strip or section navigation above already names the zone. */ titleHidden?: boolean }) {
  const titleId = useId();
  return <section id={id} className={cx("ds-card-zone", className)} aria-labelledby={titleId}><h2 id={titleId} className={cx("ds-card-zone__title", titleHidden && "sr-only")}>{title}</h2>{children}</section>;
}

/** Issue #656: cards side by side when each has room for 440px, one under the other when not (a phone). A card that stands alone takes the whole row. */
export function CardColumns({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("ds-card-columns", className)}>{children}</div>;
}
