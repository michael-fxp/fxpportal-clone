import { FORM_ACTOR, FORM_VERIFIED_NOTE, LINK_ACTOR, LINK_PAID_PREFIX, OPEN_PAID_PREFIX, OPEN_VERIFIED_PREFIX, PRICE_EDIT_STATUSES, historyOf, linkEntryMinor, livePayments, livePriceEntry, openingPlan, postingsFor, scheduleOf, splitInstallment, summarize } from "@/lib/payments";
import type { BaseEntryType, EntryType, HistoryRow, Installment, InstallmentRow, LedgerLine, OpeningPlan, Side } from "@/lib/payments";
import type { OnboardingAnswers } from "@/lib/onboarding";

/**
 * The only writer of the payments ledger (plan 0037). `entryStatements` builds the two lines of an entry and `postEntries` runs them in one
 * `database.batch`, so debits equal credits. Each line is a conditional insert (INSERT ... SELECT ... WHERE guard): the credit line only goes in
 * when the debit line did, a payment only when the price leaves room for it, a verification or reversal only when the entry it names exists with
 * that amount and is not already settled, and a price edit (plan 0049: the reversal of the live price, then a new price entry that goes in only after it) only
 * while the submission is undecided and the new price differs from the old and covers the reported payments. A refused guard inserts nothing (zero changes); a unique index violation (a double verify or reverse,
 * a repeated entry key) rolls the whole batch back. Nothing here updates or deletes a ledger row; the one update in this file stamps an
 * installment approval once. The ledger check query (LEDGER_CHECK_SQL) must return no rows.
 */
export const LEDGER_CHECK_SQL = "SELECT entry_id FROM payments GROUP BY entry_id HAVING COUNT(*) <> 2 OR COUNT(DISTINCT side) <> 2 OR SUM(CASE side WHEN 'debit' THEN amount_minor ELSE -amount_minor END) <> 0";

/**
 * Read-only SQL fragments for a query on `onboarding_submissions s`: the ledger's currency, price and reported money (plan 0037), for screens that show them while the
 * ledger holds a price and fall back to the answers as typed otherwise. Sales is credited by the price, net of reversals, so a price edit (plan 0049) shows as the
 * new price; unverified receipts plus bank are the reported money, verified or not. A submission replaced by a correction had its lines reversed (price 0).
 */
export const LEDGER_CURRENCY = "(SELECT p.currency FROM payments p WHERE p.submission_id = s.id AND p.account = 'sales' LIMIT 1)";
export const LEDGER_PRICE = "(SELECT COALESCE(SUM(CASE p.side WHEN 'credit' THEN p.amount_minor ELSE -p.amount_minor END), 0) FROM payments p WHERE p.submission_id = s.id AND p.account = 'sales')";
/** The ledger price as a plain decimal ("1200.00") while it is above zero, else NULL: `COALESCE(LEDGER_TOTAL, <the answers>)` is the price a list shows. */
export const LEDGER_TOTAL = "(SELECT printf('%.2f', SUM(CASE p.side WHEN 'credit' THEN p.amount_minor ELSE -p.amount_minor END) / 100.0) FROM payments p WHERE p.submission_id = s.id AND p.account = 'sales' HAVING SUM(CASE p.side WHEN 'credit' THEN p.amount_minor ELSE -p.amount_minor END) > 0)";
export const LEDGER_REPORTED = "(SELECT COALESCE(SUM(CASE p.side WHEN 'debit' THEN p.amount_minor ELSE -p.amount_minor END), 0) FROM payments p WHERE p.submission_id = s.id AND p.account IN ('unverified_receipts', 'bank'))";

type Bind = string | number | null;
/** One entry to post. A verification or reversal names the entry it acts on (`relatedEntryId`) and a reversal also its type (`reverses`); the amount must be the stored one. */
export type NewEntry = {
  entryId: string; type: EntryType; submissionId: string; currency: string; amountMinor: number;
  relatedEntryId?: string; reverses?: BaseEntryType;
  paidOn?: string | null; note?: string | null;
  actorUserId: string; at: string; entryKey?: string; ghlContactId?: string | null;
  /** Post only if this other entry exists: a repost that replaces an entry reversed in the same batch. */
  after?: string;
  /** More conditions on the debit line, for an entry that depends on other statements of its batch. */
  onlyIf?: readonly { sql: string; binds: readonly Bind[] }[];
  /** On the reversal of a price: it is a price edit (plan 0049) to this new price, so it may go in while payments are reported, if they all fit the new price. */
  priceEdit?: { newPriceMinor: number };
};

