"use client";
import { useEffect, useId, useRef, useState } from "react";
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
  const fieldset = useRef<HTMLFieldSetElement>(null), resetting = useRef(false);
  // A form reset puts the choice back to its default without calling onChange, as the native radios did. Radix resets its
  // radios too and reports that as a change, so changes reported during the reset are ignored.
  useEffect(() => {
    const form = fieldset.current?.form;
    if (!form) return;
    const reset = () => {
      resetting.current = true;
      if (value === undefined) setInner(defaultValue);
      // Radix reports its reset synchronously from its own reset listener, so the flag only has to outlive this event's dispatch.
      setTimeout(() => { resetting.current = false; }, 0);
    };
    form.addEventListener("reset", reset, true);
    return () => form.removeEventListener("reset", reset, true);
  }, [value, defaultValue]);
  return (
    <fieldset ref={fieldset} id={id} className={cx("choice-field", !!error && "is-error", className)} aria-describedby={described}
      // The browser focuses an unanswered required group's first radio, here Radix's hidden one: send focus on to its visible pill,
      // so the focus ring shows and the arrow keys move the real choice.
      onFocus={event => { if (event.target instanceof HTMLInputElement && event.target.type === "radio") (event.target.previousElementSibling as HTMLElement | null)?.focus(); }}>
      <legend id={id + "-legend"} className={labelHidden ? "sr-only" : undefined}>{label}{required ? " (required)" : ""}</legend>
      <RadioGroupRoot asChild value={current} name={name} required={required} aria-labelledby={id + "-legend"}
        onValueChange={next => { if (resetting.current) return; if (value === undefined) setInner(next); onChange?.(next); }}>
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
