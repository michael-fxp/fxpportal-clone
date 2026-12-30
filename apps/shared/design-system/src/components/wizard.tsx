import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Button } from "./button";
import { cx } from "./utils";
import { Progress as ProgressPrimitive } from "./ui/progress";

/**
 * Step counter, progress bar and numbered step buttons. Steps after `completed + 1` are disabled.
 * With `showHeader={false}` the label, "Step n of N" counter and bar are left out and only the numbered stops remain; the current step
 * is still exposed to assistive technology (`aria-current="step"` on its stop and a visually hidden "Step n of N: name" line).
 */
export function WizardProgress({ steps, step, completed = -1, label = "Application progress", id = "wizard-progress", onNavigate, readOnly = false, showHeader = true }: {
  steps: readonly string[]; step: number; completed?: number; label?: string; id?: string;
  onNavigate?: (index: number) => void;
  /** Render non-interactive stops, for specimens. */
  readOnly?: boolean;
  /** Show the label, step counter and progress bar above the stops. Default true. */
  showHeader?: boolean;
}) {
  const count = steps.length;
  return (
    <div className={cx("wizard-progress", !showHeader && "wizard-progress--stops")} id={id}>
      {showHeader ? (
        <>
          <div className="wizard-meta"><span>{label}</span><strong>Step {step + 1} of {count}</strong></div>
          <ProgressPrimitive id={id + "-meter"} className="wizard-track" aria-label={label} aria-valuemin={1} value={step + 1} max={count} getValueLabel={() => `Step ${step + 1} of ${count}: ${steps[step]}`}
            indicatorClassName="wizard-fill" indicatorStyle={{ width: ((step + 1) / count) * 100 + "%" }} />
        </>
      ) : <p id={id + "-status"} className="sr-only">Step {step + 1} of {count}: {steps[step]}</p>}
      <nav className="wizard-stops" aria-label="Application steps" aria-describedby={showHeader ? undefined : id + "-status"} tabIndex={0}>
        {steps.map((name, index) => {
          const content = <><b>{index + 1}</b><span className="step-name">{name}</span></>;
          const className = cx("wizard-stop", index <= completed && "is-complete");
          const current = index === step ? "step" : undefined;
          return readOnly
            ? <span key={name} className={className} aria-current={current}>{content}</span>
            : <button key={name} type="button" className={className} aria-current={current} disabled={index > completed + 1} onClick={() => onNavigate?.(index)}>{content}</button>;
        })}
      </nav>
    </div>
  );
}

/** Step title and supporting copy. `badge` shows the "STEP n" tag at the right. */
export function StepHeading({ title, description, badge, id, headingRef }: { title: string; description?: string; badge?: string; id?: string; headingRef?: Ref<HTMLHeadingElement> }) {
  return (
    <div className="step-heading" data-step-badge={badge}>
      <h2 id={id} tabIndex={-1} ref={headingRef}>{title}</h2>
      {description && <p>{description}</p>}
    </div>
  );
}

/** Repeatable group row (club, achievement, language, reference). Omit `onRemove` for the first row. */
export function RepeatRow({ title, onRemove, removeLabel = "Remove", children }: { title: string; onRemove?: () => void; removeLabel?: string; children: ReactNode }) {
  return (
    <div className="repeat-row">
      <div className="repeat-top">
        <strong>{title}</strong>
        {onRemove && <Button type="button" variant="clear" size="small" onClick={onRemove}>{removeLabel}</Button>}
      </div>
      <div className="wizard-grid">{children}</div>
    </div>
  );
}

/** Summary card of label/value rows. `onEdit` adds an Edit button (`editLabel` is its accessible name, "Edit <title>" by default). `media` puts a picture or a strip of them beside the rows. */
export function ReviewCard({ title, rows, emptyText = "Not supplied", onEdit, editLabel, media }: {
  title: string; rows: readonly (readonly [string, ReactNode | undefined])[]; emptyText?: string; onEdit?: () => void; editLabel?: string; media?: ReactNode;
}) {
  const list = rows.length ? <dl>{rows.flatMap(([key, value]) => [<dt key={key + "-term"}>{key}</dt>, <dd key={key + "-value"}>{value || emptyText}</dd>])}</dl> : null;
  return (
    <article className={cx("review-card", media !== undefined && "review-card--media")}>
      <div className="review-title">
        <h3>{title}</h3>
        {onEdit && <Button type="button" variant="secondary" size="small" icon="edit" aria-label={editLabel ?? "Edit " + title} onClick={onEdit}>Edit</Button>}
      </div>
      {media !== undefined ? <div className="review-card__body"><div className="review-card__media">{media}</div>{list}</div> : list}
    </article>
  );
}

/** Highlighted information card. `welcome` lays the copy and action out side by side. */
export function ContextCard({ title, children, action, welcome = false }: { title: string; children?: ReactNode; action?: ReactNode; welcome?: boolean }) {
  return (
    <div className={cx("context-card", welcome && "welcome-card")}>
      {welcome ? <div className="welcome-card-copy"><strong>{title}</strong>{children}</div> : <><strong>{title}</strong>{children}</>}
      {action}
    </div>
  );
}

/** Small gold status label. */
export function StatusPill({ children }: { children: ReactNode }) { return <span className="status-pill">{children}</span>; }

/** Numbered checklist row with a status pill. */
export function ChecklistRow({ number, title, description, status, action }: { number: number | string; title: string; description: string; status: string; action?: ReactNode }) {
  return (
    <div className="checklist-row">
      <span className="checklist-number">{String(number).padStart(2, "0")}</span>
      <div className="checklist-body"><h3>{title}</h3><p>{description}</p>{action}</div>
      <StatusPill>{status}</StatusPill>
    </div>
  );
}

/** Wizard footer: Back on the left, Save draft and the primary submit button on the right. */
export function WizardActions({ onBack, showBack = false, onSaveDraft, nextLabel = "Continue", backLabel = "Back", nextProps, busy = false }: {
  onBack?: () => void; showBack?: boolean; onSaveDraft?: () => void; nextLabel?: string; backLabel?: string;
  nextProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  /** Turn the next button off and mark it busy while its request runs; it keeps the keyboard focus (issue #898). Say what it is doing in `nextLabel`. */ busy?: boolean;
}) {
  return (
    <div className="wizard-actions">
      <Button type="button" variant="secondary" hidden={!showBack} onClick={onBack}>{backLabel}</Button>
      <div className="wizard-actions-right">
        {onSaveDraft && <Button type="button" variant="clear" size="small" onClick={onSaveDraft}>Save draft</Button>}
        <Button type="submit" {...nextProps} busy={busy}>{nextLabel}</Button>
      </div>
    </div>
  );
}

/** Quiet status line under the actions, for example "Draft saved". */
export function DraftStatus({ children }: { children?: ReactNode }) { return <p className="draft-status" role="status">{children}</p>; }