const REVERSAL_OF = (id: string) => `EXISTS (SELECT 1 FROM payments r WHERE r.related_entry_id = ${id} AND r.entry_type = 'reversal')`;
/** A payment's verification that has not been reversed. */
const LIVE_VERIFICATION = "EXISTS (SELECT 1 FROM payments v WHERE v.related_entry_id = ? AND v.entry_type = 'payment_verified' AND v.side = 'debit' AND NOT EXISTS (SELECT 1 FROM payments r WHERE r.related_entry_id = v.entry_id AND r.entry_type = 'reversal'))";
const LIVE_REPORT = `EXISTS (SELECT 1 FROM payments p WHERE p.submission_id = ? AND p.entry_type = 'payment_reported' AND p.side = 'debit' AND NOT ${REVERSAL_OF("p.entry_id")})`;
const RECEIVABLE = "(SELECT COALESCE(SUM(CASE side WHEN 'debit' THEN amount_minor ELSE -amount_minor END), 0) FROM payments WHERE submission_id = ? AND account = 'receivable')";
/** The statuses a price edit is allowed in, as an SQL condition on the submission (not replaced by a correction either). */
const PRICE_EDITABLE = `EXISTS (SELECT 1 FROM onboarding_submissions s WHERE s.id = ? AND s.status IN (${PRICE_EDIT_STATUSES.map(status => `'${status}'`).join(", ")}) AND NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id))`;
const COLUMNS = "id,entry_id,side,account,amount_minor,currency,submission_id,ghl_contact_id,entry_type,related_entry_id,paid_on,note,actor_user_id,entry_key,created_at";

/** The conditions under which the debit line of this entry may be inserted. */
function guards(entry: NewEntry): { sql: string[]; binds: Bind[] } {
  const sql: string[] = [], binds: Bind[] = [];
  const add = (condition: string, ...values: Bind[]) => { sql.push(condition); binds.push(...values); };
  if (entry.entryKey) add("NOT EXISTS (SELECT 1 FROM payments WHERE entry_key = ?)", entry.entryKey);
  if (entry.after) add("EXISTS (SELECT 1 FROM payments WHERE entry_id = ?)", entry.after);
  for (const condition of entry.onlyIf ?? []) add(condition.sql, ...condition.binds);
  if (entry.type === "payment_reported") {
    add("EXISTS (SELECT 1 FROM payments WHERE submission_id = ? AND entry_type = 'price' AND side = 'credit' AND currency = ?)", entry.submissionId, entry.currency);
    add(`${RECEIVABLE} >= ?`, entry.submissionId, entry.amountMinor);
  }
  const acts: BaseEntryType | undefined = entry.type === "payment_verified" ? "payment_reported" : entry.type === "reversal" ? entry.reverses : undefined;
  if (acts) {
    add("EXISTS (SELECT 1 FROM payments WHERE entry_id = ? AND side = 'debit' AND entry_type = ? AND submission_id = ? AND amount_minor = ? AND currency = ?)", entry.relatedEntryId ?? "", acts, entry.submissionId, entry.amountMinor, entry.currency);
    if (entry.type === "payment_verified") add(`NOT ${REVERSAL_OF("?")}`, entry.relatedEntryId ?? "");
    // A payment cannot be reversed while its verification stands (reverse the verification first, in the same batch), and the price only once no payment is live.
    if (entry.type === "reversal" && acts === "payment_reported") add(`NOT ${LIVE_VERIFICATION}`, entry.relatedEntryId ?? "");
    if (entry.type === "reversal" && acts === "price" && !entry.priceEdit) add(`NOT ${LIVE_REPORT}`, entry.submissionId);
    // A price edit replaces that rule: the new price is real, differs from the old one and is not below the reported payments (receivable would go negative), only before the
    // decision. Everything is checked here, on the reversal, because the new price entry goes in only after it (`after`), so a refusal leaves both out.
    if (entry.type === "reversal" && acts === "price" && entry.priceEdit) {
      const { newPriceMinor } = entry.priceEdit;
      add(`NOT ${REVERSAL_OF("?")}`, entry.relatedEntryId ?? "");
      add("? > 0 AND ? <> ?", newPriceMinor, newPriceMinor, entry.amountMinor);
      add(`${RECEIVABLE} + ? >= ?`, entry.submissionId, newPriceMinor, entry.amountMinor);
      add(PRICE_EDITABLE, entry.submissionId);
    }
  }
  return { sql, binds };
}

