"use client";
import { useId, useState } from "react";
import { channelIcons } from "../data/channel-icons";
import { cx } from "./internal";
import { RadioGroup as RadioGroupRoot, RadioGroupItem } from "./ui/radio-group";

export type ChoiceOption = { value: string; label: string; icon?: keyof typeof channelIcons | string; url?: string; disabled?: boolean };
export type ButtonGroupProps = {
  label: string; options: readonly ChoiceOption[];
  id?: string; name: string; helper?: string; required?: boolean; error?: string;
  value?: string; defaultValue?: string; onChange?: (value: string) => void;
  /** Keep the label for assistive technology but hide it visually. */
  labelHidden?: boolean; className?: string;
};

// Gradient and reference ids inside the icons must be unique per group.
const scoped = (svg: string, id: string) => svg
  .replace(/id="([^"]+)"/g, (_, key) => `id="${id}-${key}"`)
  .replace(/url\(#([^)]+)\)/g, (_, key) => `url(#${id}-${key})`)
  .replace(/href="#([^"]+)"/g, (_, key) => `href="#${id}-${key}"`);

/** Single-choice pill group on the shadcn/Radix RadioGroup (arrow keys move the selection; hidden radios carry the value in a form). Options can carry a provider icon and an external link. */
export function ButtonGroup({ label, options, id: idProp, name, helper = "", required = false, error = "", value, defaultValue = "", onChange, labelHidden = false, className }: ButtonGroupProps) {
  const generated = useId(), id = idProp || "choice-" + generated.replaceAll(":", "");
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const described = id + "-help " + id + "-error";
  return (
    <fieldset id={id} className={cx("choice-field", !!error && "is-error", className)} aria-describedby={described}>
      <legend id={id + "-legend"} className={labelHidden ? "sr-only" : undefined}>{label}{required ? " (required)" : ""}</legend>
      <RadioGroupRoot asChild value={current} name={name} required={required} aria-labelledby={id + "-legend"}
        onValueChange={next => { if (value === undefined) setInner(next); onChange?.(next); }}>
        <div className="choice-options">
          {options.map(option => (
            <div className="choice-item" key={option.value}>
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
  return <ButtonGroup label={name} labelHidden name={name} options={options} value={value} onChange={onChange} className={className} />;
}
export const ChoiceCard = RadioGroup;
