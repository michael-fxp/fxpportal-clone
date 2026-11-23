"use client";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

/**
 * What a copy puts on the clipboard (issue #171). `iban` and `account` drop the spaces a bank app rejects; `amount` keeps only the figure ("€2,630.00" to "2630.00");
 * `text` copies the value as shown (a reference or a Revolut tag).
 */
export type CopyKind = "text" | "iban" | "account" | "amount";
export function copyText(value: string, kind: CopyKind = "text"): string {
  const trimmed = value.trim();
  if (kind === "iban" || kind === "account") return trimmed.replace(/\s+/g, "");
  if (kind === "amount") return trimmed.replace(/[^\d.,-]/g, "").replace(/,(?=\d{3}(\D|$))/g, "");
  return trimmed;
}
/** The copy kind for a bank detail's label: IBAN, an account or sort number, or plain text (a reference, BIC or Revolut tag). */
export function copyKindFor(label: string): CopyKind {
  if (/iban/i.test(label)) return "iban";
  if (/account (number|no)|sort code|routing|bsb/i.test(label)) return "account";
  return "text";
}

/**
 * A button that copies one value (issue #171): every IBAN, account number, amount, reference and Revolut tag on a player screen has its own. 44px square, so it is easy to tap.
 * It shows a check for 2 seconds, or says it could not copy; the accessible name says what it copies ("Copy IBAN").
 */
export function CopyButton({ value, label, kind = "text", className }: { value: string; /** What is copied, in words: "IBAN", "Payment reference". */ label: string; kind?: CopyKind; className?: string }) {
  const [state, setState] = useState<"" | "done" | "failed">("");
  useEffect(() => { if (!state) return; const timer = setTimeout(() => setState(""), 2000); return () => clearTimeout(timer); }, [state]);
  const name = state === "done" ? `${label} copied` : state === "failed" ? `Could not copy ${label}` : `Copy ${label}`;
  return (
    <button type="button" className={cx("ds-copy", className)} aria-label={name} title={name} data-copied={state || undefined}
      onClick={() => { void navigator.clipboard.writeText(copyText(value, kind)).then(() => setState("done"), () => setState("failed")); }}>
      <Icon name={state === "done" ? "check" : "copy"} size={18} />
      <span className="sr-only" aria-live="polite">{state === "done" ? `${label} copied` : state === "failed" ? `Could not copy ${label}` : ""}</span>
    </button>
  );
}

/** A value with its copy button beside it: the shared block for bank details, amounts and references (issue #171). */
export function CopyValue({ value, label, kind = "text", className, children }: { value: string; label: string; kind?: CopyKind; className?: string; /** Shown in place of `value`. */ children?: React.ReactNode }) {
  return <span className={cx("ds-copy-value", className)}><span className="ds-copy-value__text fxp-figure">{children ?? value}</span><CopyButton value={value} label={label} kind={kind} /></span>;
}
