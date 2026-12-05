import { type EuHome, INVOICE_CONFIRM_TEXT, INVOICE_GATE_STATUSES, INVOICE_TERMS_REQUIRED, invoiceDetailsSchema, vatState, workOpen } from "@/lib/invoice";
import type { InvoicePrefill } from "@/lib/invoice";
import { applicantName } from "@/lib/player-approvals";
import { processInvoices } from "./invoices";
import type { FlowDeps, PlayerSession } from "./payment-flow";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";
import { TERMS_VERSION } from "@/lib/payment-plan";

/**
 * The player's side of the invoice details (issue #176): the compulsory "Generate your Confirmed Payment Invoice" screen after the payment, POST /api/player/invoice-details,
 * and the work gate (CV and footage open only when the first funds are confirmed AND the details are in). Only the signed-in player's own newest registration; the details are read
 * only after the submit (decision Q12). Logs carry an event name only: never a name, an address or an email.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

type Newest = { id: string; flow_version: number; status: string; answers_json: string; player_email: string; terms_accepted_at: string | null; payer_name: string | null; payer_email: string | null; country: string | null; eu_home: EuHome | null; details: number };
/** The account's newest registration, its plan and whether invoice details are in. */
const newest = (database: D1Database, accountId: string) => database.prepare(`SELECT s.id, s.flow_version, s.status, s.answers_json, s.player_email, p.terms_accepted_at, p.payer_name, p.payer_email, p.country, p.eu_home,
    EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id) AS details
  FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<Newest>();

/** True when the account's CV and footage steps are open (old-flow players always). Fails closed for a new-flow player on a read error. */
export async function workOpenFor(database: D1Database, accountId: string): Promise<boolean> {
  try {
    const row = await newest(database, accountId);
    return !row || workOpen({ flowVersion: row.flow_version, status: row.status, invoiceDetails: row.details === 1 });
  } catch { log("work_gate_failed"); return false; }
}

/** What the screen shows first (decision Q14): the payer's name and email (the player's when the payer is the player), the offer's country. Null when the gate does not apply. */
export async function invoicePrefill(database: D1Database, accountId: string): Promise<InvoicePrefill | null> {
  const row = await newest(database, accountId);
  if (!row || row.flow_version !== 2 || !INVOICE_GATE_STATUSES.includes(row.status) || row.details === 1) return null;
  let player = "";
  try { player = applicantName(JSON.parse(row.answers_json) as { firstName: string; lastName: string }); } catch { /* left empty */ }
  const prefill: InvoicePrefill = { legalName: row.payer_name?.trim() || player, email: (row.payer_email || row.player_email).trim().toLowerCase(), country: (row.country ?? "").toUpperCase() };
  // Issue #442: a payment that arrived before any proof (an Airwallex deposit matched by its reference) left the Terms of Service unaccepted; the screen asks for them.
  return row.terms_accepted_at ? prefill : { ...prefill, termsNeeded: true };
}

/**
 * POST /api/player/invoice-details `{ legalName, street, city, postcode, country, email, confirm: true, terms? }`. Only at Proof uploaded or Funds received, once.
 * Issue #442: when the Terms of Service are not accepted yet (the payment matched before any proof), `terms` must be the current TERMS_VERSION; the acceptance (time, version)
 * and its evidence event go in the same batch, conditional on the details row. One batch: the details
 * (with the tick's text), the VAT state moved to Potential VAT when the billing country is in the EU (never back), and the evidence event; each part conditional on the first.
 * The invoices of receipts already confirmed are issued after.
 */
export async function submitInvoiceDetails(request: Request, deps: FlowDeps, user: PlayerSession | null): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || !can(user, "player.self")) return json({ error: "Sign in required." }, 401);
    const database = deps.database, row = await newest(database, user.id);
    if (!row || row.flow_version !== 2 || !INVOICE_GATE_STATUSES.includes(row.status)) return json({ error: "Your invoice details are asked for after your payment is sent." }, 409);
    if (row.details === 1) return json({ error: "Your invoice details are already sent. Contact FXP to change them." }, 409);
    const parsed = invoiceDetailsSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) {
      const fields: Record<string, string> = {};
      for (const issue of parsed.error.issues) { const key = issue.path.join(".") || "form"; if (!(key in fields)) fields[key] = issue.message; }
      return json({ error: Object.values(fields)[0] ?? "Check the form and try again.", fields }, 400);
    }
    const details = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString(), acceptTerms = !row.terms_accepted_at;
    if (acceptTerms && details.terms !== TERMS_VERSION) return json({ error: INVOICE_TERMS_REQUIRED, fields: { terms: INVOICE_TERMS_REQUIRED } }, 400);
    const potential = vatState({ country: row.country, euHome: row.eu_home, billingCountry: details.country }) === "potential";
    const inserted = "EXISTS (SELECT 1 FROM invoice_details WHERE submission_id = ? AND submitted_at = ? AND account_id = ?)";
    const results = await database.batch([
      database.prepare(`INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at)
        SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND player_account_id = ? AND flow_version = 2 AND status IN ('proof_uploaded', 'funds_received'))
        ON CONFLICT(submission_id) DO NOTHING`)
        .bind(row.id, user.id, details.legalName, details.street, details.city, details.postcode, details.country, details.email, INVOICE_CONFIRM_TEXT, at, row.id, user.id),
      // A billing country in the EU moves the offer to Potential VAT even if it was No VAT; nothing moves it back.
      database.prepare(`UPDATE payment_plans SET vat_state = CASE WHEN ? = 1 THEN 'potential' ELSE COALESCE(vat_state, 'none') END, updated_at = ? WHERE submission_id = ? AND ${inserted}`)
        .bind(potential ? 1 : 0, at, row.id, row.id, at, user.id),
      // The evidence keeps the tick's text and the billing country; the address itself stays in invoice_details.
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'invoice_details_submitted',?,? WHERE ${inserted}`)
        .bind(crypto.randomUUID(), row.id, at, user.id, JSON.stringify({ confirm: INVOICE_CONFIRM_TEXT, country: details.country, potentialVat: potential }), row.id, at, user.id),
      // Issue #442: the first acceptance of the Terms of Service, kept and logged once, as the proof tick does.
      ...(acceptTerms ? [
        database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'terms_accepted',?,? WHERE ${inserted} AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND terms_accepted_at IS NULL)`)
          .bind(crypto.randomUUID(), row.id, at, user.id, JSON.stringify({ version: TERMS_VERSION, via: "invoice_tick" }), row.id, at, user.id, row.id),
        database.prepare(`UPDATE payment_plans SET terms_accepted_at = ?, terms_version = ?, updated_at = ? WHERE submission_id = ? AND terms_accepted_at IS NULL AND ${inserted}`)
          .bind(at, TERMS_VERSION, at, row.id, row.id, at, user.id),
      ] : []),
    ]);
    if (results[0].meta.changes !== 1) return json({ error: "Your invoice details are already sent. Contact FXP to change them." }, 409);
    const work = processInvoices(deps, row.id);
    if (deps.defer) deps.defer(work); else await work;
    return json({ ok: true });
  } catch { log("invoice_details_failed"); return json({ error: "Your details could not be saved. Try again." }, 500); }
}
