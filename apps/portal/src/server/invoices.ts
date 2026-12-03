import { EU_SQL, VAT_STATE_LABEL, invoiceFileName, invoicePdfKey, invoiceStatusLabel, vatDecisionLabel, vatDecisionSchema } from "@/lib/invoice";
import type { InvoiceStatus, VatState } from "@/lib/invoice";
import { PLAN_STATUS_LABEL, countryName, isPlanStatus, packageLabel, withSign } from "@/lib/payment-plan";
import { invoiceMail } from "@/lib/payment-flow-mail";
import { pdfBase64 } from "./acceptance-letter";
import { loadPlan, nameOf, playerPlan, record, reviewerGate, sendLoggedResult } from "./payment-flow";
import type { FlowDeps, PlanRow } from "./payment-flow";
import { requireSameOrigin } from "./security";
import { audit } from "./users";
import { ZohoError } from "./zoho-books";
import type { InvoiceProvider } from "./zoho-books";
import { can } from "@/lib/permissions";
import { canWithSettings } from "./permissions";

/**
 * The Confirmed Payment Invoices (issue #176). Every confirmed receipt of a new-flow plan (a recorded, not voided `plan_payments` row; the first payment once Funds received is
 * ticked, the second when it is recorded) gets ONE row in `plan_invoices`, keyed by the payment ID. A row waits for the invoice details, then, on a Potential VAT offer, for the
 * VAT reviewer's tick; then it is issued in Zoho Books: the contact (made or updated), the invoice (found by its reference first, so a retry after a lost answer never makes a
 * second), the payment that marks it paid, the PDF (stored in PORTAL_FILES) and the email with the PDF. Each step stores its result, so a failed try resumes where it stopped.
 *
 * A row is claimed (status `issuing`, a random claim) before any call; every write checks the claim, so two runs never issue the same row. A claim older than the lease is taken
 * over. A failure marks it `failed`; the scheduled job retries it up to INVOICE_MAX_ATTEMPTS, then the funds reviewers are told once. Without Zoho credentials the rows stay
 * `ready` and the job retries later (decision Q5); this never blocks the player's unlock. Logs carry an event name only.
 * Issue #217: all of this runs only with ZOHO_BOOKS_ENABLED=true. Off (the default), no row is made and nothing is called.
 * The rows come from `plan_payments`, so turning it on picks up the receipts confirmed while it was off (receipts before migration 0046 stay out, `no_invoice`).
 */
export const INVOICE_MAX_ATTEMPTS = 5;
const LEASE_MS = 10 * 60_000;
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const iso = (ms: number) => new Date(ms).toISOString();
const ID = /^[A-Za-z0-9-]{1,64}$/;

/** The offer's VAT state as SQL: the stored one, else worked out from the closer's EU-home answer, else the offer's country (a plan saved before migration 0046 or by a seed). `alias` is the payment_plans alias. */
export const vatStateSql = (alias: string) => `COALESCE(${alias}.vat_state, CASE WHEN ${alias}.eu_home IN ('yes', 'not_sure') THEN 'potential' WHEN ${alias}.eu_home = 'no' THEN 'none' WHEN upper(${alias}.country) IN ${EU_SQL} THEN 'potential' ELSE 'none' END)`;
/** A row may be claimed: ready, failed with tries left, or an abandoned claim. Binds: max attempts, the lease time. */
const CLAIMABLE = "(status = 'ready' OR (status = 'failed' AND attempts < ?) OR (status = 'issuing' AND claimed_at <= ?))";

/**
 * Makes the rows of new confirmed receipts and moves the waiting ones on. Receipts confirmed before migration 0046 are left out (`no_invoice`, decision Q13: no backfill).
 * `submissionId` limits it to one plan.
 */
