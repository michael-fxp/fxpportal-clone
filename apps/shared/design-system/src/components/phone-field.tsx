"use client";
import type { InputHTMLAttributes, KeyboardEvent } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { phoneCountries } from "../data/phone-countries";
import type { PhoneCountry } from "../data/phone-countries";

const flag = (iso: string) => String.fromCodePoint(...[...iso.toUpperCase()].map(letter => 127397 + letter.charCodeAt(0)));
const preferred = ["ph", "us", "ca"];
const strip = (value: string) => value.replace(/[\s().-]/g, "");
const find = (iso: string | undefined) => phoneCountries.find(country => country.iso === (iso || "").toLowerCase());

/** Returns an error message, or "" when the national number is acceptable for the country. */
export function validatePhone(countryIso: string, national: string, required = false): string {
  const country = find(countryIso) || phoneCountries[0], digits = strip(national);
  if (!digits) return required ? "Enter your WhatsApp number." : "";
  if (!/^\d+$/.test(digits)) return "Enter digits only, without the country code.";
  if (["us", "ca", "ph"].includes(country.iso) && digits.length !== 10) return "Enter a 10-digit number without the country code.";
  if (!/^\+[1-9]\d{6,14}$/.test(country.code + digits)) return "Enter a valid number without the country code.";
  return "";
}

export type PhoneFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "name" | "onChange" | "value" | "defaultValue"> & {
  /** Base name. The full +country number posts under `name`; the national part under `name_national`. */
  name?: string;
  /** Visible label. Omit it when a FormField supplies the label. */
  label?: string;
  /** ISO 3166 alpha-2 code, any case. */
  defaultCountry?: string; country?: string;
  value?: string; defaultValue?: string;
  help?: string; error?: string;
  onCountryChange?: (iso: string) => void;
  onChange?: (event: { country: string; national: string; value: string }) => void;
};

/** National-number input with a searchable country-code picker (flags, arrow-key navigation). */
export function PhoneField({ name, label, defaultCountry = "us", country: countryProp, value, defaultValue = "", help = "Select your country, then enter your number without the country code.", error = "", onCountryChange, onChange, required = false, id: idProp, className, ...inputProps }: PhoneFieldProps) {
  const generated = useId(), id = idProp || "phone-" + generated.replaceAll(":", "");
  const [countryInner, setCountry] = useState<PhoneCountry>(find(defaultCountry) || phoneCountries[0]);
  const country = (countryProp && find(countryProp)) || countryInner;
  const [innerNational, setNational] = useState(defaultValue);
  const national = value ?? innerNational;
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), input = useRef<HTMLInputElement>(null), search = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();
    return [...phoneCountries]
      .sort((a, b) => { const ai = preferred.indexOf(a.iso), bi = preferred.indexOf(b.iso); return (ai < 0 ? 3 : ai) - (bi < 0 ? 3 : bi) || a.name.localeCompare(b.name); })
      .filter(item => (item.name + " " + item.iso + " " + item.code).toLowerCase().includes(text));
  }, [query]);
  const digits = strip(national), fullValue = digits ? country.code + digits : "";
  const accessibleLabel = label || inputProps["aria-label"] || "Phone number";

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const outside = (event: Event) => { if (root.current && !root.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => { if (open && list.current) list.current.scrollTop = 0; }, [open, query]);

  function pick(next: PhoneCountry) {
    setCountry(next); onCountryChange?.(next.iso); setOpen(false); setQuery(""); input.current?.focus();
    onChange?.({ country: next.iso, national: digits, value: digits ? next.code + digits : "" });
  }
  function toggle() { setQuery(""); setOpen(!open); }
  function onPickerKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); return; }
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
    <div className={"phone-component" + (className ? " " + className : "")} ref={root}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setTimeout(() => { if (root.current && !root.current.contains(document.activeElement)) setOpen(false); }, 0); }}>
      {label && <label className="phone-label" htmlFor={id}>{label}{required ? " (required)" : ""}</label>}
      <div className={"field phone-control" + (error ? " is-error" : "")}>
        <button ref={trigger} type="button" className="phone-country" aria-expanded={open} aria-haspopup="dialog" aria-controls={id + "-picker"}
          aria-label={accessibleLabel + " country: " + country.name + " " + country.code} onClick={toggle}
          onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); if (!open) toggle(); else search.current?.focus(); } }}>
          <span aria-hidden="true">{flag(country.iso)}</span> {country.code}<span aria-hidden="true"> ▾</span>
        </button>
        <input {...inputProps} ref={input} id={id} type="tel" name={name ? name + "_national" : undefined} autoComplete="tel-national" inputMode="tel" maxLength={22} required={required}
          placeholder={placeholder} value={national} aria-invalid={error ? true : undefined}
          aria-describedby={[inputProps["aria-describedby"], help ? id + "-help" : "", error ? id + "-error" : ""].filter(Boolean).join(" ") || undefined}
          onChange={event => {
            if (value === undefined) setNational(event.target.value);
            const next = strip(event.target.value);
            onChange?.({ country: country.iso, national: event.target.value, value: next ? country.code + next : "" });
          }} />
      </div>
      {help && <p className="field-help" id={id + "-help"}>{help}</p>}
      <p id={id + "-error"} className="field-error" aria-live="polite" hidden={!error}>{error}</p>
      <div id={id + "-picker"} className="phone-picker" role="dialog" aria-label={accessibleLabel + " country code"} hidden={!open} onKeyDown={onPickerKey}>
        <input ref={search} type="search" className="phone-search" placeholder="Search country or code" aria-label="Search country or calling code" autoComplete="off" value={query} onChange={event => setQuery(event.target.value)} />
        <div className="phone-country-list" ref={list}>
          {matches.map(item => (
            <button key={item.iso} type="button" className="phone-country-option" aria-label={item.name + " " + item.code} aria-pressed={item.iso === country.iso} onClick={() => pick(item)}>
              <span>{flag(item.iso) + "  " + item.name}</span><strong>{item.code}</strong>
            </button>
          ))}
          {!matches.length && <p className="phone-empty">No countries found. Try a country name or calling code.</p>}
        </div>
      </div>
      {name && <input type="hidden" name={name} value={fullValue} />}
    </div>
  );
}

/** Compatibility name used by the portal. Accepts the same props as PhoneField. */
export const PhoneInput = PhoneField;
