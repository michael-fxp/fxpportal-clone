"use client";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";
import { copyText, type CopyKind } from "./copy-kind";

// The pure helpers live in copy-kind.ts so server components can call them; re-exported here for existing imports.
export { copyText, copyKindFor, type CopyKind } from "./copy-kind";

/**
 * The copy feedback of every copy control (issue #675 shares it with a labelled button): `copy()` writes the value to the clipboard, then `state` is "done" or "failed" for 2 seconds and "" again.
 */
export function useCopy(value: string, kind: CopyKind = "text") {
  const [state, setState] = useState<"" | "done" | "failed">("");
  useEffect(() => { if (!state) return; const timer = setTimeout(() => setState(""), 2000); return () => clearTimeout(timer); }, [state]);
  const copy = () => { void navigator.clipboard.writeText(copyText(value, kind)).then(() => setState("done"), () => setState("failed")); };
  return { state, copy };
}

/**
 * A button that copies one value (issue #171): every IBAN, account number, amount, reference and Revolut tag on a player screen has its own. 44px square, so it is easy to tap.
 * It shows a check for 2 seconds, or says it could not copy; the accessible name says what it copies ("Copy IBAN").
 */
export function CopyButton({ value, label, kind = "text", className }: { value: string; /** What is copied, in words: "IBAN", "Payment reference". */ label: string; kind?: CopyKind; className?: string }) {
  const { state, copy } = useCopy(value, kind);
  const name = state === "done" ? `${label} copied` : state === "failed" ? `Could not copy ${label}` : `Copy ${label}`;
  return (
    <button type="button" className={cx("ds-copy", className)} aria-label={name} title={name} data-copied={state || undefined}
      onClick={copy}>
      <Icon name={state === "done" ? "check" : "copy"} size={18} />
      <span className="sr-only" aria-live="polite">{state === "done" ? `${label} copied` : state === "failed" ? `Could not copy ${label}` : ""}</span>
    </button>
  );
}

/** A value with its copy button beside it: the shared block for bank details, amounts and references (issue #171). */
export function CopyValue({ value, label, kind = "text", className, children }: { value: string; label: string; kind?: CopyKind; className?: string; /** Shown in place of `value`. */ children?: React.ReactNode }) {
  return <span className={cx("ds-copy-value", className)}><span className="ds-copy-value__text fxp-figure">{children ?? value}</span><CopyButton value={value} label={label} kind={kind} /></span>;
}