export async function syncInvoices(database: D1Database, at: string, submissionId?: string) {
  const only = (column: string) => submissionId ? ` AND ${column} = ?` : "", binds = submissionId ? [submissionId] : [];
  await database.batch([
    database.prepare(`INSERT INTO plan_invoices(payment_id, submission_id, seq, status, currency, amount_minor, created_at, updated_at)
      SELECT pp.id, pp.submission_id, pp.seq, 'waiting_details', COALESCE(pp.currency, 'EUR'), COALESCE(pp.received_minor, pp.amount_minor), ?, ?
      FROM plan_payments pp JOIN payment_plans p ON p.submission_id = pp.submission_id JOIN onboarding_submissions s ON s.id = pp.submission_id
      WHERE s.flow_version = 2 AND pp.recorded_at IS NOT NULL AND pp.rejected_at IS NULL AND pp.no_invoice = 0 AND pp.amount_minor > 0 AND p.funds_received_at IS NOT NULL${only("pp.submission_id")}
      ON CONFLICT(payment_id) DO NOTHING`).bind(at, at, ...binds),
    database.prepare(`UPDATE plan_invoices SET status = CASE
        WHEN NOT EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = plan_invoices.submission_id) THEN 'waiting_details'
        WHEN EXISTS (SELECT 1 FROM payment_plans p WHERE p.submission_id = plan_invoices.submission_id AND ${vatStateSql("p")} = 'potential' AND p.vat_decision IS NULL) THEN 'waiting_vat'
        ELSE 'ready' END, updated_at = ?
      WHERE status IN ('waiting_details', 'waiting_vat', 'ready')${only("submission_id")}`).bind(at, ...binds),
  ]);
}

/**
 * Issues what is ready (one plan, or every plan for the scheduled job) and answers how many invoices were issued. Never throws. Without a usable Zoho client nothing is claimed.
 */
export async function processInvoices(deps: FlowDeps, submissionId?: string): Promise<number> {
  try {
    const database = deps.database, nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), lease = iso(nowMs - LEASE_MS);
    // Issue #217: with ZOHO_BOOKS_ENABLED off, nothing at all: no invoice row, no Zoho call, no retry, no report. The invoice details are still collected (invoice-details.ts).
    const provider = deps.invoices ? await deps.invoices().catch(() => "unconfigured" as const) : "unconfigured";
    if (provider === "disabled") return 0;
    await syncInvoices(database, at, submissionId);
    const { results } = await database.prepare(`SELECT payment_id FROM plan_invoices WHERE ${CLAIMABLE}${submissionId ? " AND submission_id = ?" : ""} ORDER BY attempts, created_at, payment_id LIMIT 20`)
      .bind(INVOICE_MAX_ATTEMPTS, lease, ...(submissionId ? [submissionId] : [])).all<{ payment_id: string }>();
    let issued = 0;
    if (results.length) {
      // Switch on but no usable credentials: the rows wait unclaimed (no try is used up) and each run logs it; they are issued once the settings are there.
      if (provider === "unconfigured" || provider === "read_only") log(provider === "read_only" ? "zoho_read_only" : "zoho_enabled_unconfigured");
      else for (const row of results) if (await issueInvoice(deps, provider, row.payment_id, nowMs)) issued++;
    }
    await reportGivenUp(deps, at);
    return issued;
  } catch { log("invoice_job_failed"); return 0; }
}

type InvoiceRow = {
  payment_id: string; submission_id: string; seq: number; status: string; currency: string; amount_minor: number; zoho_invoice_id: string | null; invoice_number: string | null;
  zoho_payment_id: string | null; pdf_key: string | null; emailed_at: string | null; attempts: number; method: string | null; received_on: string | null;
};
type DetailsRow = { legal_name: string; street: string; city: string; postcode: string; country: string; email: string; zoho_contact_id: string | null };

/** The line's text: the program, the windows, which payment and the reference. */
const lineText = (plan: PlanRow, seq: number) => `FUTXPERFORM ${packageLabel(plan.package)} Program (${plan.windows}), ${seq > 2 || (seq === 2 && plan.schedule_json) ? `instalment ${seq}` : seq === 2 ? "second payment" : plan.payment_option === "split" && plan.paid_in_full_card !== 1 ? "first payment" : "payment"}. Reference ${plan.reference}.`;

