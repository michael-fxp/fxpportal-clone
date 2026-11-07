"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Alert } from "./feedback";
import { FormField, Input, TextareaField } from "./field";
import { Button } from "./button";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

export type ModalTone = "brand" | "success" | "danger" | "info";

/**
 * Modal dialog on the native <dialog>: featured icon, title, description, body and a footer.
 * Esc, the close button and a click on the backdrop call `onClose`. Mount it only while needed so its form state resets.
 */
export function Modal({ open, onClose, title, description, icon, tone = "brand", size = "md", footer, children }: {
  open: boolean; onClose: () => void; title: string; description?: ReactNode;
  /** Featured icon in a tinted circle above the title. */
  icon?: IconName; tone?: ModalTone; size?: "md" | "lg" | "xl" | "2xl";
  /** Buttons row. Inside a form, render `ModalFooter` in the body instead so submit works. */
  footer?: ReactNode; children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null), id = useId().replaceAll(":", "");
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={cx("modal", `modal--${size}`)} aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-description` : undefined}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === ref.current) onClose(); }}>
      <div className="modal__panel">
        {icon && <span className="modal__icon" data-tone={tone}><span><Icon name={icon} size={22} /></span></span>}
        <h2 className="modal__title" id={`${id}-title`}>{title}</h2>
        {description && <p className="modal__description" id={`${id}-description`}>{description}</p>}
        {children && <div className="modal__body">{children}</div>}
        {footer && <ModalFooter>{footer}</ModalFooter>}
        <button type="button" className="modal__close" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
      </div>
    </dialog>
  );
}

/** Equal-width action buttons at the bottom of a modal. `modal__footer--split` keeps buttons their own width, with a `modal__spacer` pushing the rest right. */
export function ModalFooter({ children, className }: { children: ReactNode; className?: string }) { return <div className={cx("modal__footer", className)}>{children}</div>; }

/**
 * Yes/no confirmation on `Modal`. While `busy` the buttons are disabled and Esc, backdrop and close do nothing; a failure shows inline in `error`.
 * `confirmDisabled` keeps the confirm button off until something in the children is done (for example a required tick); Cancel still works.
 */
export function ConfirmModal({ open, title, description, icon, tone = "brand", confirmLabel, size, busy = false, confirmDisabled = false, error, children, onConfirm, onClose }: {
  open: boolean; size?: "md" | "lg" | "xl" | "2xl"; title: string; description?: ReactNode; icon?: IconName; tone?: ModalTone; confirmLabel: string;
  busy?: boolean; confirmDisabled?: boolean; error?: string; onConfirm: () => void; onClose: () => void;
  /** Structured content under the description (for example an `ItemGroup`), above the error. */
  children?: ReactNode;
}) {
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={title} description={description} icon={icon} tone={tone} size={size}
      footer={<><Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button type="button" variant={tone === "danger" ? "destructive" : "primary"} loading={busy} disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel}</Button></>}>
      {children ? <div className="fxp-stack">{children}{error && <Alert tone="error">{error}</Alert>}</div> : error && <Alert tone="error">{error}</Alert>}
    </Modal>
  );
}

/** Modal asking for a required free-text reason (trimmed, with a character counter). Mount it only while needed. */
export function ReasonModal({ open, title, description, icon, tone = "brand", label, placeholder, maxLength, confirmLabel, busy = false, error, onSubmit, onClose }: {
  open: boolean; title: string; description?: ReactNode; icon?: IconName; tone?: ModalTone; label: string; placeholder?: string; maxLength: number; confirmLabel: string;
  busy?: boolean; error?: string; onSubmit: (reason: string) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState(""), id = useId().replaceAll(":", "");
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={title} description={description} icon={icon} tone={tone}>
      <form className="fxp-stack" onSubmit={event => { event.preventDefault(); if (reason.trim() && !busy) onSubmit(reason.trim()); }}>
        <label htmlFor={`${id}-reason`} className="field-label">{label}</label>
        <TextareaField id={`${id}-reason`} rows={4} value={reason} maxLength={maxLength} placeholder={placeholder} required disabled={busy} onChange={event => setReason(event.target.value)} />
        {error && <Alert tone="error">{error}</Alert>}
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={!reason.trim()}>{confirmLabel}</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/**
 * Modal for sending a player their one-time payment link (plan 0067). The only field is the optional provider payment URL (shown to the player as "Pay now"); `validate` returns
 * a message for a URL that is not acceptable, which blocks the send. Mount it only while needed so the field starts from `initialUrl` every time. A failure shows inline in `error`.
 */
export function PaymentLinkDialog({ open, resend = false, playerName, initialUrl = "", busy = false, error, validate, onSend, onClose }: {
  open: boolean; /** Sending a new link to replace the one already sent: the old one stops working. */ resend?: boolean; playerName: string; initialUrl?: string;
  busy?: boolean; error?: string; validate?: (url: string) => string; onSend: (paymentUrl: string) => void; onClose: () => void;
}) {
  const [url, setUrl] = useState(initialUrl), [touched, setTouched] = useState(false);
  const problem = touched && validate ? validate(url.trim()) : "";
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} icon="paper-plane" title={resend ? "Resend payment link" : "Send payment link"}
      description={resend
        ? `${playerName} gets a new link by email. The link sent before stops working, and the new upload replaces the receipt for the review.`
        : `${playerName} gets a one-time link by email to check their details, pay and upload their payment receipt. It works for 24 hours.`}>
      <form className="fxp-stack" noValidate onSubmit={event => { event.preventDefault(); if (busy) return; setTouched(true); if (validate?.(url.trim())) return; onSend(url.trim()); }}>
        <FormField label="Payment link (optional)" help="A full https:// link from the payment provider. The player sees it as a Pay now button." error={problem}>
          <Input type="url" name="paymentUrl" inputMode="url" autoComplete="off" placeholder="https://" maxLength={2000} value={url} disabled={busy} onChange={event => setUrl(event.target.value)} />
        </FormField>
        {error && <Alert tone="error">{error}</Alert>}
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>{resend ? "Resend link" : "Send link"}</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