/** The two statements of one entry: the debit line, then the credit line (which only goes in if the debit line did). */
export function entryStatements(database: D1Database, entry: NewEntry): D1PreparedStatement[] {
  const posting = postingsFor(entry.type, entry.reverses);
  const line = (side: Side, conditions: { sql: string[]; binds: Bind[] }) => database.prepare(
    `INSERT INTO payments(${COLUMNS}) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${conditions.sql.join(" AND ") || "1"}`)
    .bind(crypto.randomUUID(), entry.entryId, side, side === "debit" ? posting.debit : posting.credit, entry.amountMinor, entry.currency, entry.submissionId, entry.ghlContactId ?? null,
      entry.type, entry.relatedEntryId ?? null, entry.paidOn ?? null, entry.note || null, entry.actorUserId, entry.entryKey ?? null, entry.at, ...conditions.binds);
  return [
    line("debit", guards(entry)),
    line("credit", { sql: ["EXISTS (SELECT 1 FROM payments WHERE entry_id = ? AND side = 'debit')"], binds: [entry.entryId] }),
  ];
}

export type PostResult = { posted: boolean[]; conflict: boolean };
/**
 * Posts entries in one batch, optionally with statements before them (the submission insert) and after them (the installments that depend on them).
 * `posted[i]` is true when both lines of entry i went in. `conflict` means a unique index refused something and nothing was written.
 */
export async function postEntries(database: D1Database, entries: readonly NewEntry[], extra: { before?: D1PreparedStatement[]; after?: D1PreparedStatement[] } = {}): Promise<PostResult> {
  const before = extra.before ?? [];
  let results: D1Result[];
  try { results = await database.batch([...before, ...entries.flatMap(entry => entryStatements(database, entry)), ...(extra.after ?? [])]); }
  catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) return { posted: entries.map(() => false), conflict: true };
    throw error;
  }
  return { posted: entries.map((_, index) => results[before.length + index * 2].meta.changes === 1 && results[before.length + index * 2 + 1].meta.changes === 1), conflict: false };
}
export const postEntry = async (database: D1Database, entry: NewEntry, extra?: Parameters<typeof postEntries>[2]) => {
  const result = await postEntries(database, [entry], extra);
  return { posted: result.posted[0], conflict: result.conflict };
};

/** Installment rows of one new revision. `guardEntryId` makes them go in only when that ledger entry did. */
export function installmentStatements(database: D1Database, input: { submissionId: string; revision: number; installments: readonly Installment[]; requiresApproval: boolean; actorUserId: string; at: string; guardEntryId?: string }): D1PreparedStatement[] {
  return input.installments.map(item => database.prepare(
    `INSERT INTO payment_installments(id,submission_id,revision,seq,due_date,amount_minor,requires_approval,created_by_user_id,created_at) SELECT ?,?,?,?,?,?,?,?,? WHERE ${input.guardEntryId ? "EXISTS (SELECT 1 FROM payments WHERE entry_id = ?)" : "1"}`)
    .bind(crypto.randomUUID(), input.submissionId, input.revision, item.seq, item.dueDate, item.amountMinor, input.requiresApproval ? 1 : 0, input.actorUserId, input.at, ...(input.guardEntryId ? [input.guardEntryId] : [])));
}

/** A new Custom revision. False when another revision took the number first. */
export async function postSchedule(database: D1Database, input: Parameters<typeof installmentStatements>[1]): Promise<boolean> {
  try { await database.batch(installmentStatements(database, input)); return true; }
  catch (error) { if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) return false; throw error; }
}