/** One row, from the claim to `issued`. True when this call issued it. */
async function issueInvoice(deps: FlowDeps, provider: InvoiceProvider, paymentId: string, nowMs: number): Promise<boolean> {
  const database = deps.database, at = iso(nowMs), lease = iso(nowMs - LEASE_MS), claim = `${at}#${crypto.randomUUID()}`;
  // The VAT decision is read before the claim: a VAT invoice without the VAT tax set up waits (logged), it is not a failed try.
  const plan0 = await database.prepare("SELECT i.submission_id, p.vat_decision FROM plan_invoices i JOIN payment_plans p ON p.submission_id = i.submission_id WHERE i.payment_id = ?").bind(paymentId).first<{ submission_id: string; vat_decision: string | null }>();
  if (!plan0) return false;
  if (plan0.vat_decision === "vat" && !provider.canIssueVat) { log("zoho_vat_tax_unconfigured"); return false; }
  const claimed = await database.prepare(`UPDATE plan_invoices SET status = 'issuing', claim = ?, claimed_at = ?, attempts = attempts + 1, updated_at = ? WHERE payment_id = ? AND ${CLAIMABLE}`)
    .bind(claim, at, at, paymentId, INVOICE_MAX_ATTEMPTS, lease).run();
  if (claimed.meta.changes !== 1) return false;
  const row = await database.prepare(`SELECT i.*, pp.method, pp.received_on FROM plan_invoices i JOIN plan_payments pp ON pp.id = i.payment_id WHERE i.payment_id = ?`).bind(paymentId).first<InvoiceRow>();
  const store = (sql: string, ...binds: unknown[]) => database.prepare(`UPDATE plan_invoices SET ${sql}, updated_at = ? WHERE payment_id = ? AND claim = ?`).bind(...binds, at, paymentId, claim).run();
  const submissionId = plan0.submission_id;
  try {
    const plan = await loadPlan(database, submissionId);
    const details = await database.prepare("SELECT legal_name, street, city, postcode, country, email, zoho_contact_id FROM invoice_details WHERE submission_id = ?").bind(submissionId).first<DetailsRow>();
    if (!row || !plan || !details) throw new ZohoError("not_ready");
    const vat = plan0.vat_decision === "vat";
    // Every confirmed receipt creates or updates the contact (the details may have been corrected in Zoho; the portal's are read only).
    const contactId = await provider.upsertContact({ contactId: details.zoho_contact_id, name: details.legal_name, email: details.email, street: details.street, city: details.city, postcode: details.postcode, country: countryName(details.country), currency: row.currency });
    if (contactId !== details.zoho_contact_id) await database.prepare("UPDATE invoice_details SET zoho_contact_id = ? WHERE submission_id = ?").bind(contactId, submissionId).run();
    let invoiceId = row.zoho_invoice_id, number = row.invoice_number;
    if (!invoiceId) {
      const made = await provider.findInvoiceByReference(paymentId) ?? await provider.createInvoice({
        contactId, reference: paymentId, date: row.received_on ?? at.slice(0, 10), currency: row.currency, amountMinor: row.amount_minor, description: lineText(plan, row.seq), vat,
      });
      invoiceId = made.invoiceId; number = made.invoiceNumber;
      await store("zoho_invoice_id = ?, invoice_number = ?, vat = ?", invoiceId, number, vat ? 1 : 0);
    }
    if (!row.zoho_payment_id) {
      const zohoPayment = await provider.recordPayment({ invoiceId, contactId, amountMinor: row.amount_minor, date: row.received_on ?? at.slice(0, 10), reference: paymentId, method: row.method });
      await store("zoho_payment_id = ?", zohoPayment);
    }
    let bytes: Uint8Array | undefined, key = row.pdf_key;
    if (!key) {
      if (!deps.files) throw new ZohoError("files_unconfigured");
      bytes = await provider.invoicePdf(invoiceId);
      key = invoicePdfKey(submissionId, paymentId);
      await deps.files.put(key, bytes, { httpMetadata: { contentType: "application/pdf" } });
      await store("pdf_key = ?", key);
    }
    if (!row.emailed_at) {
      if (!bytes) {
        const object = deps.files ? await deps.files.get(key) : null;
        if (!object) throw new ZohoError("pdf_missing");
        bytes = new Uint8Array(await object.arrayBuffer());
      }
      const recipient = details.email === plan.player_email.trim().toLowerCase() ? "player" : "payer";
      // Issue #361: the greeting uses the first name (the player's, or the payer's), never the legal name on the invoice; the legal name is the fallback for a payer with no name.
      const greeting = recipient === "player" ? nameOf(plan) : details.email === plan.payer_email.trim().toLowerCase() && plan.payer_name.trim() ? plan.payer_name : details.legal_name;
      const mail = invoiceMail({ to: details.email, name: greeting, invoiceNumber: number, amount: withSign(row.amount_minor / 100, row.currency), baseUrl: deps.baseUrl, attachment: { filename: invoiceFileName(number), content: pdfBase64(bytes) } });
      const sent = await sendLoggedResult(deps, submissionId, recipient, mail, "invoice");
      if (sent === "failed") throw new ZohoError("email_failed");
      if (sent === "sent") await store("emailed_at = ?", at);
    }
    const done = await database.prepare("UPDATE plan_invoices SET status = 'issued', issued_at = ?, claim = NULL, last_error = NULL, updated_at = ? WHERE payment_id = ? AND claim = ? AND status = 'issuing'").bind(at, at, paymentId, claim).run();
    if (done.meta.changes !== 1) return false;
    await record(deps, submissionId, "invoice_issued", { paymentId, seq: row.seq, invoiceNumber: number, currency: row.currency, amount: withSign(row.amount_minor / 100, row.currency), vat });
    return true;
  } catch (error) {
    const code = error instanceof ZohoError ? error.code : "unexpected";
    log("invoice_issue_failed");
    const failed = await database.prepare("UPDATE plan_invoices SET status = 'failed', last_error = ?, claim = NULL, updated_at = ? WHERE payment_id = ? AND claim = ? AND status = 'issuing'").bind(code, at, paymentId, claim).run().catch(() => undefined);
    if (failed?.meta.changes === 1) await record(deps, submissionId, "invoice_failed", { paymentId, seq: row?.seq ?? null, error: code });
    return false;
  }
}

