"use client";
import type { InputHTMLAttributes, KeyboardEvent } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { phoneCountries } from "../data/phone-countries";
import type { PhoneCountry } from "../data/phone-countries";
import { validatePhone } from "../phone";
import { Icon } from "./icons";
import { keepMovedFocus, tabOutOf } from "./focus";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Label } from "./ui/label";
import { SourceTag } from "./source-tag";

export { validatePhone };

const flag = (iso: string) => String.fromCodePoint(...[...iso.toUpperCase()].map(letter => 127397 + letter.charCodeAt(0)));
const preferred = ["ph", "us", "ca"];
const strip = (value: string) => value.replace(/[\s().-]/g, "");
const find = (iso: string | undefined) => phoneCountries.find(country => country.iso === (iso || "").toLowerCase());

export type PhoneFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "name" | "onChange" | "value" | "defaultValue"> & {
  /** Base name. The full +country number posts under `name`; the national part under `name_national`. */
  name?: string;
  /** Visible label. Omit it when a FormField supplies the label. */
  label?: string;
  /** ISO 3166 alpha-2 code, any case. */
  defaultCountry?: string; country?: string;
  value?: string; defaultValue?: string;
  help?: string; error?: string;
  /** Issue #334: where the value came from ("from application"), shown as a small tag after the label. */
  source?: string;
  onCountryChange?: (iso: string) => void;
  onChange?: (event: { country: string; national: string; value: string }) => void;
};

/** National-number input with a searchable country-code picker (flags, arrow-key navigation) in a shadcn/Radix Popover. */
export function PhoneField({ name, label, defaultCountry = "us", country: countryProp, value, defaultValue = "", help = "Select your country, then enter your number without the country code.", error = "", source, onCountryChange, onChange, required = false, id: idProp, className, ...inputProps }: PhoneFieldProps) {
  const generated = useId(), id = idProp || "phone-" + generated.replaceAll(":", "");
  const [countryInner, setCountry] = useState<PhoneCountry>(find(defaultCountry) || phoneCountries[0]);
  const country = (countryProp && find(countryProp)) || countryInner;
  const [innerNational, setNational] = useState(defaultValue);
  const national = value ?? innerNational;
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const trigger = useRef<HTMLButtonElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), picker = useRef<HTMLDivElement>(null), picked = useRef(false);
  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();
    return [...phoneCountries]
      .sort((a, b) => { const ai = preferred.indexOf(a.iso), bi = preferred.indexOf(b.iso); return (ai < 0 ? 3 : ai) - (bi < 0 ? 3 : bi) || a.name.localeCompare(b.name); })
      .filter(item => (item.name + " " + item.iso + " " + item.code).toLowerCase().includes(text));
  }, [query]);
  const digits = strip(national), fullValue = digits ? country.code + digits : "";
  const accessibleLabel = label || inputProps["aria-label"] || "Phone number";

  useEffect(() => { if (open && list.current) list.current.scrollTop = 0; }, [open, query]);

  /** A picked country sends focus to the number; closing any other way (Escape, outside press) returns it to the country button. */
  function pick(next: PhoneCountry) {
    picked.current = true;
    setCountry(next); onCountryChange?.(next.iso); setOpen(false); setQuery("");
    onChange?.({ country: next.iso, national: digits, value: digits ? next.code + digits : "" });
  }
  function onOpenChange(next: boolean) { if (next) setQuery(""); setOpen(next); }
  function onPickerKey(event: KeyboardEvent<HTMLDivElement>) {
    if (tabOutOf(event, picker.current, trigger.current)) { setOpen(false); return; }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    if (!rows.length) return;
    event.preventDefault();
    let at = rows.indexOf(document.activeElement as HTMLButtonElement);
    at = event.key === "ArrowDown" ? (at + 1) % rows.length : at < 0 ? rows.length - 1 : (at - 1 + rows.length) % rows.length;
    rows[at].focus();
  }
  const placeholder = inputProps.placeholder ?? (country.iso === "us" ? "202 555 0147" : country.iso === "ph" ? "917 123 4567" : "Your phone number");

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <div className={"phone-component" + (className ? " " + className : "")}>
        {label && <Label className="phone-label" htmlFor={id}>{label}{required ? " *" : ""}{source && <SourceTag>{source}</SourceTag>}</Label>}
        <PopoverAnchor asChild>
          <div className={"field phone-control" + (error ? " is-error" : "")}>
            <PopoverTrigger asChild>
              <button ref={trigger} type="button" className="phone-country" disabled={inputProps.disabled} aria-expanded={open} aria-haspopup="dialog" aria-controls={id + "-picker"}
                aria-label={accessibleLabel + " country: " + country.name + " " + country.code}
                onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); onOpenChange(true); } }}>
                <span aria-hidden="true">{flag(country.iso)}</span> {country.code}<Icon name="chevron" size={12} className="phone-caret" />
              </button>
            </PopoverTrigger>
            <input {...inputProps} ref={input} id={id} type="tel" name={name ? name + "_national" : undefined} autoComplete="tel-national" inputMode="tel" maxLength={22} required={required}
              placeholder={placeholder} value={national} aria-invalid={error ? true : undefined}
              aria-describedby={[inputProps["aria-describedby"], help ? id + "-help" : "", error ? id + "-error" : ""].filter(Boolean).join(" ") || undefined}
              onChange={event => {
                if (value === undefined) setNational(event.target.value);
                const next = strip(event.target.value);
                onChange?.({ country: country.iso, national: event.target.value, value: next ? country.code + next : "" });
              }} />
          </div>
        </PopoverAnchor>
        {help && <p className="field-help" id={id + "-help"}>{help}</p>}
        <p id={id + "-error"} className="field-error" aria-live="polite" hidden={!error}>{error}</p>
        <PopoverContent ref={picker} id={id + "-picker"} className="phone-picker" aria-label={accessibleLabel + " country code"} side="bottom" align="start" sideOffset={4.5} collisionPadding={12} onKeyDown={onPickerKey}
          onCloseAutoFocus={event => { if (picked.current) { event.preventDefault(); picked.current = false; input.current?.focus(); } else keepMovedFocus(event, picker.current); }}>
          <input type="search" className="phone-search" placeholder="Search country or code" aria-label="Search country or calling code" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} />
          <div className="phone-country-list" ref={list}>
            {matches.map(item => (
              <button key={item.iso} type="button" className="phone-country-option" aria-label={item.name + " " + item.code} aria-pressed={item.iso === country.iso} onClick={() => pick(item)}>
                <span>{flag(item.iso) + "  " + item.name}</span><strong>{item.code}</strong>
              </button>
            ))}
            {!matches.length && <p className="phone-empty">No countries found. Try a country name or calling code.</p>}
          </div>
        </PopoverContent>
        {name && <input type="hidden" name={name} value={fullValue} />}
      </div>
    </Popover>
  );
}

/** Compatibility name used by the portal. Accepts the same props as PhoneField. */
export const PhoneInput = PhoneField;