/** Stamps the approval on the newest revision, once. Returns the number of installments approved (0 when it was not pending or is no longer the newest). */
export async function approveSchedule(database: D1Database, input: { submissionId: string; revision: number; actorUserId: string; at: string }): Promise<number> {
  const result = await database.prepare(`UPDATE payment_installments SET approved_at = ?, approved_by_user_id = ? WHERE submission_id = ? AND revision = ? AND requires_approval = 1 AND approved_at IS NULL
    AND revision = (SELECT MAX(revision) FROM payment_installments WHERE submission_id = ?)`).bind(input.at, input.actorUserId, input.submissionId, input.revision, input.submissionId).run();
  return result.meta.changes;
}

type LineRow = { entry_id: string; side: Side; account: LedgerLine["account"]; amount_minor: number; currency: string; entry_type: EntryType; related_entry_id: string | null; paid_on: string | null; note: string | null; actor_user_id: string; created_at: string; entry_key: string | null };
/**
 * The statement that reads every line of one submission in the order posted. `submission` is the SQL for the submission id: `?` with the id, or a subquery with its
 * own values, so the lines can come in the same `batch` as the row that names the submission (issue #660: the pay page). Read the result with `ledgerLines`.
 */
export const ledgerStatement = (database: D1Database, submission: string, ...values: unknown[]) =>
  database.prepare(`SELECT entry_id,side,account,amount_minor,currency,entry_type,related_entry_id,paid_on,note,actor_user_id,created_at,entry_key FROM payments WHERE submission_id = ${submission} ORDER BY created_at, rowid`).bind(...values);
export const ledgerLines = (rows: readonly unknown[]): LedgerLine[] => (rows as LineRow[]).map(row => ({
  entryId: row.entry_id, side: row.side, account: row.account, amountMinor: row.amount_minor, currency: row.currency, entryType: row.entry_type, relatedEntryId: row.related_entry_id,
  paidOn: row.paid_on, note: row.note, actorUserId: row.actor_user_id, createdAt: row.created_at, entryKey: row.entry_key,
}));
/** Every line of one submission in the order posted. */
export async function loadLedger(database: D1Database, submissionId: string): Promise<LedgerLine[]> {
  return ledgerLines((await ledgerStatement(database, "?", submissionId).all()).results);
}

export async function loadInstallments(database: D1Database, submissionId: string): Promise<InstallmentRow[]> {
  const { results } = await database.prepare("SELECT revision,seq,due_date,amount_minor,requires_approval,approved_at FROM payment_installments WHERE submission_id = ? ORDER BY revision, seq")
    .bind(submissionId).all<{ revision: number; seq: number; due_date: string; amount_minor: number; requires_approval: number; approved_at: string | null }>();
  return results.map(row => ({ revision: row.revision, seq: row.seq, dueDate: row.due_date, amountMinor: row.amount_minor, requiresApproval: row.requires_approval === 1, approvedAt: row.approved_at }));
}

/** Account names for the actors of a submission's entries. */
export async function loadActorNames(database: D1Database, submissionId: string): Promise<Record<string, string>> {
  const { results } = await database.prepare("SELECT id,name FROM account WHERE id IN (SELECT actor_user_id FROM payments WHERE submission_id = ?)").bind(submissionId).all<{ id: string; name: string }>();
  return Object.fromEntries(results.map(row => [row.id, row.name]));
}

/**
 * A Split registration's second payment follows its first payment. Given the payments that will be live, this returns the statements for a new auto-approved
 * revision when the schedule would change (none otherwise). It cannot clear a schedule: when no payment is left the old one stays until a new payment is posted.
 */
export function splitScheduleStatements(database: D1Database, input: { submissionId: string; priceMinor: number; plan: string; payments: readonly { entryId: string; amountMinor: number; paidOn: string | null }[]; installments: readonly InstallmentRow[]; actorUserId: string; at: string; guardEntryId?: string }): D1PreparedStatement[] {
  if (input.plan !== "split") return [];
  const wanted = splitInstallment(input.priceMinor, input.payments);
  if (!wanted) return [];
  const schedule = scheduleOf(input.installments), same = schedule.effective.length === 1 && schedule.effective[0].dueDate === wanted.installment.dueDate && schedule.effective[0].amountMinor === wanted.installment.amountMinor;
  if (same && !schedule.pending) return [];
  return installmentStatements(database, { submissionId: input.submissionId, revision: schedule.latestRevision + 1, installments: [wanted.installment], requiresApproval: false, actorUserId: input.actorUserId, at: input.at, guardEntryId: input.guardEntryId ?? input.payments[wanted.from].entryId });
}

