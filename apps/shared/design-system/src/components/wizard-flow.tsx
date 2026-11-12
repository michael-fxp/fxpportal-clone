"use client";
import type { FormEvent, ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import { Button } from "./button";
import { Icon } from "./icons";
import { DraftStatus, StepHeading, WizardActions, WizardProgress } from "./wizard";
import { cx } from "./utils";

export type WizardStep = { title: string; description?: string };

export type WizardProps = {
  steps: readonly WizardStep[];
  /** Zero-based current step. */
  step: number;
  /** Highest step already completed (-1 for none). Stops after `completed + 1` stay disabled. */
  completed?: number;
  /** Called with a step index when a progress stop is pressed. */
  onNavigate: (index: number) => void;
  onBack: () => void;
  /** Called by Continue or Enter. The app validates, then moves on or finishes on the last step. */
  onContinue: () => void;
  onSaveDraft?: () => void;
  /** Disable the primary button while a request is running. */
  busy?: boolean;
  /** Label of the primary button on the last step. */
  submitLabel?: string;
  /** Form-level problem shown above the buttons. */
  error?: string;
  /** Quiet status under the buttons, for example "Draft saved on this device". */
  draftStatus?: string;
  label?: string;
  /** Show the "Application progress" label, step counter and bar above the step stops. Default true; false keeps only the numbered stops. */
  showProgressHeader?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * Multi-step form frame: progress bar (optional) and stops, the current step's heading, the step content (`children`),
 * an error line and the Back / Save draft / Continue footer. It owns no answers and no validation: the app renders
 * the fields for `step` and decides in `onContinue` whether to advance. When the step changes, focus moves to the
 * step heading and the progress bar scrolls into view.
 */
export function Wizard({ steps, step, completed = -1, onNavigate, onBack, onContinue, onSaveDraft, busy = false, submitLabel = "Submit", error = "", draftStatus = "", label = "Application progress", showProgressHeader = true, className, children }: WizardProps) {
  const id = "wizard-" + useId().replaceAll(":", "");
  const heading = useRef<HTMLHeadingElement>(null), progress = useRef<HTMLDivElement>(null), shown = useRef(step);
  const last = step === steps.length - 1, current = steps[step];
  useEffect(() => {
    // Only a real step change moves focus (not the first render, and not React Strict Mode running effects twice).
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus({ preventScroll: true });
    progress.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [step]);
  function submit(event: FormEvent) { event.preventDefault(); if (!busy) onContinue(); }
  return (
    <form className={cx("form-card", "wizard", className)} noValidate onSubmit={submit} aria-labelledby={id + "-title"}>
      <div ref={progress}>
        <WizardProgress steps={steps.map(item => item.title)} step={step} completed={completed} label={label} id={id + "-progress"} onNavigate={onNavigate} showHeader={showProgressHeader} />
      </div>
      <StepHeading id={id + "-title"} headingRef={heading} title={current.title} description={current.description} badge={"STEP " + (step + 1)} />
      {children}
      {error && <p className="notice" role="alert">{error}</p>}
      <WizardActions showBack={step > 0} onBack={onBack} onSaveDraft={onSaveDraft} nextLabel={last ? submitLabel : "Continue"} nextProps={{ disabled: busy, "aria-busy": busy || undefined }} />
      <DraftStatus>{draftStatus}</DraftStatus>
    </form>
  );
}

export type RepeatableRowsProps<T> = {
  /** Singular noun for row titles and the add button: "Club" gives "Club 1" and "Add club". */
  label: string;
  items: readonly T[];
  onChange: (items: T[]) => void;
  /** A blank row to append. */
  createItem: () => T;
  /** Render the fields of one row. `update` merges a patch into that row. */
  renderFields: (item: T, index: number, update: (patch: Partial<T>) => void) => ReactNode;
  min?: number; max?: number;
  addLabel?: string;
  className?: string;
};

/** A list of repeatable field groups (clubs, languages, references) with Add and Remove. New rows get focus; rows beyond `min` can be removed. */
export function RepeatableRows<T extends object>({ label, items, onChange, createItem, renderFields, min = 1, max = 10, addLabel, className }: RepeatableRowsProps<T>) {
  const root = useRef<HTMLDivElement>(null), previous = useRef(items.length);
  useEffect(() => {
    if (items.length > previous.current) {
      const rows = root.current?.querySelectorAll<HTMLElement>(".repeat-row");
      rows?.[rows.length - 1]?.querySelector<HTMLElement>("input,textarea,button.fxp-dropdown__trigger,select")?.focus();
    }
    previous.current = items.length;
  }, [items.length]);
  const noun = label.toLowerCase();
  return (
    <div className={cx("repeatable", className)} ref={root}>
      {items.map((item, index) => (
        <RepeatRowSlot key={index} title={`${label} ${index + 1}`} removeLabel={`Remove ${noun} ${index + 1}`} onRemove={items.length > min ? () => onChange(items.filter((_, at) => at !== index)) : undefined}>
          {renderFields(item, index, patch => onChange(items.map((entry, at) => (at === index ? { ...entry, ...patch } : entry))))}
        </RepeatRowSlot>
      ))}
      <Button type="button" variant="secondary" size="small" className="repeatable-add" icon="plus" disabled={items.length >= max} onClick={() => onChange([...items, createItem()])}>
        {addLabel ?? `Add ${noun}`}
      </Button>
      {items.length >= max && <p className="field-help" role="status">You can add up to {max} {noun}s.</p>}
    </div>
  );
}

function RepeatRowSlot({ title, onRemove, removeLabel, children }: { title: string; onRemove?: () => void; removeLabel: string; children: ReactNode }) {
  return (
    <div className="repeat-row">
      <div className="repeat-top">
        <strong>{title}</strong>
        {onRemove && <Button type="button" variant="clear" size="small" aria-label={removeLabel} onClick={onRemove}>Remove</Button>}
      </div>
      <div className="wizard-grid">{children}</div>
    </div>
  );
}

/** Confirmation after a submission: a gold status pill, headline, reference and what happens next. */
export function ConfirmationPanel({ status = "Pending review", title, description, reference, referenceLabel = "Reference", children, action, bare = false }: {
  status?: string; title: string; description?: string; reference?: string; referenceLabel?: string; children?: ReactNode; action?: ReactNode;
  /** Drops the card frame, for a panel placed inside a card that already has one. */
  bare?: boolean;
}) {
  return (
    <section className={bare ? "confirmation" : "form-card confirmation"} aria-labelledby="confirmation-title">
      <div className="confirmation-header">
        <Icon name="check-circle" size={40} weight="fill" className="confirmation-icon" />
        <span className="status-pill">{status}</span>
        <h2 id="confirmation-title" tabIndex={-1}>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {reference && <div className="context-card"><strong>{referenceLabel}</strong><p className="confirmation-reference">{reference}</p></div>}
      {children}
      {action}
    </section>
  );
}
