"use client";
import type { ReactNode } from "react";
import { useId } from "react";
import { Button, IconButton, buttonClass } from "./button";
import { cx } from "./internal";
import { Dialog as DialogRoot, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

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

/** Modal guide viewer (the onboarding welcome dialog). Without `pdfUrl` it shows an "unavailable" message. Escape, ×, the footer button and a backdrop click all close it. */
export function GuideDialog({ open, onClose, title = "Welcome to FUTXPERFORM", description = "Your guide to getting started and preparing your Player profile.", pdfUrl = "", note = "Opening or downloading the guide does not mark it as read.", unavailableTitle = "Welcome guide not available yet", unavailableText = "The team has not added the PDF to this preview. You can close this window and continue your application." }: {
  open: boolean; onClose: () => void; title?: string; description?: string; pdfUrl?: string; note?: string; unavailableTitle?: string; unavailableText?: string;
}) {
  const id = "guide-" + useId().replaceAll(":", "");
  return (
    <DialogRoot open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className="welcome-dialog" overlayClassName="welcome-dialog__backdrop" aria-labelledby={id + "-title"} aria-describedby={id + "-description"}>
        <div className="welcome-dialog-header">
          <DialogTitle id={id + "-title"}>{title}</DialogTitle>
          <IconButton aria-label={"Close " + title} onClick={onClose}>×</IconButton>
        </div>
        <div className="welcome-dialog-body">
          <DialogDescription id={id + "-description"}>{description}</DialogDescription>
          {pdfUrl
            ? <iframe className="welcome-pdf-frame" title={title + " PDF"} src={pdfUrl} />
            : <div className="welcome-unavailable"><strong>{unavailableTitle}</strong><p>{unavailableText}</p></div>}
        </div>
        <div className="welcome-dialog-footer">
          <p>{note}</p>
          <div className="welcome-actions">
            {pdfUrl
              ? <a className={buttonClass({ variant: "secondary" })} href={pdfUrl} download target="_blank" rel="noopener noreferrer">Download PDF</a>
              : <Button type="button" variant="secondary" disabled>Download unavailable</Button>}
            <Button type="button" onClick={onClose}>Close</Button>
          </div>
        </div>
      </DialogContent>
    </DialogRoot>
  );
}

/**
 * Admin dialog on the shadcn/Radix Dialog. Not part of the onboarding design; shares its palette. `Dialog` and `Drawer` have no title of
 * their own, as before: an empty, hidden Radix title keeps Radix satisfied without giving them a made-up name. `ConfirmationDialog` shows its title.
 */
function AdminDialog({ open, children, onClose, untitled = false }: { open: boolean; children: ReactNode; onClose?: () => void; untitled?: boolean }) {
  return (
    <DialogRoot open={open} onOpenChange={next => { if (!next) onClose?.(); }}>
      <DialogContent className="fxp-dialog" overlayClassName="fxp-dialog__backdrop" aria-describedby={undefined} onPointerDownOutside={event => event.preventDefault()}>
        {untitled && <DialogTitle className="sr-only" aria-hidden="true" />}
        {children}
      </DialogContent>
    </DialogRoot>
  );
}

export function Dialog({ open, children, onClose }: { open: boolean; children: ReactNode; onClose?: () => void }) {
  return <AdminDialog open={open} onClose={onClose} untitled>{children}</AdminDialog>;
}
export function Drawer({ open, children, onClose }: { open: boolean; children: ReactNode; onClose?: () => void }) {
  return <AdminDialog open={open} onClose={onClose} untitled><aside className="fxp-drawer" aria-label="Side panel">{children}</aside></AdminDialog>;
}
export function ConfirmationDialog({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose?: () => void }) {
  return <AdminDialog open={open} onClose={onClose}><div className="fxp-dialog__body"><DialogTitle>{title}</DialogTitle>{children}</div></AdminDialog>;
}
