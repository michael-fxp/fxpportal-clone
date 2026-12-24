import type { InputHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { cx } from "./utils";
import { Label } from "./ui/label";
import { SourceTag } from "./source-tag";

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { /** Text, or text with an inline link (issue #180: the Terms of Service link in the payment tick). */ label: ReactNode; description?: string; compact?: boolean; /** One bordered row, the text first and the tick at its end; the whole row is the hit area. */ tile?: boolean; wrapperClassName?: string };

/** Rounded checkbox with an optional supporting description. */
export function Checkbox({ label, description, compact = false, tile = false, wrapperClassName, className, id, ...props }: CheckboxProps) {
  const generated = useId(), inputId = id || "checkbox-" + generated.replaceAll(":", "");
  const labelId = inputId + "-label", descriptionId = inputId + "-description";
  return (
    <Label className={cx("fxp-checkbox", compact && "fxp-checkbox--compact", tile && "fxp-checkbox--tile", wrapperClassName)} htmlFor={inputId}>
      <input {...props} className={className} type="checkbox" id={inputId} aria-labelledby={labelId} aria-describedby={description ? descriptionId : undefined} />
      <span className="fxp-checkbox__copy">
        <span id={labelId} className="fxp-checkbox__label">{label}</span>
        {description && <span id={descriptionId} className="fxp-checkbox__description">{description}</span>}
      </span>
    </Label>
  );
}

export type CheckboxOption = { value: string; label: string; description?: string };

export type CheckboxGroupProps = {
  label: string; options: readonly CheckboxOption[]; value: readonly string[]; onChange: (value: string, checked: boolean) => void;
  name?: string; required?: boolean; help?: string; error?: string;
  /** Options that cannot be ticked right now (for example the other choices while an exclusive one is ticked). */
  disabledValues?: readonly string[];
  /** Issue #334: where the value came from ("from application"), shown as a small tag after the legend. */
  source?: string;
  /** Optional note aligned to the right of the legend row (for example "One list per closer"). */
  aside?: ReactNode;
  /** `cards` frames each option in a bordered tile that highlights when checked. Issue #705: `tiles` is a one-line tile with the label first and the tick at its end, gold edge
   * when ticked, for choices that are scanned fast (target regions, what it is for); it does not take the room of a description. */
  variant?: "default" | "cards" | "tiles";
  /** Fixed desktop column count (`1`, `2`, `3`, `4`, collapsing to 2 columns on small screens, or 1 for `1`); default `"auto"` keeps the auto-fill grid. */
  columns?: "auto" | 1 | 2 | 3 | 4;
  className?: string;
};

/**
 * Tick boxes for several choices, in a fieldset with a legend, the help and the error (issue #198: the target regions). `onChange` gets the option ticked or unticked; the caller
 * owns the rule between options (such as one option that clears the others).
 */
export function CheckboxGroup({ label, options, value, onChange, name, required = false, help = "", error = "", disabledValues = [], source, aside, variant = "default", columns = "auto", className }: CheckboxGroupProps) {
  const generated = useId(), id = "checkboxes-" + generated.replaceAll(":", "");
  return (
    <fieldset id={id} className={cx("choice-field fxp-checkbox-group", columns !== "auto" && `fxp-checkbox-group--cols-${columns}`, variant === "cards" && "fxp-checkbox-group--cards", variant === "tiles" && "fxp-checkbox-group--tiles", !!error && "is-error", className)} aria-describedby={`${id}-help ${id}-error`}>
      <legend>
        {aside ? (
          <span className="fxp-checkbox-group__legend-row">
            <span>{label}{required ? " (required)" : ""}{source && <SourceTag>{source}</SourceTag>}</span>
            <span className="fxp-checkbox-group__aside">{aside}</span>
          </span>
        ) : <>{label}{required ? " (required)" : ""}{source && <SourceTag>{source}</SourceTag>}</>}
      </legend>
      <div className="fxp-checkbox-group__options">
        {options.map(option => (
          <Checkbox key={option.value} compact={variant === "default"} name={name} value={option.value} label={option.label} description={option.description} checked={value.includes(option.value)} disabled={disabledValues.includes(option.value)}
            aria-invalid={error ? true : undefined} onChange={event => onChange(option.value, event.target.checked)} />
        ))}
      </div>
      {help && <p id={`${id}-help`} className="field-help">{help}</p>}
      <p id={`${id}-error`} className="field-error" aria-live="polite" hidden={!error}>{error}</p>
    </fieldset>
  );
}