/** Active funds reviewers (else Player Approvers, as the proof alert does): an in-app notice each. Never throws. */
async function noticeReviewers(deps: FlowDeps, input: { kind: string; title: string; body: string; href: string; at: string }) {
  try {
    const database = deps.database;
    let { results } = await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").all<{ id: string }>();
    if (!results.length) results = (await database.prepare("SELECT id FROM account WHERE role = 'admin' AND status = 'active' AND is_player_approver = 1").all<{ id: string }>()).results;
    if (!results.length) return;
    await database.batch(results.map(row => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), row.id, input.kind, input.title, input.body, input.href, input.at)));
  } catch { log("invoice_notice_failed"); }
}

/** Invoices the job gave up on: the funds reviewers are told once (a claim on `failed_notified_at`). */
async function reportGivenUp(deps: FlowDeps, at: string) {
  const { results } = await deps.database.prepare(`UPDATE plan_invoices SET failed_notified_at = ? WHERE status = 'failed' AND attempts >= ? AND failed_notified_at IS NULL RETURNING payment_id, submission_id, last_error`)
    .bind(at, INVOICE_MAX_ATTEMPTS).all<{ payment_id: string; submission_id: string; last_error: string | null }>();
  for (const row of results) {
    const plan = await loadPlan(deps.database, row.submission_id);
    await record(deps, row.submission_id, "invoice_given_up", { paymentId: row.payment_id, error: row.last_error });
    await noticeReviewers(deps, { kind: "invoice_failed", title: `Invoice not issued for ${plan ? nameOf(plan) || "a player" : "a player"}`, body: "Zoho Books did not take the invoice after several tries. Check the settings, then use Retry invoice.", href: `/approvals/${row.submission_id}`, at });
  }
}

/** A recorded payment was voided after its invoice was made (decision Q11): the invoice must be voided in Zoho Books by hand. Tells the funds reviewers. */
export async function invoiceVoidPending(deps: FlowDeps, plan: PlanRow, paymentId: string, at: string) {
  await record(deps, plan.submission_id, "invoice_void_pending", { paymentId });
  await noticeReviewers(deps, { kind: "invoice_void_pending", title: `Void an invoice for ${nameOf(plan) || "a player"}`, body: "A recorded payment with an issued invoice was voided. Void that invoice in Zoho Books.", href: `/approvals/${plan.submission_id}`, at });
}

