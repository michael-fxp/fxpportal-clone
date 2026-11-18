"use client";
import type { FocusEvent } from "react";
import { useId } from "react";
import { Dropdown } from "./dropdown";
import { cx } from "./utils";

/** The narrow symbol for an ISO 4217 code ("$", "€", "₱"), or "" when the code is empty or unknown. */
export function currencySymbol(code: string | undefined): string {
  if (!code) return "";
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" }).formatToParts(0).find(part => part.type === "currency")?.value ?? code;
  } catch { return ""; }
}

/** A typed amount kept to digits and one decimal point with at most two decimals ("1,2a00.505" becomes "1200.50"). */
export function cleanAmount(raw: string): string {
  const [whole = "", ...rest] = raw.replace(/[^\d.]/g, "").split(".");
  return rest.length ? whole + "." + rest.join("").slice(0, 2) : whole;
}

const figure = (amount: number, symbol: string) => symbol + amount.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type MoneyInputProps = {
  id?: string; name?: string;
  /** The amount as typed, a plain decimal string such as "1200.00". */
  value: string;
  onChange: (value: string) => void;
  /** ISO 4217 code. It sets the symbol before the amount and the code in the currency button. */
  currency?: string;
  /** Codes offered by the currency button inside the field. Without them the code shows as plain text. */
  currencies?: readonly string[];
  onCurrencyChange?: (code: string) => void;
  /** Quick-add chips under the field, for example [10, 50, 100]. */
  quickAdd?: readonly number[];
  /** Shown as the range hint at the right of the chips ("$1.00 to $2,480.00"); chips never add past `max`. */
  min?: number; max?: number;
  placeholder?: string; maxLength?: number;
  required?: boolean; disabled?: boolean;
  "aria-describedby"?: string; "aria-invalid"?: boolean; "aria-label"?: string;
  className?: string;
};

/**
 * Amount entry with a large figure, a muted currency symbol, a currency button inside the field, optional quick-add chips and
 * a range hint. The value stays a plain decimal string, so the form saves exactly what it saved from a text input.
 */
export function MoneyInput({ id: idProp, name, value, onChange, currency = "", currencies, onCurrencyChange, quickAdd, min, max, placeholder = "0.00", maxLength = 16, required, disabled, className, ...aria }: MoneyInputProps) {
  const id = idProp || "money-" + useId().replaceAll(":", "");
  const symbol = currencySymbol(currency), rangeId = id + "-range";
  const range = min !== undefined && max !== undefined ? `${figure(min, symbol)} to ${figure(max, symbol)}` : max !== undefined ? `Up to ${figure(max, symbol)}` : "";
  const describedBy = [aria["aria-describedby"], range ? rangeId : ""].filter(Boolean).join(" ") || undefined;
  const add = (step: number) => {
    const next = (Number(value) || 0) + step;
    onChange((max !== undefined ? Math.min(next, max) : next).toFixed(2));
  };
  const tidy = (event: FocusEvent<HTMLInputElement>) => { const amount = Number(event.target.value); if (event.target.value && Number.isFinite(amount)) onChange(amount.toFixed(2)); };
  const chips = quickAdd?.length ? quickAdd : null;

  return (
    <div className={cx("ds-money", className)}>
      <div className={cx("field ds-money__control", aria["aria-invalid"] && "is-error")}>
        <span className="ds-money__amount">
          {symbol && <span className="ds-money__symbol" aria-hidden="true">{symbol}</span>}
          <input id={id} name={name} type="text" inputMode="decimal" autoComplete="off" spellCheck={false} className="ds-money__input"
            value={value} placeholder={placeholder} maxLength={maxLength} required={required} disabled={disabled}
            aria-label={aria["aria-label"]} aria-invalid={aria["aria-invalid"]} aria-describedby={describedBy}
            onChange={event => onChange(cleanAmount(event.target.value))} onBlur={tidy} />
        </span>
        {currencies?.length
          ? <Dropdown className="ds-money__currency" variant="ghost" size="sm" aria-label="Currency" placeholder="Currency" disabled={disabled}
              options={currencies} value={currency} onChange={code => onCurrencyChange?.(code)} />
          : currency && <span className="ds-money__code">{currency}</span>}
      </div>
      {(chips || range) && (
        <div className="ds-money__toolbar">
          {chips && (
            <div className="ds-money__chips" role="group" aria-label="Quick add">
              {chips.map(step => (
                <button key={step} type="button" className="ds-money__chip" disabled={disabled} aria-controls={id} aria-label={`Add ${symbol}${step.toLocaleString("en")}`} onClick={() => add(step)}>
                  +{symbol}{step.toLocaleString("en")}
                </button>
              ))}
            </div>
          )}
          {range && <span id={rangeId} className="ds-money__range">{range}</span>}
        </div>
      )}
    </div>
  );
}
