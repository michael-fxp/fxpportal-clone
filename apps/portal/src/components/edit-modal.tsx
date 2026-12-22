"use client";
import type { FormEvent, ReactNode } from "react";
import { Modal, ModalFooter, Button } from "@fxp/design-system";
import { MODAL_TITLE } from "@/lib/onboarding-modals";
import type { ModalId } from "@/lib/onboarding-modals";

/**
 * Issue #705: how a section of the Onboard Player form opens and closes its Edit modal. The form owns it (a save with an error opens the modal that holds the field). The modal edits
 * the form's own state live; `onEdit` takes a copy of it first, `onSave` keeps the edits and `onCancel` (Cancel, Escape, a click outside) puts the copy back, so a discarded edit
 * leaves the form as it was, derived values included.
 */
export type ModalControl = { editing: ModalId | null; onEdit: (id: ModalId) => void; onSave: () => void; onCancel: () => void };
/** No modal open: for a section drawn on its own (tests, previews). */
export const NO_MODAL: ModalControl = { editing: null, onEdit: () => undefined, onSave: () => undefined, onCancel: () => undefined };

const INVALID = '[aria-invalid="true"]:not([type="hidden"])', FIRST_FIELD = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, button[role="combobox"]';

/**
 * One Edit modal. Save (or Enter in a field) applies the edits; Cancel, Escape and a click outside discard them. It opens with focus on the first field that has an error, else the
 * first field. Full screen on a phone. Mount it only while open (`control.editing === id`), so its fields start from the form's state every time.
 */
export function EditModal({ id, control, description, size = "lg", children }: { id: ModalId; control: ModalControl; description?: string; size?: "md" | "lg" | "xl"; children: ReactNode }) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // The form this sits in is a React parent (the modal is portalled, but events bubble to it): its submit must not run.
    event.stopPropagation();
    control.onSave();
  };
  return (
    <Modal open={control.editing === id} onClose={control.onCancel} title={MODAL_TITLE[id]} description={description} size={size} fullOnNarrow
      onOpenAutoFocus={event => {
        const root = event.currentTarget instanceof HTMLElement ? event.currentTarget : event.target instanceof HTMLElement ? event.target : null;
        const field = root?.querySelector<HTMLElement>(INVALID) ?? root?.querySelector<HTMLElement>(FIRST_FIELD);
        if (!field) return;
        event.preventDefault();
        field.focus({ preventScroll: true });
      }}>
      <form className="fxp-stack edit-modal" noValidate aria-label={MODAL_TITLE[id]} onSubmit={submit}>
        {children}
        <ModalFooter>
          <Button type="button" variant="secondary" onClick={control.onCancel}>Cancel</Button>
          <Button type="submit">Save changes</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