export type OpeningInput = { submissionId: string; answers: OnboardingAnswers; actorUserId: string; at: string; replaces: string | null; newId: () => string };
export type OpeningLedger = { ok: true; entries: NewEntry[]; after: D1PreparedStatement[]; plan: OpeningPlan } | { ok: false; message: string };
export const OPEN_PRICE_KEY = (submissionId: string) => `open-price:${submissionId}`, OPEN_PAID_KEY = (submissionId: string) => `${OPEN_PAID_PREFIX}${submissionId}`, OPEN_VERIFIED_KEY = (submissionId: string) => `${OPEN_VERIFIED_PREFIX}${submissionId}`, MOVED_KEY = (entryId: string) => `moved:${entryId}`;
export const LINK_PAID_KEY = (linkId: string) => `${LINK_PAID_PREFIX}${linkId}`;
export const CORRECTED_NOTE = "Application corrected and resubmitted.";

/**
 * What a new submission posts, in the same batch as its row: the price and, if an amount was given, that payment reported and verified together (plan 0079; for Split, also the second payment).
 * A correction (`replaces`) first reverses the replaced submission's price and unverified payments, then reposts them here: the form's amount replaces the
 * old opening payment and payments added since move over unchanged (each repost goes in only if its reversal did). The automatic verification of an opening payment is reversed with it, so it never blocks a correction.
 * An unverified link entry is reversed and not moved: it belongs to a receipt on the replaced submission, and the new registration's own upload reports its own balance. A payment that a person verified cannot be
 * corrected here (an admin has to deal with it), nor can a submission whose added payments are in another currency than the corrected form. A Custom schedule is not carried over.
 */
export async function openingLedger(database: D1Database, input: OpeningInput): Promise<OpeningLedger> {
  const plan = openingPlan(input.answers, input.at.slice(0, 10)), { submissionId, actorUserId, at } = input;
  const entries: NewEntry[] = [], base = { actorUserId, at };
  const moved: { original: HistoryRow; reversalId: string }[] = [];
  let openingReversalId: string | undefined;
  if (input.replaces) {
    const old = input.replaces, lines = await loadLedger(database, old), history = historyOf(lines), live = livePayments(history);
    const automatic = (row: HistoryRow) => history.find(item => item.kind === "verification" && item.state !== "reversed" && item.relatedEntryId === row.entryId && item.entryKey?.startsWith(OPEN_VERIFIED_PREFIX));
    if (live.some(row => row.state === "verified" && !automatic(row))) return { ok: false, message: "That application has verified payments and cannot be corrected here. Ask an admin." };
    const isOpening = (row: HistoryRow) => row.entryKey?.startsWith(OPEN_PAID_PREFIX) ?? false, isLink = (row: HistoryRow) => row.entryKey?.startsWith(LINK_PAID_PREFIX) ?? false;
    if (live.some(row => !isOpening(row) && !isLink(row) && (!plan.price || row.currency !== plan.price.currency))) return { ok: false, message: "That application has payments added after it was sent. Remove them or keep the same currency before correcting it." };
    const reversal = (original: { entryId: string; amountMinor: number; currency: string }, reverses: BaseEntryType): NewEntry => ({
      entryId: input.newId(), type: "reversal", reverses, relatedEntryId: original.entryId, submissionId: old, currency: original.currency, amountMinor: original.amountMinor, note: CORRECTED_NOTE, ...base,
    });
    for (const row of live) {
      // Both entries of a verified opening payment: the verification first, because a payment cannot be reversed while its verification stands.
      const verification = automatic(row);
      if (verification) entries.push(reversal(verification, "payment_verified"));
      const entry = reversal(row, "payment_reported");
      entries.push(entry);
      if (isOpening(row)) openingReversalId = entry.entryId; else if (!isLink(row)) moved.push({ original: row, reversalId: entry.entryId });
    }
    const price = livePriceEntry(lines);
    if (price) entries.push(reversal(price, "price"));
  }
  const posted: { entryId: string; amountMinor: number; paidOn: string | null }[] = [];
  if (plan.price) {
    const currency = plan.price.currency;
    entries.push({ entryId: input.newId(), type: "price", submissionId, currency, amountMinor: plan.price.amountMinor, entryKey: OPEN_PRICE_KEY(submissionId), ...base });
    const openingKey = OPEN_PAID_KEY(submissionId);
    const payments = [
      ...(plan.paid ? [{ ...plan.paid, key: openingKey, after: openingReversalId }] : []),
      ...moved.map(({ original, reversalId }) => ({ amountMinor: original.amountMinor, paidOn: original.paidOn ?? "", note: original.note ?? "", key: MOVED_KEY(original.entryId), after: reversalId })),
    ];
    for (const payment of payments) {
      const entryId = input.newId();
      entries.push({ entryId, type: "payment_reported", submissionId, currency, amountMinor: payment.amountMinor, paidOn: payment.paidOn || null, note: payment.note, entryKey: payment.key, after: payment.after, ...base });
      posted.push({ entryId, amountMinor: payment.amountMinor, paidOn: payment.paidOn || null });
      // Its guard needs the report above, so an amount the price has no room for leaves out both.
      if (payment.key === openingKey) entries.push({ entryId: input.newId(), type: "payment_verified", relatedEntryId: entryId, submissionId, currency, amountMinor: payment.amountMinor, paidOn: payment.paidOn || null, note: FORM_VERIFIED_NOTE, entryKey: OPEN_VERIFIED_KEY(submissionId), actorUserId: FORM_ACTOR, at });
    }
  }
  const first = plan.price && input.answers.paymentPlan === "split" ? splitInstallment(plan.price.amountMinor, posted) : null;
  const after = first ? installmentStatements(database, { submissionId, revision: 1, installments: [first.installment], requiresApproval: false, actorUserId, at, guardEntryId: posted[first.from].entryId }) : [];
  return { ok: true, entries, after, plan };
}

