"use client";
import type { ReactNode } from "react";
import { useId } from "react";
import { Button, IconButton, buttonClass } from "./button";
import { Dialog as DialogRoot, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

// Issue #660: apart from the cards (./surfaces.tsx), so a page with a Card does not load Radix Dialog.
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
