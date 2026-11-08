"use client";
import type { ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import { Button, buttonClass } from "./button";
import { cx } from "./internal";

/** Rounded surface used for forms and panels. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx("form-card", className)}>{children}</section>;
}

/** Heading row for a `Card`: the title at the start and its action buttons (`Button`, optionally with an `Icon`) aligned to the end. Wraps on narrow screens. */
/** Notices (`Alert`s or a hint) shown inside a `Card` under its header: stacked with a gap, and a margin before the content that follows. Render it only when there is something to show. */
export function CardNotices({ children }: { children: ReactNode }) {
  return <div className="ds-card-notices">{children}</div>;
}

export function CardHeader({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="ds-card-header"><h2 className="section-title">{title}</h2>{children && <div className="ds-card-header__actions">{children}</div>}</div>;
}

/** Modal guide viewer (the onboarding welcome dialog). Without `pdfUrl` it shows an "unavailable" message. Escape, ×, the footer button and a backdrop click all close it. */
export function GuideDialog({ open, onClose, title = "Welcome to FUTXPERFORM", description = "Your guide to getting started and preparing your Player profile.", pdfUrl = "", note = "Opening or downloading the guide does not mark it as read.", unavailableTitle = "Welcome guide not available yet", unavailableText = "The team has not added the PDF to this preview. You can close this window and continue your application." }: {
  open: boolean; onClose: () => void; title?: string; description?: string; pdfUrl?: string; note?: string; unavailableTitle?: string; unavailableText?: string;
}) {
  const id = "guide-" + useId().replaceAll(":", ""), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="welcome-dialog" aria-labelledby={id + "-title"} aria-describedby={id + "-description"}
      onClose={onClose} onClick={event => {
        if (event.target !== event.currentTarget) return;
        const r = event.currentTarget.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose();
      }}>
      <div className="welcome-dialog-header">
        <h2 id={id + "-title"}>{title}</h2>
        <button type="button" className="btn btn-icon" aria-label={"Close " + title} autoFocus onClick={onClose}>×</button>
      </div>
      <div className="welcome-dialog-body">
        <p id={id + "-description"}>{description}</p>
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
    </dialog>
  );
}

/** Admin dialog. Not part of the onboarding design; shares its palette. */
export function Dialog({ open, children, onClose }: { open: boolean; children: ReactNode; onClose?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className="fxp-dialog" onCancel={event => { event.preventDefault(); onClose?.(); }}>{children}</dialog>;
}
export function Drawer({ open, children, onClose }: { open: boolean; children: ReactNode; onClose?: () => void }) {
  return <Dialog open={open} onClose={onClose}><aside className="fxp-drawer" aria-label="Side panel">{children}</aside></Dialog>;
}
export function ConfirmationDialog({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose?: () => void }) {
  return <Dialog open={open} onClose={onClose}><div className="fxp-dialog__body"><h2>{title}</h2>{children}</div></Dialog>;
}
