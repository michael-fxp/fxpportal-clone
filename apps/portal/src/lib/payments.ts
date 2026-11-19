import { withSign } from "./payment-plan";
import { CURRENCY_VALUES, amountOk, dateOk, normalizeAmount } from "./onboarding";
import type { OnboardingAnswers } from "./onboarding";

/**
 * Payments ledger rules (plan 0037). Pure: no database, no clock (today is passed in), shared by the API, the backfill and the page.
 * Money is an integer count of minor units (2 decimals for every currency, no rounding anywhere: the Split balance is a subtraction).
 * Every movement is one entry of two lines, a debit and a credit of the same amount; the figures are sums of those lines, never typed in.
 */

export const ACCOUNTS = ["sales", "receivable", "unverified_receipts", "bank"] as const;
export type Account = typeof ACCOUNTS[number];
export const ENTRY_TYPES = ["price", "payment_reported", "payment_verified", "reversal"] as const;
export type EntryType = typeof ENTRY_TYPES[number];
export type BaseEntryType = Exclude<EntryType, "reversal">;
export type Side = "debit" | "credit";
export type Posting = { debit: Account; credit: Account };

/** Debit and credit account of each entry type. A reversal posts the same entry with the sides swapped. */
export const POSTINGS: Record<BaseEntryType, Posting> = {
  price: { debit: "receivable", credit: "sales" },
  payment_reported: { debit: "unverified_receipts", credit: "receivable" },
  payment_verified: { debit: "bank", credit: "unverified_receipts" },
};
export function postingsFor(type: EntryType, reverses?: BaseEntryType): Posting {
  if (type !== "reversal") return POSTINGS[type];
  if (!reverses) throw new Error("A reversal names the entry type it reverses.");
  return { debit: POSTINGS[reverses].credit, credit: POSTINGS[reverses].debit };
}

export const SPLIT_GAP_DAYS = 28, MAX_INSTALLMENTS = 12, NOTE_MAX = 1000;
/** Only a pending or approved registration takes new payments (not changes requested, rejected or replaced). */
export const PAYABLE_STATUSES = ["pending_review", "approved"] as const;
/** The price can be corrected by an admin only before the decision: pending or changes requested (plan 0049). After approval it is fixed. */
export const PRICE_EDIT_STATUSES = ["pending_review", "changes_requested"] as const;
/** The key of the price entry a price edit posts. It names the edit's reversal, which is how the history pairs the two ("Price corrected") and why a key never repeats. */
export const PRICE_EDIT_PREFIX = "price-edit:";
export const priceEditKey = (reversalEntryId: string) => `${PRICE_EDIT_PREFIX}${reversalEntryId}`;
/**
 * Plan 0079, 6 Nov 2026. The amount paid on the form of a new registration is reported and verified in one batch: `open-paid:<submission>` and `open-verified:<submission>`, the verification under
 * `FORM_ACTOR`, because no person checked it. Older opening entries have no such verification and stay Provisional. A receipt upload posts the unpaid balance once as `link-paid:<link>` under `LINK_ACTOR`, because no account
 * made it: it stays Provisional until an admin verifies it.
 */
export const OPEN_PAID_PREFIX = "open-paid:", OPEN_VERIFIED_PREFIX = "open-verified:", LINK_PAID_PREFIX = "link-paid:";
export const FORM_ACTOR = "system:onboarding-form", LINK_ACTOR = "system:payment-link";
export const FORM_VERIFIED_NOTE = "The amount paid on the form counts as verified.";