/* ---------- Staff views ---------- */

export type InvoiceView = { paymentId: string; seq: number; status: InvoiceStatus; statusLabel: string; amount: string; invoiceNumber: string | null; issuedAt: string | null; emailedAt: string | null; vat: boolean | null; pdf: boolean; error: string | null; canRetry: boolean };
export type InvoiceDetailsView = { legalName: string; street: string; city: string; postcode: string; country: string; countryName: string; email: string; submittedAt: string };
export type VatView = { state: VatState; stateLabel: string; decision: string | null; decisionLabel: string; decidedAt: string | null };

/** The invoices part of the plan review at /approvals/[id]. */
export async function invoiceViews(database: D1Database, submissionId: string): Promise<{ invoices: InvoiceView[]; invoiceDetails: InvoiceDetailsView | null; vat: VatView }> {
  const [{ results }, details, vat] = await Promise.all([
    database.prepare("SELECT * FROM plan_invoices WHERE submission_id = ? ORDER BY seq, created_at").bind(submissionId).all<InvoiceRow & { issued_at: string | null; vat: number | null; last_error: string | null }>(),
    database.prepare("SELECT * FROM invoice_details WHERE submission_id = ?").bind(submissionId).first<DetailsRow & { submitted_at: string }>(),
    database.prepare(`SELECT ${vatStateSql("p")} AS state, p.vat_decision, p.vat_decided_at FROM payment_plans p WHERE p.submission_id = ?`).bind(submissionId).first<{ state: VatState; vat_decision: string | null; vat_decided_at: string | null }>(),
  ]);
  const state = vat?.state ?? "none";
  return {
    invoices: results.map(row => ({
      paymentId: row.payment_id, seq: row.seq, status: row.status as InvoiceStatus, statusLabel: invoiceStatusLabel(row.status), amount: withSign(row.amount_minor / 100, row.currency),
      invoiceNumber: row.invoice_number, issuedAt: row.issued_at, emailedAt: row.emailed_at, vat: row.vat === null ? null : row.vat === 1, pdf: !!row.pdf_key,
      error: row.status === "failed" ? row.last_error : null, canRetry: row.status === "failed" && row.attempts >= INVOICE_MAX_ATTEMPTS,
    })),
    invoiceDetails: details ? { legalName: details.legal_name, street: details.street, city: details.city, postcode: details.postcode, country: details.country, countryName: countryName(details.country), email: details.email, submittedAt: details.submitted_at } : null,
    vat: { state, stateLabel: VAT_STATE_LABEL[state], decision: vat?.vat_decision ?? null, decisionLabel: vatDecisionLabel(vat?.vat_decision ?? null), decidedAt: vat?.vat_decided_at ?? null },
  };
}

