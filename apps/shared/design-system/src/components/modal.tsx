"use client";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Alert } from "./feedback";
import { FormField, Input, TextareaField } from "./field";
import { Button } from "./button";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
import { cx } from "./utils";
import { Label } from "./ui/label";
import { Separator } from "./ui/separator";
import { SuggestionChips, applySuggestion } from "./suggestion-chips";
import type { Suggestion } from "./suggestion-chips";

export type ModalTone = "brand" | "success" | "danger" | "info";

/**
 * Modal dialog on the shadcn/Radix Dialog: a header row with the title and the close button, then the description, body and footer.
 * Esc, the close button and a click on the backdrop call `onClose`. Mount it only while needed so its form state resets.
 *
 * With `aside` the body is two panes, after the back of a Trello card (plan 0089): the children on the left, the aside on the right on a tinted surface, under a header that stays put.
 * Each pane scrolls on its own on desktop; under 760px they stack, aside below, and the modal scrolls as one. Use `size="2xl"` and `ModalSection` for the parts of each pane.
 */
export function Modal({ open, onClose, title, description,  size = "md", footer, footerAlign, eyebrow, aside, asideLabel, className, headerTools, truncateTitle = false, layout = "default", fullOnNarrow = false, onOpenAutoFocus, children }: {
  open: boolean; onClose: () => void; title: string; description?: ReactNode;
  /** No longer drawn (the header has no featured icon); kept so `ConfirmModal` can pick its confirm button from it. */
  tone?: ModalTone; size?: "md" | "lg" | "xl" | "2xl" | "full";
  /** Buttons row. Inside a form, render `ModalFooter` in the body instead so submit works, or give the submit button the form's `form` id. */
  footer?: ReactNode; children?: ReactNode;
  /** `end`: the footer's buttons keep their own width on the right (see `ModalFooter`). */
  footerAlign?: "end";
  /** A line above the title that says where this record sits, such as its column and status. */
  eyebrow?: ReactNode;
  /** The right pane. Giving it makes the modal two panes. */
  aside?: ReactNode;
  /** Names the right pane for screen readers when its content has no heading of its own. */
  asideLabel?: string;
  /** Extra class on the dialog, for a modal with its own layout (for example `PdfModal`). */
  className?: string;
  /** Controls in the header row between the title and the close button (for example the zoom of `PdfModal`). */
  headerTools?: ReactNode;
  /** Keep the title on one line, cut with an ellipsis, with the full title in its `title` attribute (for long file names). */
  truncateTitle?: boolean;
  /** `panel` (plan 0106): an issue panel's type scale, with a larger title, a muted description, roomier padding and a subtle edge in dark theme. Pair with `ModalSection variant="plain"`. */
  layout?: "default" | "panel";
  /** Issue #705: under 760px the modal fills the screen (no margin or rounded corners), its body scrolls and its footer stays at the bottom: an edit form on a phone. */
  fullOnNarrow?: boolean;
  /** Runs as the dialog opens, before Radix moves focus to its first control (the close button). `event.preventDefault()` keeps Radix from doing that, so the handler can focus another control. */
  onOpenAutoFocus?: (event: Event) => void;
}) {
  const split = aside !== undefined && aside !== null && aside !== false;
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className={cx("modal", `modal--${size}`, split && "modal--split", layout === "panel" && "modal--panel", fullOnNarrow && "modal--narrow-full", className)} overlayClassName="modal__backdrop" onOpenAutoFocus={onOpenAutoFocus} {...(description ? {} : { "aria-describedby": undefined })}>
        <div className="modal__panel">
          <div className="modal__header">
            <div className="modal__heading">
              {eyebrow && <div className="modal__eyebrow">{eyebrow}</div>}
              <DialogTitle className={cx("modal__title", truncateTitle && "modal__title--truncate")} title={truncateTitle ? title : undefined}>{title}</DialogTitle>
            </div>
            {headerTools && <div className="modal__tools">{headerTools}</div>}
            <button type="button" className="modal__close" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
          </div>
          {description && <DialogDescription className="modal__description">{description}</DialogDescription>}
          {split
            ? <div className="modal__panes"><div className="modal__main">{children}</div><aside className="modal__aside" aria-label={asideLabel}>{aside}</aside></div>
            : children && <div className="modal__body">{children}</div>}
          {footer && <ModalFooter align={footerAlign}>{footer}</ModalFooter>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One titled part of a modal pane, laid out like a section of a Trello card back: the icon in a narrow gutter, the heading beside it and the content under the heading, in line with it.
 * The icon is decorative; the heading names the part.
 */
export function ModalSection({ icon, title, variant = "default", aside, children, className }: { title: string; children: ReactNode; className?: string;
  /** `plain` only: content to the right of the heading, on its row (the carousel's arrows, a count's note). */ aside?: ReactNode } & ({ variant?: "default"; icon: IconName } | { variant: "plain"; icon?: IconName })) {
  // `plain` (plan 0106): a hairline above, then a small text heading and the content under it; no icon tile.
  if (variant === "plain") return (
    <section className={cx("modal-section", "modal-section--plain", className)}>
      <Separator decorative className="modal-section__rule" />
      {aside ? <div className="modal-section__head"><h3 className="modal-section__title">{title}</h3><div className="modal-section__aside">{aside}</div></div> : <h3 className="modal-section__title">{title}</h3>}
      <div className="modal-section__body">{children}</div>
    </section>
  );
  return (
    <section className={cx("modal-section", className)}>
      <span className="modal-section__icon" aria-hidden="true"><Icon name={icon!} size={18} /></span>
      <h3 className="modal-section__title">{title}</h3>
      <div className="modal-section__body">{children}</div>
    </section>
  );
}

/** Issue #700: the footer's buttons side by side (Cancel and the step's action) in an `align="end"` footer, which otherwise stacks its children; a notice goes after this group, under the buttons. */
export function ModalActions({ children }: { children: ReactNode }) { return <div className="modal__actions">{children}</div>; }

/**
 * Equal-width action buttons at the bottom of a modal. `modal__footer--split` keeps buttons their own width, with a `modal__spacer` pushing the rest right.
 * `align="end"` (portal 0.147.1): buttons keep their own width on the right, and a notice given after them sits under them.
 */
export function ModalFooter({ children, className, align }: { children: ReactNode; className?: string; align?: "end" }) { return <div className={cx("modal__footer", align === "end" && "modal__footer--end", className)}>{children}</div>; }

/**
 * Yes/no confirmation on `Modal`. While `busy` the buttons are disabled and Esc, backdrop and close do nothing; a failure shows inline in `error`.
 * `confirmDisabled` keeps the confirm button off until something in the children is done (for example a required tick); Cancel still works.
 * `initialFocus` (issue #691) puts focus on Cancel or on the confirm button as the dialog opens; without it Radix focuses the close button, as before.
 */
export function ConfirmModal({ open, title, description, tone = "brand", confirmLabel, size, busy = false, confirmDisabled = false, initialFocus, error, children, onConfirm, onClose }: {
  open: boolean; size?: "md" | "lg" | "xl" | "2xl" | "full"; title: string; description?: ReactNode; tone?: ModalTone; confirmLabel: string;
  busy?: boolean; confirmDisabled?: boolean; initialFocus?: "cancel" | "confirm"; error?: string; onConfirm: () => void; onClose: () => void;
  /** Structured content under the description (for example an `ItemGroup`), above the error. */
  children?: ReactNode;
}) {
  const cancel = useRef<HTMLButtonElement>(null), confirm = useRef<HTMLButtonElement>(null);
  const focusFirst = initialFocus && ((event: Event) => { event.preventDefault(); (initialFocus === "cancel" ? cancel : confirm).current?.focus(); });
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={title} description={description} tone={tone} size={size} onOpenAutoFocus={focusFirst || undefined}
      footer={<><Button ref={cancel} type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button ref={confirm} type="button" variant={tone === "danger" ? "destructive" : "primary"} loading={busy} disabled={confirmDisabled} onClick={onConfirm}>{confirmLabel}</Button></>}>
      {children ? <div className="fxp-stack">{children}{error && <Alert tone="error">{error}</Alert>}</div> : error && <Alert tone="error">{error}</Alert>}
    </Modal>
  );
}

/** Modal asking for a required free-text reason (trimmed, with a character counter). Mount it only while needed. */
export function ReasonModal({ open, title, description, tone = "brand", label, placeholder, help, suggestions = [], maxLength, confirmLabel, busy = false, error, onSubmit, onClose }: {
  open: boolean; title: string; description?: ReactNode; tone?: ModalTone; label: string; placeholder?: string; maxLength: number; confirmLabel: string;
  /** Guidance that stays visible under the label (a placeholder disappears once typing starts). */ help?: ReactNode;
  /** Common reasons as chips under the field: a click fills the field, which stays editable. */ suggestions?: readonly Suggestion[];
  busy?: boolean; error?: string; onSubmit: (reason: string) => void; onClose: () => void;
}) {
  const [reason, setReason] = useState(""), id = useId().replaceAll(":", "");
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={title} description={description} tone={tone}>
      <form className="fxp-stack" onSubmit={event => { event.preventDefault(); if (reason.trim() && !busy) onSubmit(reason.trim()); }}>
        <Label htmlFor={`${id}-reason`} className="field-label">{label}</Label>
        {help && <p id={`${id}-help`} className="ds-reason-help">{help}</p>}
        <SuggestionChips label="Common reasons" suggestions={suggestions} disabled={busy} onPick={text => { setReason(current => applySuggestion(current, text, suggestions).slice(0, maxLength)); field.current?.focus(); }} />
        <TextareaField ref={field} id={`${id}-reason`} rows={4} value={reason} maxLength={maxLength} placeholder={placeholder} required disabled={busy} aria-describedby={help ? `${id}-help` : undefined} onChange={event => setReason(event.target.value)} />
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
 * Modal asking for one short line of text, such as a name (issue #153: Save this view and Rename). The text is trimmed; the confirm button stays off while it is empty
 * or unchanged from `initialValue`. Enter submits. Mount it only while needed so the field starts from `initialValue` every time. A failure shows inline in `error`.
 */
export function PromptModal({ open, title, description, label, initialValue = "", placeholder, help, maxLength, confirmLabel, busy = false, error, onSubmit, onClose }: {
  open: boolean; title: string; description?: ReactNode; label: string; initialValue?: string; placeholder?: string; help?: string; maxLength: number; confirmLabel: string;
  busy?: boolean; error?: string; onSubmit: (value: string) => void; onClose: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const text = value.trim(), ready = !!text && text !== initialValue.trim();
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={title} description={description}>
      <form className="fxp-stack" onSubmit={event => { event.preventDefault(); if (ready && !busy) onSubmit(text); }}>
        <FormField label={label} help={help} error={error} announce>
          <Input type="text" value={value} maxLength={maxLength} placeholder={placeholder} disabled={busy} autoComplete="off" autoFocus onChange={event => setValue(event.target.value)} />
        </FormField>
        <ModalFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy} disabled={!ready}>{confirmLabel}</Button>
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
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={resend ? "Resend payment link" : "Send payment link"}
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

/** One pending change in a `ChangeLedger`: the field, its saved value and the new one. Empty values read "Empty". */
export type LedgerItem = { key: string; label: string; before: string; after: string; group?: string };

/**
 * The changes an edit form would save, as a before-and-after list (the aside of an edit modal): each row names the field, strikes the saved value and shows the new one,
 * with an Undo that puts the saved value back. A live region, so screen readers hear the count change. Empty, it shows `emptyText`.
 */
export function ChangeLedger({ title = "Changes to save", items, emptyText = "No changes yet. Edited fields show here before you save.", onUndo }: {
  title?: string; items: readonly LedgerItem[]; emptyText?: ReactNode; onUndo?: (key: string) => void;
}) {
  return (
    <section className="ds-ledger" aria-label={title}>
      <header className="ds-ledger__head"><h3 className="ds-ledger__title">{title}</h3><span className="ds-ledger__count" aria-live="polite">{items.length ? `${items.length} ${items.length === 1 ? "change" : "changes"}` : "None"}</span></header>
      {items.length ? (
        <ol className="ds-ledger__list">
          {items.map(item => (
            <li key={item.key} className="ds-ledger__item">
              <div className="ds-ledger__label">{item.group && <span className="ds-ledger__group">{item.group}</span>}<span>{item.label}</span></div>
              <p className="ds-ledger__values">
                <del className="ds-ledger__before"><span className="sr-only">Was </span>{item.before || "Empty"}</del>
                <Icon name="arrow-right" size={14} />
                <ins className="ds-ledger__after"><span className="sr-only">Now </span>{item.after || "Empty"}</ins>
              </p>
              {onUndo && <button type="button" className="ds-ledger__undo" onClick={() => onUndo(item.key)} aria-label={`Undo ${item.label}`}>Undo</button>}
            </li>
          ))}
        </ol>
      ) : <p className="ds-ledger__empty">{emptyText}</p>}
    </section>
  );
}
