/**
 * Pure copy helpers (issue #171). No "use client" and no hooks, so server components such as BankDetailsList can call them:
 * a function exported from a "use client" module is a client reference on the server and throws when called there.
 */

/**
 * What a copy puts on the clipboard. `iban` and `account` drop the spaces a bank app rejects; `amount` keeps only the figure ("€2,630.00" to "2630.00");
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
