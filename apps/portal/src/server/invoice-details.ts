import { actorIdOf } from "@/lib/portal-context";
import { termsAcceptance } from "./payment-flow";
import { type EuHome, INVOICE_CONFIRM_TEXT, INVOICE_GATE_STATUSES, INVOICE_TERMS_REQUIRED, invoiceDetailsSchema, invoiceFill, vatState, workOpen } from "@/lib/invoice";
import type { BillingDetails } from "@/lib/billing";
import { isMinor } from "@/lib/registration";
import type { InvoiceGhlValues, InvoicePrefill } from "@/lib/invoice";
import type { GhlContact, GhlField } from "@/lib/players";
import { missingSources, prefillLogLines, slotText } from "@/lib/prefill-sources";
import { getLeadContact } from "./ghl";
import { storedContact } from "./ghl-copy";
import type { GhlConfig } from "./ghl";
import { CONTACT_ID, isPortalOnly } from "./own-contact";
import { applicantName } from "@/lib/player-approvals";
import { processInvoices } from "./invoices";
import type { FlowDeps, PlayerSession } from "./payment-flow";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";
import { TERMS_VERSION, todayIn } from "@/lib/payment-plan";

/**
 * The player's side of the invoice details (issue #176): the compulsory "Generate your Confirmed Payment Invoice" screen after the payment, POST /api/player/invoice-details,
 * and the work gate (CV and footage open only when the first funds are confirmed AND the details are in). Only the signed-in player's own newest registration; the details are read
 * only after the submit (decision Q12). Logs carry an event name only: never a name, an address or an email.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

type Newest = { id: string; flow_version: number; status: string; answers_json: string; player_email: string; terms_accepted_at: string | null; payer_name: string | null; payer_email: string | null; country: string | null; eu_home: EuHome | null; details: number;
  payer_kind: string | null; contact_id: string | null; profile_json: string | null; offer_zone: string | null;
  /** Issue #686: the closer's Billing details (NULL when the closer gave none). */ billing_street: string | null; billing_city: string | null; billing_postcode: string | null; billing_country: string | null };