/** A link entry of this submission that still counts and has no standing verification. */
const WAITING_LINK_ENTRY = `EXISTS (SELECT 1 FROM payments p WHERE p.submission_id = ? AND p.entry_type = 'payment_reported' AND p.side = 'debit' AND p.entry_key LIKE '${LINK_PAID_PREFIX}%' AND NOT ${REVERSAL_OF("p.entry_id")}
  AND NOT EXISTS (SELECT 1 FROM payments v WHERE v.related_entry_id = p.entry_id AND v.entry_type = 'payment_verified' AND v.side = 'debit' AND NOT ${REVERSAL_OF("v.entry_id")}))`;

/**
 * The money entry of a receipt upload (plan 0079): the unpaid balance at that moment, Provisional until an admin verifies it. Null when there is nothing to post (`linkEntryMinor`). It belongs in the upload's batch, after the
 * statements that mark the link used and move the submission to pending_review (an approved one stays approved, plan 0095): the guards read what those two wrote, so a lost upload posts nothing. A balance that changed since it was read, or a link entry that went in meanwhile,
 * leaves the entry out and keeps the upload. The key names the link, which can be used once.
 */
export function linkPaymentEntry(lines: readonly LedgerLine[], input: { linkId: string; submissionId: string; version: number; /** The status the upload leaves (plan 0095: approved stays approved). */ nextStatus?: "pending_review" | "approved"; at: string; paidOn: string; ghlContactId: string | null; newId: () => string }): NewEntry | null {
  const amountMinor = linkEntryMinor(lines), { linkId, submissionId, at } = input;
  if (amountMinor <= 0) return null;
  return {
    entryId: input.newId(), type: "payment_reported", submissionId, currency: summarize(lines).currency, amountMinor, paidOn: input.paidOn, actorUserId: LINK_ACTOR, at, entryKey: LINK_PAID_KEY(linkId), ghlContactId: input.ghlContactId,
    onlyIf: [
      { sql: "EXISTS (SELECT 1 FROM payment_links WHERE id = ? AND used_at = ?)", binds: [linkId, at] },
      { sql: "EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND status = ? AND version = ?)", binds: [submissionId, input.nextStatus ?? "pending_review", input.version + 1] },
      { sql: `${RECEIVABLE} = ?`, binds: [submissionId, amountMinor] },
      { sql: `NOT ${WAITING_LINK_ENTRY}`, binds: [submissionId] },
    ],
  };
}