/** GET /api/approvals/[id]/invoices/[paymentId]: the stored invoice PDF, for a funds reviewer, private. */
export async function invoicePdfFile(request: Request, deps: FlowDeps, user: Parameters<typeof reviewerGate>[2], id: string, paymentId: string): Promise<Response> {
  const denial = await reviewerGate(request, deps, user);
  if (denial) return denial;
  if (!ID.test(id) || !ID.test(paymentId)) return json({ error: "Not found." }, 404);
  const row = await deps.database.prepare("SELECT pdf_key, invoice_number FROM plan_invoices WHERE payment_id = ? AND submission_id = ? AND pdf_key IS NOT NULL").bind(paymentId, id).first<{ pdf_key: string; invoice_number: string | null }>();
  if (!row || !deps.files) return json({ error: "Not found." }, 404);
  const object = await deps.files.get(row.pdf_key);
  if (!object) return json({ error: "Not found." }, 404);
  return new Response(object.body, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${invoiceFileName(row.invoice_number)}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox" } });
}

/* ---------- The player's own invoices (issue #233) ---------- */

/** The issued invoices (a stored PDF) of one plan, oldest payment first. Callers pass the session's own plan, never one from a URL. */
export type PlayerInvoiceRow = { payment_id: string; seq: number; invoice_number: string | null; issued_at: string | null };
export async function playerInvoices(database: D1Database, submissionId: string): Promise<PlayerInvoiceRow[]> {
  const { results } = await database.prepare("SELECT payment_id, seq, invoice_number, issued_at FROM plan_invoices WHERE submission_id = ? AND pdf_key IS NOT NULL ORDER BY seq, created_at, payment_id")
    .bind(submissionId).all<PlayerInvoiceRow>();
  return results;
}

/**
 * GET /api/player/invoices/<payment id> (issue #233): the signed-in player's own invoice PDF. The plan comes from the session (`playerPlan`), never from the URL; a payment id of another
 * player's plan, an invoice without a PDF or an unknown id all answer 404, so the route never tells one from another.
 */
export async function playerInvoicePdf(deps: Pick<FlowDeps, "database" | "files">, user: { id: string; role: string; status: string } | null | undefined, paymentId: string): Promise<Response> {
  if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
  if (!can(user, "player.self")) return json({ error: "Forbidden." }, 403);
  if (!ID.test(paymentId)) return json({ error: "Not found." }, 404);
  try {
    const plan = await playerPlan(deps.database, user.id);
    return await planInvoicePdf(deps, plan?.submission_id ?? null, paymentId);
  } catch { log("player_invoice_failed"); return json({ error: "Your invoice could not be opened. Try again." }, 500); }
}

/**
 * One plan's issued invoice PDF, or 404 (no plan, an unknown payment id, a payment of another plan or no stored PDF all answer the same). The caller has already decided which plan
 * the signed-in account may read: the player's own (above) or, issue #270, a linked child's for a parent (`parentInvoicePdf`). Throws on a read failure; the caller answers 500.
 */
export async function planInvoicePdf(deps: Pick<FlowDeps, "database" | "files">, submissionId: string | null, paymentId: string): Promise<Response> {
  if (!submissionId || !ID.test(paymentId)) return json({ error: "Not found." }, 404);
  const row = await deps.database.prepare("SELECT pdf_key, invoice_number FROM plan_invoices WHERE payment_id = ? AND submission_id = ? AND pdf_key IS NOT NULL")
    .bind(paymentId, submissionId).first<{ pdf_key: string; invoice_number: string | null }>();
  const object = row && deps.files ? await deps.files.get(row.pdf_key) : null;
  if (!row || !object) return json({ error: "Not found." }, 404);
  return new Response(object.body, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${invoiceFileName(row.invoice_number)}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox" } });
}

/* ---------- VAT reviewer (decision Q6) ---------- */

/** An active admin with the VAT reviewer flag, read from the database on every request. */
export async function isVatReviewer(database: D1Database, accountId: string): Promise<boolean> {
  return (await database.prepare("SELECT 1 AS ok FROM account WHERE id = ? AND role = 'admin' AND status = 'active' AND is_vat_reviewer = 1").bind(accountId).first()) !== null;
}

export type VatQueueRow = { id: string; playerName: string; playerEmail: string; status: string; statusLabel: string; country: string; billingCountry: string | null; waiting: number; createdAt: string };
/** The Potential VAT offers still waiting for the tick, oldest first. On-hold registrations are left out. */
export async function vatQueue(database: D1Database): Promise<VatQueueRow[]> {
  const { results } = await database.prepare(`SELECT s.id, s.status, s.player_email, s.answers_json, p.country, p.created_at, d.country AS billing_country,
      (SELECT COUNT(*) FROM plan_invoices i WHERE i.submission_id = s.id AND i.status = 'waiting_vat') AS waiting
    FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id LEFT JOIN invoice_details d ON d.submission_id = s.id
    WHERE s.flow_version = 2 AND s.status != 'rejected' AND ${vatStateSql("p")} = 'potential' AND p.vat_decision IS NULL ORDER BY waiting DESC, p.created_at, s.id`)
    .all<{ id: string; status: string; player_email: string; answers_json: string; country: string; created_at: string; billing_country: string | null; waiting: number }>();
  return results.map(row => ({
    id: row.id, playerName: nameOf(row as unknown as PlanRow), playerEmail: row.player_email, status: row.status, statusLabel: isPlanStatus(row.status) ? PLAN_STATUS_LABEL[row.status] : row.status,
    country: countryName(row.country), billingCountry: row.billing_country ? countryName(row.billing_country) : null, waiting: row.waiting, createdAt: row.created_at,
  }));
}

/**
 * POST /api/approvals/[id]/vat `{ decision: "vat" | "no_vat" }`: the VAT reviewer's tick on a Potential VAT offer, once per offer (decision Q15). The price never changes; the
 * waiting invoices are issued after, with or without the VAT split. The evidence row is the claim.
 */
export async function decideVat(request: Request, deps: FlowDeps, user: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active") return json({ error: "Sign in required." }, 401);
    if (user.mustChangePassword || !(await canWithSettings(deps.database, user, "vat.review"))) return json({ error: "Only a VAT reviewer can decide VAT." }, 403);
    if (!ID.test(id)) return json({ error: "Registration not found." }, 404);
    const parsed = vatDecisionSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Choose VAT or No VAT." }, 400);
    const database = deps.database, at = iso((deps.now ?? Date.now)()), eventId = crypto.randomUUID(), decision = parsed.data.decision;
    const open = `EXISTS (SELECT 1 FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = ? AND s.flow_version = 2 AND ${vatStateSql("p")} = 'potential' AND p.vat_decision IS NULL)`;
    const results = await database.batch([
      database.prepare(`INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'vat_decided',?,? WHERE ${open}`).bind(eventId, id, at, user.id, JSON.stringify({ decision }), id),
      database.prepare("UPDATE payment_plans SET vat_state = 'potential', vat_decision = ?, vat_decided_at = ?, vat_decided_by = ?, updated_at = ? WHERE submission_id = ? AND vat_decision IS NULL AND EXISTS (SELECT 1 FROM plan_events WHERE id = ?)")
        .bind(decision, at, user.id, at, id, eventId),
    ]);
    if (results[0].meta.changes !== 1) return json({ error: (await loadPlan(database, id)) ? "VAT is already decided for this offer, or it is not a Potential VAT offer." : "Registration not found." }, 409);
    const work = processInvoices(deps, id);
    if (deps.defer) deps.defer(work); else await work;
    return json({ ok: true, decision });
  } catch { log("vat_decision_failed"); return json({ error: "The VAT decision could not be saved. Try again." }, 500); }
}

/**
 * PUT /api/users/[id]/vat-reviewer `{ enabled }`: as the funds reviewer flag (review item 1 of plan 0108). Only an active funds reviewer grants or removes it, never on their own
 * account, and only an active admin can hold it.
 */
const fundsReviewer = async (database: D1Database, accountId: string) => (await database.prepare("SELECT 1 FROM account WHERE id = ? AND role = 'admin' AND status = 'active' AND is_funds_reviewer = 1").bind(accountId).first()) !== null;
/** Whether `viewer` may change the VAT reviewer flag of account `id` (the user page shows the switch only then). */
export const canSetVatReviewer = async (database: D1Database, viewerId: string, id: string) => viewerId !== id && await fundsReviewer(database, viewerId);
export async function setVatReviewer(request: Request, database: D1Database, actor: { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null, id: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!actor || actor.status !== "active") return json({ error: "Sign in required." }, 401);
    if (actor.mustChangePassword || !(await canWithSettings(database, actor, "funds.review"))) return json({ error: "Only a funds reviewer can grant or remove this permission." }, 403);
    if (actor.id === id) return json({ error: "You cannot change your own VAT reviewer permission. Ask a funds reviewer." }, 403);
    const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
    if (!body || typeof body.enabled !== "boolean" || !ID.test(id)) return json({ error: "Invalid request." }, 400);
    const done = await database.prepare(`UPDATE account SET is_vat_reviewer = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ? ${body.enabled ? "AND role = 'admin' AND status = 'active'" : ""}`).bind(body.enabled ? 1 : 0, id).run();
    if (done.meta.changes !== 1) return json({ error: "Only an active admin can be a VAT reviewer." }, 409);
    await audit(actor.id, "user.vat_reviewer_changed", id, { after: String(body.enabled) }, database).catch(() => log("audit_failed"));
    return json({ ok: true, enabled: body.enabled });
  } catch { log("vat_reviewer_failed"); return json({ error: "The setting could not be saved." }, 500); }
}
