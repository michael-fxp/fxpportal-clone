import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { Button } from "./button";
import type { ButtonIconMotion, ButtonVariant } from "./button";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * One titled part of a long single-page form: a heading, a short description and the fields. Sections stack inside one `form-card` and are
 * separated by a rule; there are no steps and no progress. The section is a labelled landmark region, so screen-reader users can jump between them.
 * Fields go in `children` (they are laid out in a one-column grid; use `wizard-grid` inside for two columns).
 */
export function FormSection({ title, description, id, className, children }: { title: string; description?: string; id?: string; className?: string; children: ReactNode }) {
  const generated = "form-section-" + useId().replaceAll(":", ""), headingId = (id ?? generated) + "-title";
  return (
    <section className={cx("form-section", className)} id={id} aria-labelledby={headingId}>
      <div className="form-section__heading">
        <h2 id={headingId}>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      <div className="form-fields">{children}</div>
    </section>
  );
}

/** Footer of a single-page form: an optional quiet Save draft action and the one submit button. The submit button submits the surrounding form. */
export function FormActions({ submitLabel = "Submit", onSaveDraft, saveLabel = "Save draft", busy = false, submitProps, align = "end", submitIcon, submitMotion, submitVariant = "primary" }: {
  submitLabel?: string; onSaveDraft?: () => void; saveLabel?: string; /** Where the buttons sit on a wide screen: at the end (default) or the start. On a narrow screen they take the full width either way. */ align?: "start" | "end";
  /** Disable the submit button and mark it busy while a request runs. */
  busy?: boolean; submitProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  /** Issue #300: a decorative icon before the submit label, optionally animated (player frame only). */
  submitIcon?: IconName; submitMotion?: ButtonIconMotion;
  /** Issue #300: `secondary` when another button is the screen's one primary action (the paid "You're in" with a second payment). Default primary. */
  submitVariant?: ButtonVariant;
}) {
  return (
    <div className={align === "start" ? "form-actions form-actions--start" : "form-actions"}>
      {onSaveDraft && <Button type="button" variant="clear" size="small" onClick={onSaveDraft}>{saveLabel}</Button>}
      <Button type="submit" variant={submitVariant} disabled={busy} aria-busy={busy || undefined} icon={submitIcon} motion={submitMotion} {...submitProps}>{submitLabel}</Button>
    </div>
  );
}
