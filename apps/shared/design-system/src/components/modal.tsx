"use client";
import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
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
  icon?: IconName; tone?: ModalTone; size?: "md" | "lg" | "xl";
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
