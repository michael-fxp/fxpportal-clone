/**
 * Issue #501 (epic #500, owner decision 1 of 9 Dec 2026): a migrated player's balance from three GHL contact fields, pure and client-safe.
 * - total price: "FXP Total Price"; paid so far: "Total Amount Paid" (`contact.total_amount_paid`, MONETORY); next due date: "FXP Next Due Date".
 * - Amounts are EUR (the price book currency), kept in minor units. A value that does not parse counts as empty (build-note decision 4).
 * - The snapshot (`player_contacts.list_json`) keeps the parsed values as `balance`; the import, the sync and Refresh write it through `mapPlayer`.
 * - Build-note decision 2: the GHL fields decide when the total is above 0; else the old-flow ledger; else `unknown` (treated as paid, shown to staff as "Balance unknown").
 *   An empty paid so far with a total counts as nothing paid yet.
 */

/** As stored in the snapshot: null is empty (or a value that did not parse). `dueOn` is YYYY-MM-DD. */
export type GhlBalance = { totalMinor: number | null; paidMinor: number | null; dueOn: string | null };
export const EMPTY_BALANCE: GhlBalance = { totalMinor: null, paidMinor: null, dueOn: null };

const blank = (value: unknown) => value === null || value === undefined || (Array.isArray(value) ? !value.length : !String(value).trim());
const first = (value: unknown) => (Array.isArray(value) ? value[0] : value);

/**
 * A EUR amount in minor units, null when empty, or "invalid". Accepts numbers and text such as "1000", "1,000.50", "1.000,50", "€ 2,000" or "2000 EUR".
 * A separator followed by exactly 3 digits is a thousands separator; one followed by 1 or 2 digits is the decimal point. Negative amounts are invalid.
 */
export function parseEuroMinor(raw: unknown): number | null | "invalid" {
  const value = first(raw);
  if (blank(value)) return null;
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : "invalid";
  const text = String(value).trim().replace(/€|eur(?:os?)?/gi, "").replace(/[\s ']/g, "");
  if (!/^\d[\d.,]*$/.test(text)) return "invalid";
  const lastSep = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  let whole = text, cents = "";
  if (lastSep >= 0) {
    const tail = text.slice(lastSep + 1);
    if (tail.length === 1 || tail.length === 2) { whole = text.slice(0, lastSep); cents = tail; }
    else if (tail.length !== 3) return "invalid";
  }
  if (!/^\d{1,3}([.,]\d{3})*$|^\d+$/.test(whole)) return "invalid";
  const units = Number(whole.replace(/[.,]/g, ""));
  return Number.isSafeInteger(units) ? units * 100 + Number(cents.padEnd(2, "0") || 0) : "invalid";
}

/** A due date as YYYY-MM-DD, null when empty, or "invalid". GHL sends DATE fields as epoch milliseconds or ISO text; other text Date can read is accepted (UTC). */
export function parseDueOn(raw: unknown): string | null | "invalid" {
  const value = first(raw);
  if (blank(value)) return null;
  const asNumber = typeof value === "number" ? value : /^\d{10,}$/.test(String(value).trim()) ? Number(String(value).trim()) : NaN;
  const iso = typeof value === "string" ? /^(\d{4}-\d{2}-\d{2})/.exec(value.trim())?.[1] : undefined;
  if (iso) return Number.isNaN(new Date(`${iso}T00:00:00Z`).getTime()) ? "invalid" : iso;
  const date = Number.isFinite(asNumber) ? new Date(asNumber) : new Date(String(value).trim());
  return Number.isNaN(date.getTime()) ? "invalid" : date.toISOString().slice(0, 10);
}

/** The three raw values as the snapshot keeps them. `invalid` names the fields that did not parse (the caller logs an event name only). */
export function ghlBalance(raw: { total: unknown; paid: unknown; due: unknown }): GhlBalance & { invalid: ("total" | "paid" | "due")[] } {
  const total = parseEuroMinor(raw.total), paid = parseEuroMinor(raw.paid), due = parseDueOn(raw.due);
  const invalid = ([["total", total], ["paid", paid], ["due", due]] as const).filter(([, value]) => value === "invalid").map(([name]) => name);
  return { totalMinor: total === "invalid" ? null : total, paidMinor: paid === "invalid" ? null : paid, dueOn: due === "invalid" ? null : due, invalid };
}

/** A stored snapshot value back to a balance (an older snapshot has none: empty). */
export function storedBalance(value: unknown): GhlBalance {
  if (!value || typeof value !== "object") return EMPTY_BALANCE;
  const v = value as Partial<Record<keyof GhlBalance, unknown>>;
  const minor = (x: unknown) => (typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : null);
  return { totalMinor: minor(v.totalMinor), paidMinor: minor(v.paidMinor), dueOn: typeof v.dueOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.dueOn) ? v.dueOn : null };
}

/** The balance's state: `owing` above 0 locks Apply and club outreach. Null when the total is empty or 0 (unknown: the ledger, else treated as paid). */
export type GhlBalanceState = { state: "clear" | "partial" | "unpaid"; totalMinor: number; paidMinor: number; owingMinor: number; dueOn: string | null };
export function ghlBalanceState(balance: GhlBalance): GhlBalanceState | null {
  if (!balance.totalMinor || balance.totalMinor <= 0) return null;
  const paid = balance.paidMinor ?? 0, owing = Math.max(0, balance.totalMinor - paid);
  return { state: owing === 0 ? "clear" : paid > 0 ? "partial" : "unpaid", totalMinor: balance.totalMinor, paidMinor: paid, owingMinor: owing, dueOn: owing ? balance.dueOn : null };
}

/** "€1,000" or "€1,000.50". */
export function euroText(minor: number): string {
  const cents = minor % 100;
  return `€${(minor / 100).toLocaleString("en", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })}`;
}
/** "31 Dec 2026" (UTC: a calendar date). */
export function dueText(on: string): string {
  const date = new Date(`${on}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? on : new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(date);
}

/* ---------- Words ---------- */
export const BALANCE_UNKNOWN = "Balance unknown";
export const BALANCE_PAID = "Paid in full";
/** The player's line on Apply, Home and in the 409: "Balance of €1,000 due by 31 Dec 2026. Message the team or pay to unlock." */
export function balanceDueMessage(owingMinor: number, dueOn: string | null): string {
  return `Balance of ${euroText(owingMinor)} ${dueOn ? `due by ${dueText(dueOn)}` : "due"}. Message the team or pay to unlock.`;
}
/** The staff line: "€1,000 owing (€1,000 of €2,000 paid)". */
export const staffOwingLine = (state: GhlBalanceState) => `${euroText(state.owingMinor)} owing (${euroText(state.paidMinor)} of ${euroText(state.totalMinor)} paid)`;
/** Sent to club refused (409) while money is owing. */
export function clubOutreachRefusal(owingMinor: number, dueOn: string | null): string {
  return `Club outreach is locked: the player has a balance of ${euroText(owingMinor)} owing${dueOn ? `, due by ${dueText(dueOn)}` : ""}. Move the request to Sent to club once it is paid in full.`;
}