/** The account's newest registration, its plan and whether invoice details are in. */
const newest = (database: D1Database, accountId: string) => database.prepare(`SELECT s.id, s.flow_version, s.status, s.answers_json, s.player_email, p.terms_accepted_at, p.payer_name, p.payer_email, p.country, p.eu_home,
    p.payer_kind, COALESCE(s.ghl_contact_id, p.lead_contact_id) AS contact_id, p.profile_json, p.offer_zone,
    b.street AS billing_street, b.city AS billing_city, b.postcode AS billing_postcode, b.country AS billing_country,
    EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id) AS details
  FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN plan_billing b ON b.submission_id = s.id WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<Newest>();

/** True when the account's CV and footage steps are open (old-flow players always). Fails closed for a new-flow player on a read error. */
export async function workOpenFor(database: D1Database, accountId: string): Promise<boolean> {
  try {
    const row = await newest(database, accountId);
    return !row || workOpen({ flowVersion: row.flow_version, status: row.status, invoiceDetails: row.details === 1 });
  } catch { log("work_gate_failed"); return false; }
}

/**
 * Issue #455 PR 4: the registration's GHL contact, read live (read only); when GHL fails or has no such contact, the D1 copy. Undefined when neither has it.
 * Logs an event name only when it falls back.
 */
async function invoiceContact(database: D1Database, contactId: string, getConfig: () => Promise<GhlConfig>): Promise<{ contact: GhlContact; fields: GhlField[] } | undefined> {
  try {
    const live = await getLeadContact(await getConfig(), contactId);
    if (live) return live;
  } catch { log("invoice_prefill_ghl_unavailable"); }
  return storedContact(database, contactId);
}

/** The values the invoice screen can take from a contact: the standard address and Parent Country of Residence (trimmed text). */
export function invoiceGhlValues(contact: GhlContact, fields: readonly GhlField[]): InvoiceGhlValues {
  const standard = contact as GhlContact & { address1?: unknown; city?: unknown; postalCode?: unknown };
  const textOf = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
  return { street: textOf(standard.address1), city: textOf(standard.city), postcode: textOf(standard.postalCode), parentCountry: slotText(contact, fields, "parentCountry") };
}

/**
 * What the screen shows first (decision Q14): the payer's name and email (the player's when the payer is the player), the offer's country. Null when the gate does not apply.
 * Issue #686: then the address and country in source order (`invoiceFill`): the closer's Billing details (D1), then, with `getConfig`, the player's GHL address or Parent Country of
 * Residence (#455 PR 4). Nothing is written to GHL. A GHL or copy failure leaves the closer's entry and the D1 values.
 */
export async function invoicePrefill(database: D1Database, accountId: string, getConfig?: () => Promise<GhlConfig>, now = Date.now()): Promise<InvoicePrefill | null> {
  const row = await newest(database, accountId);
  if (!row || row.flow_version !== 2 || !INVOICE_GATE_STATUSES.includes(row.status) || row.details === 1) return null;
  let player = "";
  try { player = applicantName(JSON.parse(row.answers_json) as { firstName: string; lastName: string }); } catch { /* left empty */ }
  const prefill: InvoicePrefill = { legalName: row.payer_name?.trim() || player, email: (row.payer_email || row.player_email).trim().toLowerCase(), country: (row.country ?? "").toUpperCase() };
  const payer = payerOf(row), ghl = getConfig ? await ghlValues(database, row, payer, getConfig) : null;
  const { prefill: filled, invalid } = invoiceFill(prefill, { payerKind: payer, billing: billingOf(row), ghl: ghl?.values ?? null, playerMinor: playerMinor(row, now) });
  const missing = ghl?.fields.length && payer === "parent" ? missingSources(ghl.fields, "invoice") : [];
  for (const line of prefillLogLines("invoice", missing, invalid)) console.warn(line);
  // Issue #442: a payment that arrived before any proof (an Airwallex deposit matched by its reference) left the Terms of Service unaccepted; the screen asks for them.
  return row.terms_accepted_at ? filled : { ...filled, termsNeeded: true };
}

/** The payer as the plan has it: `payer_kind`, or the player when an older plan has no kind and no separate payer. */
const payerOf = (row: Newest) => row.payer_kind ?? (row.payer_name ? null : "player");
/** Issue #686: the closer's Billing details, or null when the closer gave none. */
const billingOf = (row: Newest): BillingDetails | null =>
  row.billing_street === null ? null : { street: row.billing_street, city: row.billing_city ?? "", postcode: row.billing_postcode ?? "", country: row.billing_country ?? "" };
/** Issue #686, decision O1: the player is under 18 on the plan's date of birth, today in the offer's zone (false when the date of birth is not known). */
function playerMinor(row: Newest, now: number): boolean {
  try { return isMinor(String((JSON.parse(row.profile_json ?? "{}") as { dateOfBirth?: unknown }).dateOfBirth ?? ""), todayIn(row.offer_zone || "UTC", now)); } catch { return false; }
}

/** Issue #455 PR 4: the contact's address and Parent Country of Residence, for a player or parent payer with a real contact. Null when there is none or neither GHL nor its copy answers. */
async function ghlValues(database: D1Database, row: Newest, payer: string | null, getConfig: () => Promise<GhlConfig>): Promise<{ values: InvoiceGhlValues; fields: GhlField[] } | null> {
  const contactId = row.contact_id;
  if ((payer !== "player" && payer !== "parent") || !contactId || !CONTACT_ID.test(contactId) || isPortalOnly(contactId)) return null;
  try {
    const found = await invoiceContact(database, contactId, getConfig);
    return found ? { values: invoiceGhlValues(found.contact, found.fields), fields: found.fields } : null;
  } catch { log("invoice_prefill_failed"); return null; }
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
        .bind(crypto.randomUUID(), row.id, at, actorIdOf(user), JSON.stringify({ confirm: INVOICE_CONFIRM_TEXT, country: details.country, potentialVat: potential }), row.id, at, user.id),
      // Issue #442: the first acceptance of the Terms of Service, kept and logged once, as the proof tick does.
      ...(acceptTerms ? termsAcceptance(database, { submissionId: row.id, actorId: actorIdOf(user), at, detail: { via: "invoice_tick" }, where: inserted, binds: [row.id, at, user.id] }) : []),
    ]);
    if (results[0].meta.changes !== 1) return json({ error: "Your invoice details are already sent. Contact FXP to change them." }, 409);
    const work = processInvoices(deps, row.id);
    if (deps.defer) deps.defer(work); else await work;
    return json({ ok: true });
  } catch { log("invoice_details_failed"); return json({ error: "Your details could not be saved. Try again." }, 500); }
}