/** "1200.50" or "1,200.50" to 120050. Undefined unless it is an amount above zero with at most two decimals. */
export function parseMinor(text: string): number | undefined {
  if (!amountOk(text)) return undefined;
  const [whole, fraction = ""] = normalizeAmount(text).split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** 120050 and "USD" to "$1,200.50"; whole amounts have no decimals ("$1,200"). Every money value shows its currency symbol (`withSign`). */
export function formatMinor(minor: number, currency: string): string {
  const cents = minor % 100, whole = Math.floor(minor / 100).toLocaleString("en");
  return currency ? withSign(minor / 100, currency) : `${whole}.${String(cents).padStart(2, "0")}`;
}
/** Back to the plain decimal the form and the amount field use ("1200.5" is "1200.50"). */
export const minorToDecimal = (minor: number) => `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
/** A calendar date (date paid, due date) in the viewer's locale. UTC, because the date has no time of day that a zone could shift. */
export const dayText = (date: string) => new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });

const DAY_MS = 86_400_000;
/** Calendar-date arithmetic on YYYY-MM-DD: UTC date math with no time of day, so no daylight saving or zone can shift the result. */
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** Today's calendar date in `zone` (the business time zone) for the instant `now`. */
export function businessToday(zone: string, now = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(now));
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** One stored line of the ledger. */
export type LedgerLine = {
  entryId: string; side: Side; account: Account; amountMinor: number; currency: string; entryType: EntryType; relatedEntryId: string | null;
  paidOn: string | null; note: string | null; actorUserId: string; createdAt: string; entryKey: string | null;
};
/** Both lines of an entry joined. */
export type LedgerEntry = Omit<LedgerLine, "side" | "account" | "entryType"> & { type: EntryType; debit: Account; credit: Account };

/** The entries of a ledger, in the order they were posted. An entry missing a line is left out (the ledger check query reports those). */
export function entriesOf(lines: readonly LedgerLine[]): LedgerEntry[] {
  const byEntry = new Map<string, { debit?: LedgerLine; credit?: LedgerLine }>();
  for (const line of lines) byEntry.set(line.entryId, { ...byEntry.get(line.entryId), [line.side]: line });
  return [...byEntry.values()].flatMap(pair => {
    if (!pair.debit || !pair.credit) return [];
    const { debit, credit } = pair;
    return [{
      entryId: debit.entryId, type: debit.entryType, amountMinor: debit.amountMinor, currency: debit.currency, relatedEntryId: debit.relatedEntryId, paidOn: debit.paidOn,
      note: debit.note, actorUserId: debit.actorUserId, createdAt: debit.createdAt, entryKey: debit.entryKey, debit: debit.account, credit: credit.account,
    }];
  });
}

/** The price entry that still counts: the latest one that no reversal names (a price edit reverses the old one and posts a new one). Undefined when there is none. */
export function livePriceEntry(lines: readonly LedgerLine[]): LedgerEntry | undefined {
  const entries = entriesOf(lines), reversed = new Set(entries.filter(entry => entry.type === "reversal").map(entry => entry.relatedEntryId));
  return entries.filter(entry => entry.type === "price" && !reversed.has(entry.entryId)).pop();
}

/** Debits minus credits per account. */
export function balances(lines: readonly LedgerLine[]): Record<Account, number> {
  const result: Record<Account, number> = { sales: 0, receivable: 0, unverified_receipts: 0, bank: 0 };
  for (const line of lines) result[line.account] += line.side === "debit" ? line.amountMinor : -line.amountMinor;
  return result;
}

export type Summary = {
  currency: string;
  /** Total Program Price: credits on sales, net of reversals. */
  priceMinor: number;
  /** Total Verified Payments: the balance of bank. */
  verifiedMinor: number;
  /** Reported by a closer, not yet verified: the balance of unverified receipts. */
  provisionalMinor: number;
  /** Verified plus provisional. */
  reportedMinor: number;
  /** Remaining Balance: price minus verified, never below zero. Reported payments do not reduce it. */
  remainingMinor: number;
  /** Price not covered by any reported payment yet: the most a new payment can be. */
  unreportedMinor: number;
};
export function summarize(lines: readonly LedgerLine[]): Summary {
  const balance = balances(lines);
  const priceMinor = Math.max(0, -balance.sales), verifiedMinor = Math.max(0, balance.bank), provisionalMinor = Math.max(0, balance.unverified_receipts);
  return {
    currency: lines[0]?.currency ?? "", priceMinor, verifiedMinor, provisionalMinor, reportedMinor: verifiedMinor + provisionalMinor,
    remainingMinor: Math.max(0, priceMinor - verifiedMinor), unreportedMinor: Math.max(0, balance.receivable),
  };
}

export type PaymentState = "provisional" | "verified" | "reversed";
export type HistoryKind = "payment" | "verification" | "reversal";
export type HistoryRow = {
  entryId: string; kind: HistoryKind; amountMinor: number; currency: string; paidOn: string | null; note: string | null; actorUserId: string;
  createdAt: string; state: PaymentState; relatedEntryId: string | null; entryKey: string | null;
};
const KIND: Partial<Record<EntryType, HistoryKind>> = { payment_reported: "payment", payment_verified: "verification", reversal: "reversal" };
const REVERSED_KIND: Partial<Record<EntryType, ReversedKind>> = { payment_reported: "payment", payment_verified: "verification", price: "price" };

/** Every movement except the price, oldest first. A payment is provisional until verified, and reversed once a reversal names it. */
export function historyOf(lines: readonly LedgerLine[]): HistoryRow[] {
  const entries = entriesOf(lines);
  const reversed = new Set(entries.filter(entry => entry.type === "reversal").map(entry => entry.relatedEntryId));
  const verifiedBy = new Map(entries.filter(entry => entry.type === "payment_verified").map(entry => [entry.relatedEntryId, entry.entryId] as const));
  return entries.flatMap(entry => {
    const kind = KIND[entry.type];
    if (!kind) return [];
    const liveVerification = verifiedBy.get(entry.entryId);
    const state: PaymentState = kind === "reversal" || reversed.has(entry.entryId) ? "reversed" : kind === "verification" || (liveVerification && !reversed.has(liveVerification)) ? "verified" : "provisional";
    return [{ entryId: entry.entryId, kind, amountMinor: entry.amountMinor, currency: entry.currency, paidOn: entry.paidOn, note: entry.note, actorUserId: entry.actorUserId, createdAt: entry.createdAt, state, relatedEntryId: entry.relatedEntryId, entryKey: entry.entryKey }];
  });
}
/** The payments (reported entries) that still count: not reversed. */
export const livePayments = (history: readonly HistoryRow[]) => history.filter(row => row.kind === "payment" && row.state !== "reversed");

/** The entries posted by a receipt upload that still count and wait for an admin. */
const waitingLinkPayments = (history: readonly HistoryRow[]) => livePayments(history).filter(row => row.state === "provisional" && row.entryKey?.startsWith(LINK_PAID_PREFIX));

/** What a receipt upload posts: the price minus every live reported payment, so an older provisional amount is not counted twice. Zero with no price, nothing left to pay, or a link entry still waiting for an admin. */
export function linkEntryMinor(lines: readonly LedgerLine[]): number {
  const summary = summarize(lines);
  return summary.priceMinor <= 0 || waitingLinkPayments(historyOf(lines)).length > 0 ? 0 : summary.unreportedMinor;
}

/**
 * The money on the player's page, or null when the ledger holds no price. A link entry that waits for an admin does not count as paid yet, so a replacement upload shows the balance the first upload reported.
 * In every other case the remaining balance is exactly what `linkEntryMinor` would post.
 */
export function payFigures(lines: readonly LedgerLine[]): { currency: string; priceMinor: number; paidMinor: number; remainingMinor: number } | null {
  const summary = summarize(lines);
  if (summary.priceMinor <= 0) return null;
  const paidMinor = summary.reportedMinor - waitingLinkPayments(historyOf(lines)).reduce((sum, row) => sum + row.amountMinor, 0);
  return { currency: summary.currency, priceMinor: summary.priceMinor, paidMinor, remainingMinor: Math.max(0, summary.priceMinor - paidMinor) };
}

/** One scheduled payment after the up-front one. */
export type Installment = { seq: number; dueDate: string; amountMinor: number };
export type InstallmentRow = Installment & { revision: number; requiresApproval: boolean; approvedAt: string | null };
export type Schedule = { effective: Installment[]; effectiveRevision: number | null; pending: { revision: number; installments: Installment[] } | null; latestRevision: number };

/** The effective schedule is the highest revision that needs no approval or has it; a newer revision still waiting is pending and changes nothing. */
export function scheduleOf(rows: readonly InstallmentRow[]): Schedule {
  const revisions = [...new Set(rows.map(row => row.revision))].sort((a, b) => b - a);
  const items = (revision: number) => rows.filter(row => row.revision === revision).map(({ seq, dueDate, amountMinor }) => ({ seq, dueDate, amountMinor })).sort((a, b) => a.seq - b.seq);
  const approved = (revision: number) => rows.filter(row => row.revision === revision).every(row => !row.requiresApproval || row.approvedAt !== null);
  const effectiveRevision = revisions.find(approved) ?? null;
  const newest = revisions[0];
  return {
    effective: effectiveRevision === null ? [] : items(effectiveRevision), effectiveRevision, latestRevision: newest ?? 0,
    pending: newest !== undefined && newest !== effectiveRevision ? { revision: newest, installments: items(newest) } : null,
  };
}

export type PaymentStatus = "Fully Paid" | "Overdue" | "Partially Paid" | "Unverified";
export type CoveredInstallment = Installment & { covered: boolean; overdue: boolean };

/**
 * Up-front amount (price minus the installments) and which installments the verified money covers, in due-date order.
 * An installment is covered when verified >= up-front + the installments due on or before it.
 */
export function coverage(installments: readonly Installment[], priceMinor: number, verifiedMinor: number, today: string): { upfrontMinor: number; items: CoveredInstallment[] } {
  const sorted = [...installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.seq - b.seq);
  const upfrontMinor = Math.max(0, priceMinor - sorted.reduce((sum, item) => sum + item.amountMinor, 0));
  let owed = upfrontMinor;
  const items = sorted.map(item => { owed += item.amountMinor; const covered = verifiedMinor >= owed; return { ...item, covered, overdue: !covered && item.dueDate < today }; });
  return { upfrontMinor, items };
}

/**
 * Payment Status, first match wins: Fully Paid (price known and verified >= price), Overdue (an effective installment is uncovered and
 * due before today), Partially Paid (0 < verified < price), else Unverified. Full has no installments so it is never Overdue, and a pending
 * Custom schedule is not part of `installments`. A payment due today is not overdue until tomorrow.
 */
export function paymentStatus(input: { priceMinor: number; verifiedMinor: number; installments: readonly Installment[]; today: string }): { status: PaymentStatus; nextDue: Installment | null; upfrontMinor: number; items: CoveredInstallment[] } {
  const { upfrontMinor, items } = coverage(input.installments, input.priceMinor, input.verifiedMinor, input.today);
  const nextDue = items.find(item => !item.covered) ?? null;
  const status: PaymentStatus = input.priceMinor > 0 && input.verifiedMinor >= input.priceMinor ? "Fully Paid"
    : items.some(item => item.overdue) ? "Overdue"
    : input.verifiedMinor > 0 && input.verifiedMinor < input.priceMinor ? "Partially Paid" : "Unverified";
  return { status, nextDue: nextDue && { seq: nextDue.seq, dueDate: nextDue.dueDate, amountMinor: nextDue.amountMinor }, upfrontMinor, items };
}

/**
 * Split: the second payment is the price minus the first payment, due 28 calendar days after the first payment's date.
 * The first payment is the earliest paid_on among `payments` (ties: the order given). `from` is its index. Null when there is none or it covers the price.
 */
export function splitInstallment(priceMinor: number, payments: readonly { amountMinor: number; paidOn: string | null }[]): { installment: Installment; from: number } | null {
  let first = -1;
  payments.forEach((payment, index) => { if (payment.paidOn && (first < 0 || payment.paidOn < (payments[first].paidOn ?? ""))) first = index; });
  if (first < 0) return null;
  const rest = priceMinor - payments[first].amountMinor;
  return rest > 0 ? { installment: { seq: 1, dueDate: addDays(payments[first].paidOn!, SPLIT_GAP_DAYS), amountMinor: rest }, from: first } : null;
}

/** A Custom schedule as typed: 1 to 12 rows with a real due date and an amount above zero, adding up to no more than the price. Sorted by due date. */
export function validateSchedule(input: readonly { dueDate: string; amount: string }[], priceMinor: number): { ok: true; installments: Installment[] } | { ok: false; error: string } {
  if (input.length < 1 || input.length > MAX_INSTALLMENTS) return { ok: false, error: `Enter between 1 and ${MAX_INSTALLMENTS} installments.` };
  const rows: { dueDate: string; amountMinor: number }[] = [];
  for (const row of input) {
    const amountMinor = parseMinor(row.amount);
    if (amountMinor === undefined) return { ok: false, error: "Enter each installment amount as a number above zero with up to two decimals." };
    if (!dateOk(row.dueDate)) return { ok: false, error: "Enter a real due date for each installment." };
    rows.push({ dueDate: row.dueDate, amountMinor });
  }
  if (priceMinor <= 0) return { ok: false, error: "The registration has no price yet." };
  if (rows.reduce((sum, row) => sum + row.amountMinor, 0) > priceMinor) return { ok: false, error: "The installments add up to more than the price." };
  rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return { ok: true, installments: rows.map((row, index) => ({ seq: index + 1, ...row })) };
}

/** What a new submission posts: the price, the amount the closer reports as paid, and for Split the second payment. Nothing when currency or price is missing. */
export type OpeningPlan = {
  price: { amountMinor: number; currency: string } | null;
  paid: { amountMinor: number; paidOn: string; note: string } | null;
};
export function openingPlan(answers: Pick<OnboardingAnswers, "currency" | "totalPrice" | "amountPaid" | "paymentDate" | "paymentNotes">, defaultPaidOn: string): OpeningPlan {
  const priceMinor = parseMinor(answers.totalPrice);
  if (!CURRENCY_VALUES.includes(answers.currency as never) || priceMinor === undefined) return { price: null, paid: null };
  const paidMinor = parseMinor(answers.amountPaid);
  return {
    price: { amountMinor: priceMinor, currency: answers.currency },
    paid: paidMinor === undefined ? null : { amountMinor: paidMinor, paidOn: answers.paymentDate && dateOk(answers.paymentDate) ? answers.paymentDate : defaultPaidOn, note: answers.paymentNotes.slice(0, NOTE_MAX) },
  };
}

/** The payments API shape, shared by the route and the page. */
export type ReversedKind = "payment" | "verification" | "price";
export type PaymentRowView = {
  /** `price_change` is a price edit (plan 0049): the reversal of the old price and the new price entry shown as one row, `amountMinor` the new price. */
  entryId: string; kind: HistoryKind | "price_change"; amountMinor: number; previousMinor?: number; paidOn: string | null; createdAt: string; note: string; state: PaymentState; enteredBy: string;
  canVerify: boolean; canReverse: boolean;
  /** `form`: the amount on a new registration's form and its automatic verification. `link`: the balance a receipt upload reported. Other entries have no source (plan 0079). */
  source?: "form" | "link";
  /** On a `reversal`: what it reverses (plan 0079). Reversing a verified payment posts two reversals, and a correction reverses the old price. */
  reverses?: ReversedKind;
};
export type PaymentsDetail = {
  currency: string; plan: string; today: string; summary: Summary; status: PaymentStatus; nextDue: Installment | null;
  entries: PaymentRowView[];
  /** Each receipt the player uploaded through a payment link, oldest first (plan 0079). The time only: no token, hash or link id. `entered` says a live money entry stands for this upload. */
  uploads: { at: string; entered?: true }[];
  schedule: { upfrontMinor: number; items: CoveredInstallment[]; pending: { revision: number; installments: Installment[] } | null };
  can: { add: "yes" | "covered" | "no"; maxMinor: number; approve: boolean; propose: boolean; admin: boolean; editPrice: boolean };
};

/** The ledger as one viewer may see and act on it. `own` is true when the viewer submitted the registration. */
export function paymentsDetail(input: {
  lines: readonly LedgerLine[]; installments: readonly InstallmentRow[]; plan: string; submissionStatus: string; replaced: boolean; own: boolean; admin: boolean;
  today: string; names: Readonly<Record<string, string>>; uploads?: readonly { at: string }[];
}): PaymentsDetail {
  const summary = summarize(input.lines), history = historyOf(input.lines), schedule = scheduleOf(input.installments);
  const result = paymentStatus({ priceMinor: summary.priceMinor, verifiedMinor: summary.verifiedMinor, installments: schedule.effective, today: input.today });
  const may = input.admin || input.own, payable = (PAYABLE_STATUSES as readonly string[]).includes(input.submissionStatus) && !input.replaced && summary.priceMinor > 0 && may;
  const nameOf = (id: string) => input.names[id] ?? (id === LINK_ACTOR ? "Player" : id.startsWith("system") ? "System" : "Removed account");
  // A price edit is a reversal of the old price plus a price entry keyed by that reversal; a reversal without one (a correction) stays a plain reversal.
  const entries = entriesOf(input.lines), priceIds = new Set(entries.filter(entry => entry.type === "price").map(entry => entry.entryId));
  const edits = new Map(entries.flatMap(entry => entry.type === "price" && entry.entryKey?.startsWith(PRICE_EDIT_PREFIX) ? [[entry.entryKey.slice(PRICE_EDIT_PREFIX.length), entry] as const] : []));
  const reversedKind = new Map(entries.flatMap(entry => { const kind = REVERSED_KIND[entry.type]; return kind ? [[entry.entryId, kind] as const] : []; }));
  const fromForm = new Set(history.filter(row => row.entryKey?.startsWith(OPEN_VERIFIED_PREFIX)).flatMap(row => [row.entryId, row.relatedEntryId]));
  const linked = new Set(livePayments(history).filter(row => row.entryKey?.startsWith(LINK_PAID_PREFIX)).map(row => row.createdAt));
  return {
    currency: summary.currency, plan: input.plan, today: input.today, summary, status: result.status, nextDue: result.nextDue,
    entries: history.map(row => {
      const edit = row.kind === "reversal" && row.relatedEntryId && priceIds.has(row.relatedEntryId) ? edits.get(row.entryId) : undefined;
      const reverses = row.kind === "reversal" && !edit && row.relatedEntryId ? reversedKind.get(row.relatedEntryId) : undefined;
      const source = row.kind === "reversal" ? undefined : row.entryKey?.startsWith(LINK_PAID_PREFIX) ? "link" as const : fromForm.has(row.entryId) ? "form" as const : undefined;
      return {
        entryId: row.entryId, kind: edit ? "price_change" as const : row.kind, amountMinor: edit ? edit.amountMinor : row.amountMinor, ...(edit ? { previousMinor: row.amountMinor } : {}),
        paidOn: row.paidOn, createdAt: row.createdAt, note: row.note ?? "", state: row.state, enteredBy: nameOf(row.actorUserId),
        canVerify: row.kind === "payment" && row.state === "provisional" && input.admin,
        canReverse: row.kind === "payment" && row.state !== "reversed" && may && (input.admin || row.state === "provisional"),
        ...(source ? { source } : {}), ...(reverses ? { reverses } : {}),
      };
    }),
    uploads: (input.uploads ?? []).map(upload => ({ at: upload.at, ...(linked.has(upload.at) ? { entered: true as const } : {}) })),
    schedule: { upfrontMinor: result.upfrontMinor, items: result.items, pending: schedule.pending },
    can: {
      add: !payable || summary.verifiedMinor >= summary.priceMinor ? "no" : summary.unreportedMinor <= 0 ? "covered" : "yes", maxMinor: summary.unreportedMinor,
      approve: input.admin && schedule.pending !== null, propose: payable && input.plan === "custom", admin: input.admin,
      editPrice: input.admin && !input.replaced && (PRICE_EDIT_STATUSES as readonly string[]).includes(input.submissionStatus) && summary.priceMinor > 0,
    },
  };
}
