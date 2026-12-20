"use client";
import type { InputHTMLAttributes, ReactElement, ReactNode, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cloneElement, isValidElement, useId, useState } from "react";
import { cx } from "./internal";
import { Label } from "./ui/label";
import { SourceTag } from "./source-tag";

export type FieldVariant = "stacked" | "inline" | "plain";
export type FieldState = "default" | "hover" | "focus";

/** Bare controls. Style comes from the surrounding Field, FormField or CompoundField. */
export function Input(props: InputHTMLAttributes<HTMLInputElement>) { return <input {...props} />; }
export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) { return <Input type="password" autoComplete="current-password" {...props} />; }
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) { return <textarea {...props} />; }
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) { return <select {...props} />; }

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string; variant?: FieldVariant;
  /** Force a visual state for documentation and visual tests. */
  state?: FieldState; invalid?: boolean;
};

/** Boxed input from the design system: stacked label, inline label or no label. */
export function Field({ label, variant = "stacked", state = "default", invalid, className, disabled, ...props }: FieldProps) {
  return (
    <Label className={cx("field", variant === "inline" && "field-inline", variant === "plain" && "field-plain", state !== "default" && "is-" + state, invalid && "is-error", className)}>
      {label && variant !== "plain" && <span className="field-label">{label}</span>}
      <input aria-label={variant === "plain" ? label : undefined} aria-invalid={invalid || undefined} disabled={disabled} {...props} />
    </Label>
  );
}

type TextareaFieldProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement>;
  state?: FieldState; invalid?: boolean; counter?: boolean;
  /** One bordered textarea with the counter right-aligned below it, instead of the `.field` box around both. */
  bare?: boolean;
  /**
   * A target length that does not block typing (issue #365, About me): the counter reads "n / softMax" over the trimmed text, as a server counts it, and turns to the error
   * colour above it. `maxLength` may still set the hard limit.
   */
  softMax?: number;
};

/** Boxed textarea with a live character counter when `maxLength` (or `softMax`) is set. */
export function TextareaField({ state = "default", invalid, counter = true, bare = false, maxLength, softMax, className, onChange, defaultValue, ...props }: TextareaFieldProps) {
  const [typed, setTyped] = useState(String(props.value ?? defaultValue ?? ""));
  // A controlled value can change without typing (a suggestion chip, say), so the counter follows it.
  const text = props.value !== undefined ? String(props.value) : typed, length = text.length;
  const soft = softMax !== undefined ? text.trim().length : 0;
  const count = counter && (softMax !== undefined
    ? <span className={cx("counter", soft > softMax && "is-over")}>{soft} / {softMax}</span>
    : maxLength !== undefined && <span className="counter">{length}/{maxLength}</span>);
  const textarea = (boxClass?: string) => <textarea className={boxClass} rows={1} maxLength={maxLength} defaultValue={defaultValue} aria-invalid={invalid || undefined} {...props} onChange={event => { setTyped(event.target.value); onChange?.(event); }} />;
  if (bare) {
    return (
      <div className={cx("textarea-bare", className)}>
        {textarea(cx("textarea-bare__box", state !== "default" && "is-" + state))}
        {count}
      </div>
    );
  }
  return (
    <Label className={cx("field", "textarea-wrap", state !== "default" && "is-" + state, invalid && "is-error", className)}>
      {textarea()}
      {count}
    </Label>
  );
}

/** Two or three joined inputs. Set `checkbox` to add a trailing checkbox to the last field. */
export function CompoundField({ children, vertical = false, checkbox }: { children: ReactNode; vertical?: boolean; checkbox?: InputHTMLAttributes<HTMLInputElement> & { "aria-label": string } }) {
  const items = Array.isArray(children) ? children : [children];
  return (
    <div className={cx("compound", vertical && "vertical")}>
      {items.map((child, index) => {
        const last = index === items.length - 1;
        return (
          <Label key={index} className={checkbox && last ? "with-check" : undefined}>
            {child}
            {checkbox && last && <input type="checkbox" {...checkbox} />}
          </Label>
        );
      })}
    </div>
  );
}

type FormFieldProps = {
  label: string; children: ReactNode; help?: string; error?: string;
  required?: boolean;
  /** Show "(optional)" after labels of non-required fields, as the onboarding wizard does. Default false. */
  markOptional?: boolean;
  wide?: boolean; className?: string;
  /** The error is a live alert (default). Set false where focus moves to the first problem after a submit, so several errors are not read out at once. */
  announce?: boolean;
  /** Issue #334: where the value came from ("from application"), shown as a small tag after the label. */
  source?: string;
  /** Content aligned to the right of the label row (for example a live character counter like `0/1200`). */
  labelAside?: ReactNode;
};

/**
 * Wizard field: label above a control, with help and error text. The child control receives the
 * id and aria attributes. Wrap Input, Textarea, Select, Dropdown or PhoneField.
 */
export function FormField({ label, children, help, error, required = false, markOptional = false, wide = false, announce = true, source, labelAside, className }: FormFieldProps) {
  const id = "fxp-" + useId().replaceAll(":", ""), helpId = id + "-help", errorId = id + "-error";
  const describedBy = [help ? helpId : "", error ? errorId : ""].filter(Boolean).join(" ") || undefined;
  const child = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id: (children as ReactElement<{ id?: string }>).props.id || id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
        ...(required ? { required: true } : {}),
      })
    : children;
  const forId = isValidElement(children) ? (children as ReactElement<{ id?: string }>).props.id || id : id;
  const labelNode = <Label htmlFor={forId}>{label}{required ? " *" : markOptional ? " (optional)" : ""}{source && <SourceTag>{source}</SourceTag>}</Label>;
  return (
    <div className={cx("wizard-field", wide && "wide", className)}>
      {labelAside !== undefined && labelAside !== null && labelAside !== false
        ? <div className="wizard-field__head">{labelNode}<span className="wizard-field__aside">{labelAside}</span></div>
        : labelNode}
      {child}
      {help && <p id={helpId} className="field-help">{help}</p>}
      {error && <p id={errorId} className="field-error" role={announce ? "alert" : undefined}>{error}</p>}
    </div>
  );
}

/**
 * Form fields side by side (the Player Detail Stitch mockup): two or three equal columns from 640px wide, one column under it. Wrap FormFields.
 * A row of short fields (country and level tier; hold from, hold to and reason) reads as one step.
 */
export function FieldGrid({ columns = 2, className, children }: { columns?: 2 | 3; className?: string; children: ReactNode }) {
  return <div className={cx("ds-field-grid", columns === 3 && "ds-field-grid--3", className)}>{children}</div>;
}
