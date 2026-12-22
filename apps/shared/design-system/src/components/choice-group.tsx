"use client";
import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { channelIcons } from "../data/channel-icons";
import { cx } from "./internal";
import { useFormReset } from "./form-reset";
import { SourceTag } from "./source-tag";
import { RadioGroup as RadioGroupRoot, RadioGroupItem } from "./ui/radio-group";

export type ChoiceOption = { value: string; label: string; icon?: keyof typeof channelIcons | string; url?: string; disabled?: boolean;
  /** Issue #705: a disabled option that is struck through (a level at or below the one before it), so it reads as "not possible here" rather than merely greyed. Segmented and tiles. */ struck?: boolean };
export type ChoiceGroupProps = {
  label: string; options: readonly ChoiceOption[];
  id?: string; name: string; helper?: string; required?: boolean; error?: string;
  value?: string; defaultValue?: string; onChange?: (value: string) => void;
  /** Keep the label for assistive technology but hide it visually. */
  labelHidden?: boolean;
  /** `segmented`: compact segmented pill tray with a gold active highlight. `chips`: equal chips, at least 44px tall, that wrap onto more rows when they do not fit (any
   * number of short options, such as currency codes, on a phone). Issue #705: `tiles` is a grid of equal bordered tiles (2 per row on a phone, 3 from tablet width) and `list` is
   * one tile per row, full width, for longer choices. Default keeps standalone rounded pills. */
  variant?: "default" | "segmented" | "chips" | "tiles" | "list";
  /** Issue #705: a note at the end of the legend row (a chip, "Step 1", "Must be higher than window 1"). */
  aside?: ReactNode;
  /** Issue #705: `segmented` options share the full width equally (Program, Payment option, Verbal commitment) instead of sitting at their own width. */
  fill?: boolean;
  /** Issue #334 (R2 §2.1): where the value came from ("from application"), shown as a small tag after the legend label, as `CheckboxGroup` does. */
  source?: string;
  className?: string;
};

// Gradient and reference ids inside the icons must be unique per group.
const scoped = (svg: string, id: string) => svg
  .replace(/id="([^"]+)"/g, (_, key) => `id="${id}-${key}"`)
  .replace(/url\(#([^)]+)\)/g, (_, key) => `url(#${id}-${key})`)
  .replace(/href="#([^"]+)"/g, (_, key) => `href="#${id}-${key}"`);

/** Single-choice pill group on the shadcn/Radix RadioGroup (arrow keys move the selection; hidden radios carry the value in a form). Options can carry a provider icon and an external link. */
export function ChoiceGroup({ label, options, id: idProp, name, helper = "", required = false, error = "", value, defaultValue = "", onChange, labelHidden = false, variant = "default", aside, fill = false, source, className }: ChoiceGroupProps) {
  const generated = useId(), id = idProp || "choice-" + generated.replaceAll(":", "");
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const described = id + "-help " + id + "-error";
  const fieldset = useRef<HTMLFieldSetElement>(null);
  // A form reset puts the choice back to its default without calling onChange, as the native radios did.
  const resetting = useFormReset(fieldset, () => { if (value === undefined) setInner(defaultValue); });
  return (
    <fieldset ref={fieldset} id={id} className={cx("choice-field", variant !== "default" && `choice-field--${variant}`, fill && "choice-field--fill", !!error && "is-error", className)} aria-describedby={described}
      // The browser focuses an unanswered required group's first radio, here Radix's hidden one: send focus on to its visible pill,
      // so the focus ring shows and the arrow keys move the real choice.
      onFocus={event => { if (event.target instanceof HTMLInputElement && event.target.type === "radio") event.target.closest(".choice-item")?.querySelector<HTMLElement>("[role=radio]")?.focus(); }}>
      <legend id={id + "-legend"} className={labelHidden ? "sr-only" : undefined}>
        {aside && !labelHidden
          ? <span className="choice-field__legend-row"><span>{label}{required ? " (required)" : ""}{source && <SourceTag>{source}</SourceTag>}</span><span className="choice-field__aside">{aside}</span></span>
          : <>{label}{required ? " (required)" : ""}{source && !labelHidden && <SourceTag>{source}</SourceTag>}</>}
      </legend>
      <RadioGroupRoot asChild value={current} name={name} required={required} aria-labelledby={id + "-legend"}
        onValueChange={next => { if (resetting.current) return; if (value === undefined) setInner(next); onChange?.(next); }}>
        <div className="choice-options">
          {options.map(option => (
            <div className={cx("choice-item", option.struck && "choice-item--struck")} key={option.value}>
              <RadioGroupItem className="choice-option" value={option.value} disabled={option.disabled} aria-describedby={described} aria-invalid={!!error}>
                <span className="choice-content">
                  {option.icon && channelIcons[option.icon] && <i className={"channel-logo channel-logo-" + option.icon} dangerouslySetInnerHTML={{ __html: scoped(channelIcons[option.icon], id) }} />}
                  {option.label}
                </span>
              </RadioGroupItem>
              {option.url && (
                <a className="channel-link" href={option.url} target="_blank" rel="noopener noreferrer"
                  aria-label={`Open ${option.label} website in a new tab`} title={`Open ${option.label} website in a new tab`}
                  dangerouslySetInnerHTML={{ __html: channelIcons["arrow-square-out"] }} />
              )}
            </div>
          ))}
        </div>
      </RadioGroupRoot>
      {helper && <p id={id + "-help"} className="field-help">{helper}</p>}
      <p id={id + "-error"} className="field-error" aria-live="polite" hidden={!error}>{error}</p>
    </fieldset>
  );
}

/** Compatibility wrapper: a labelled radio group (the label is announced but not shown). */
export function RadioGroup({ name, options, value, onChange, className }: { name: string; options: readonly { value: string; label: string; disabled?: boolean }[]; value?: string; onChange?: (value: string) => void; className?: string }) {
  return <ChoiceGroup label={name} labelHidden name={name} options={options} value={value} onChange={onChange} className={className} />;
}
export const ChoiceCard = RadioGroup;
