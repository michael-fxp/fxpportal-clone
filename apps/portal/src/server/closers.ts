import { z } from "zod";
import { withDefaults } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { canUseCloserDashboard } from "@/lib/hubs";
import { CLOSER_TAB_VALUES, remainingBalance } from "@/lib/closers";
import { journeyAssets } from "./journey-assets";
import type { CloserListing, CloserPlayerDetail, CloserPlayerRow, CloserTab } from "@/lib/closers";
import { minorToDecimal, summarize } from "@/lib/payments";
import { canManagePaymentLink, canSendPaymentLink, linkBalanceMinor, paymentLinkState } from "@/lib/payment-link";
import type { PaymentLinkSummary } from "@/lib/payment-link";
import { applicantName, reviewGroups } from "@/lib/player-approvals";
import type { RegistrationStatus } from "@/lib/player-approvals";
import { requireSameOrigin } from "./security";
import { withinRateLimit } from "./onboarding";
import { LEDGER_CURRENCY, LEDGER_TOTAL, loadLedger } from "./payments-ledger";
import { newFlowSummary } from "./new-flow-summary";
import { packageLabel } from "@/lib/payment-plan";
import { can } from "@/lib/permissions";
import { containsSql, searchTerm } from "./sql-text";

/**
 * Closer Dashboard API (plan 0031): the signed-in closer's players with their approval status and balance, and one player's read-only summary.
 * Every handler checks, in order: not cross-site, a session (401), an active admin or closer who has finished the first password change (403), and a
 * per-account rate limit. A closer only ever receives rows they submitted: the filter is in the query, not the page, and another closer's id answers 404.
 * Admins see every submission and may filter by closer. Receipts and approver names are not returned. Errors are generic; logs carry an event name only.
 */
export type CloserViewer = { id: string; email: string; name: string; role: string; status: string; mustChangePassword: boolean };
export type CloserDeps = {
  database: D1Database;
  /** The signed-in account for this request, or null without a valid session. */
  session: (request: Request) => Promise<CloserViewer | null>;
  now?: () => number;
};

const RATE_LIMIT = 600;
export const json = (body: Record<string, unknown>, status: number) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export const denied = (status: number, error: string) => json({ error }, status);
export const log = (event: string) => console.error(JSON.stringify({ event }));
export const ID = /^[A-Za-z0-9-]{1,64}$/;

/** True when this account may use the dashboard right now. */
export const canOpenCloserDashboard = (user: Pick<CloserViewer, "role" | "status" | "mustChangePassword">) => user.status === "active" && !user.mustChangePassword && canUseCloserDashboard(user.role);

/** The checks every Closer Dashboard handler runs first (also used by the payments handlers, plan 0037): the viewer, or the response to send. */
export async function gate(request: Request, deps: CloserDeps) {
  try {
    if (request.method !== "GET") requireSameOrigin(request);
    else if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) throw new Response("Forbidden", { status: 403 });
  } catch { return denied(403, "Forbidden."); }
  const user = await deps.session(request);
  if (!user || user.status !== "active") return denied(401, "Sign in required.");
  if (!canOpenCloserDashboard(user)) return denied(403, "The Closer Dashboard is for admins and closers.");
  if (!(await withinRateLimit(deps.database, user.id, (deps.now ?? Date.now)(), "closers", RATE_LIMIT))) return denied(429, "Too many requests. Try again later.");
  return { user };
}

const SEARCH = `(${[
  "s.player_email", "COALESCE(s.guardian_email, '')",
  "trim(COALESCE(json_extract(s.answers_json, '$.firstName'), '') || ' ' || COALESCE(json_extract(s.answers_json, '$.lastName'), ''))",
  "COALESCE(json_extract(s.answers_json, '$.program'), '')",
].map(column => containsSql(column)).join(" OR ")})`;

/**
 * Amounts are stored as plain decimals ("1200.50"), so SQLite can compare them. Both must be given for a balance to exist. The price and its currency come from the
 * payments ledger while it holds a price (so an admin's price edit shows, plan 0049), else from the answers as typed, like the Approvals queue.
 */
const OLD_TOTAL = `COALESCE(${LEDGER_TOTAL}, json_extract(s.answers_json, '$.totalPrice'))`, OLD_PAID = "json_extract(s.answers_json, '$.amountPaid')";
/**
 * Review item 9: a new-flow registration (flow_version 2) keeps its money in payment_plans and plan_payments, in euro cents: the price is the bank transfer price, or the standard
 * price once a card payment is recorded, and paid is the recorded total (the rule of `newFlowSummary`, which the rows and the detail use).
 */
const NF_PRICE = `(SELECT CASE WHEN EXISTS (SELECT 1 FROM plan_payments pp WHERE pp.submission_id = p.submission_id AND pp.recorded_at IS NOT NULL AND pp.rejected_at IS NULL AND pp.method = 'card')
  THEN p.standard_price_minor WHEN p.paid_in_full_at IS NOT NULL AND p.saving_minor = 0 AND p.standard_price_minor > 0 THEN p.standard_price_minor ELSE p.bt_price_minor END FROM payment_plans p WHERE p.submission_id = s.id)`;
const NF_PAID = "(SELECT COALESCE(SUM(pp.amount_minor), 0) FROM plan_payments pp WHERE pp.submission_id = s.id AND pp.recorded_at IS NOT NULL AND pp.rejected_at IS NULL)";
const TOTAL = `CASE WHEN s.flow_version = 2 THEN ${NF_PRICE} / 100.0 ELSE ${OLD_TOTAL} END`, PAID = `CASE WHEN s.flow_version = 2 THEN ${NF_PAID} / 100.0 ELSE ${OLD_PAID} END`;
const CURRENCY = `CASE WHEN s.flow_version = 2 THEN 'EUR' WHEN ${LEDGER_TOTAL} IS NOT NULL THEN ${LEDGER_CURRENCY} ELSE json_extract(s.answers_json, '$.currency') END`;
const OUTSTANDING = `((s.status = 'approved' AND COALESCE(${OLD_TOTAL}, '') <> '' AND COALESCE(${OLD_PAID}, '') <> '' AND CAST(${OLD_TOTAL} AS REAL) > CAST(${OLD_PAID} AS REAL))
  OR (s.flow_version = 2 AND s.status = 'funds_received' AND ${NF_PRICE} > ${NF_PAID}))`;
/** A submission the closer has already corrected and resent is replaced by the new one, so it drops out of the list. */
const NOT_REPLACED = "NOT EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id)";
const TAB_SQL: Record<CloserTab, string> = {
  all: "1 = 1",
  // New flow: Proof uploaded and the card statuses wait on the team; Funds received is the new flow's approved registration (go-live maps it later, item 19).
  pending: "s.status IN ('pending_review', 'changes_requested', 'proof_uploaded', 'card_requested', 'card_link_sent')",
  approved: "s.status IN ('approved', 'funds_received')",
  outstanding: OUTSTANDING,
};

const listQuery = z.object({
  tab: z.enum(CLOSER_TAB_VALUES).default("all"),
  q: searchTerm(),
  closer: z.string().regex(ID).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

type ListRow = { id: string; player_email: string; status: RegistrationStatus; flow_version: number; submitted_at: string; first_name: string | null; last_name: string | null; program: string | null; currency: string | null; total: string | null; paid: string | null; closer_name: string | null; closer_email: string | null };

/** The closer's players, one tab at a time, with search and paging; the count of every tab (and of submissions sent back for changes, for the dashboard card, plan 0050); for admins, the closer filter. */
export async function listCloserPlayers(request: Request, deps: CloserDeps) {
  try {
    const denial = await gate(request, deps);
    if (denial instanceof Response) return denial;
    const { user } = denial, admin = can(user, "registrations.all");
    const parsed = listQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!parsed.success) return denied(400, "Invalid request.");
    const { tab, q, closer, page, pageSize } = parsed.data;
    const db = deps.database;
    // The scope: a closer is always limited to their own submissions; an admin may narrow to one closer.
    const scope = [NOT_REPLACED, "s.purged_at IS NULL"], scopeBinds: string[] = [];
    if (!admin) { scope.push("s.submitted_by_user_id = ?"); scopeBinds.push(user.id); }
    else if (closer) { scope.push("s.submitted_by_user_id = ?"); scopeBinds.push(closer); }
    const term = q || undefined;
    const where = [...scope, TAB_SQL[tab], ...(term ? [SEARCH] : [])].join(" AND ");
    const binds = [...scopeBinds, ...(term ? [term, term, term, term] : [])];
    const scopeWhere = scope.join(" AND ");
    const [{ results }, total, counts, closers] = await Promise.all([
      db.prepare(`SELECT s.id, s.player_email, s.status, s.flow_version, s.submitted_at, json_extract(s.answers_json, '$.firstName') AS first_name, json_extract(s.answers_json, '$.lastName') AS last_name,
          json_extract(s.answers_json, '$.program') AS program, ${CURRENCY} AS currency, ${TOTAL} AS total, ${PAID} AS paid, c.name AS closer_name, s.submitted_by_email AS closer_email
        FROM onboarding_submissions s LEFT JOIN account c ON c.id = s.submitted_by_user_id WHERE ${where} ORDER BY s.submitted_at DESC, s.id DESC LIMIT ? OFFSET ?`)
        .bind(...binds, pageSize, (page - 1) * pageSize).all<ListRow>(),
      db.prepare(`SELECT COUNT(*) AS n FROM onboarding_submissions s WHERE ${where}`).bind(...binds).first<{ n: number }>(),
      db.prepare(`SELECT COUNT(*) AS everyone, SUM(CASE WHEN ${TAB_SQL.pending} THEN 1 ELSE 0 END) AS pending, SUM(CASE WHEN ${TAB_SQL.approved} THEN 1 ELSE 0 END) AS approved,
          SUM(CASE WHEN ${OUTSTANDING} THEN 1 ELSE 0 END) AS outstanding, SUM(CASE WHEN s.status = 'changes_requested' THEN 1 ELSE 0 END) AS changes_requested
          FROM onboarding_submissions s WHERE ${scopeWhere}`).bind(...scopeBinds)
        .first<{ everyone: number; pending: number | null; approved: number | null; outstanding: number | null; changes_requested: number | null }>(),
      admin ? db.prepare("SELECT DISTINCT c.id AS id, c.name AS name FROM onboarding_submissions s JOIN account c ON c.id = s.submitted_by_user_id ORDER BY c.name COLLATE NOCASE, c.id").all<{ id: string; name: string }>() : Promise.resolve({ results: [] as { id: string; name: string }[] }),
    ]);
    const summaries = new Map(await Promise.all(results.filter(row => row.flow_version === 2).map(async row => [row.id, await newFlowSummary(db, row.id)] as const)));
    const rows: CloserPlayerRow[] = results.map(row => {
      const flow = summaries.get(row.id);
      const money = flow ? { currency: flow.currency, totalPrice: minorToDecimal(flow.priceMinor), amountPaid: minorToDecimal(flow.verifiedMinor) }
        : { currency: row.currency ?? "", totalPrice: row.total == null ? "" : String(row.total), amountPaid: row.paid == null ? "" : String(row.paid) };
      return {
        id: row.id, playerName: applicantName({ firstName: row.first_name ?? "", lastName: row.last_name ?? "" }), playerEmail: row.player_email, program: flow ? packageLabel(flow.package) : row.program ?? "",
        status: row.status, submittedAt: row.submitted_at, ...money, remaining: remainingBalance(money) ?? null, closerName: row.closer_name ?? row.closer_email ?? "",
      };
    });
    const body: CloserListing = {
      rows, total: total?.n ?? 0, page, pageSize,
      counts: { all: counts?.everyone ?? 0, pending: counts?.pending ?? 0, approved: counts?.approved ?? 0, outstanding: counts?.outstanding ?? 0, changesRequested: counts?.changes_requested ?? 0 },
      closers: closers.results, isAdmin: admin,
    };
    return json(body, 200);
  } catch {
    log("closer_players_list_failed");
    return denied(500, "Players could not be loaded. Try again.");
  }
}

/** One player's summary. A closer asking for someone else's submission gets the same 404 as for an id that does not exist. */
export async function getCloserPlayer(request: Request, deps: CloserDeps, id: string) {
  try {
    const denial = await gate(request, deps);
    if (denial instanceof Response) return denial;
    const { user } = denial, admin = can(user, "registrations.all");
    if (!ID.test(id)) return denied(404, "Player not found.");
    const row = await deps.database.prepare(`SELECT s.id, s.status, s.flow_version, s.ghl_contact_id, s.answers_json, s.submitted_at, s.decided_at, s.decision_reason, s.submitted_by_user_id, s.submitted_by_email, c.name AS closer_name,
        EXISTS (SELECT 1 FROM onboarding_submissions r WHERE r.resubmitted_from = s.id) AS replaced
      FROM onboarding_submissions s LEFT JOIN account c ON c.id = s.submitted_by_user_id WHERE s.id = ?`).bind(id)
      .first<{ id: string; status: RegistrationStatus; flow_version: number; ghl_contact_id: string | null; answers_json: string; submitted_at: string; decided_at: string | null; decision_reason: string | null; submitted_by_user_id: string | null; submitted_by_email: string | null; closer_name: string | null; replaced: number }>();
    if (!row || (!admin && row.submitted_by_user_id !== user.id)) return denied(404, "Player not found.");
    const answers = withDefaults(JSON.parse(row.answers_json) as Partial<OnboardingAnswers>);
    const flow = row.flow_version === 2 ? await newFlowSummary(deps.database, id) : null;
    const ledger = summarize(await loadLedger(deps.database, id));
    const money = flow ? { currency: flow.currency, totalPrice: minorToDecimal(flow.priceMinor), amountPaid: minorToDecimal(flow.verifiedMinor) }
      : ledger.priceMinor > 0 ? { currency: ledger.currency, totalPrice: minorToDecimal(ledger.priceMinor), amountPaid: answers.amountPaid } : answers;
    const remaining = remainingBalance(money) ?? null;
    // Issue #718: a new-flow registration's answers keep the old program name and empty payment fields (the plan row holds the money), so the summary reads the plan.
    const shown = flow ? { ...answers, program: packageLabel(flow.package), paymentPlan: flow.paymentOption, currency: flow.currency, totalPrice: minorToDecimal(flow.priceMinor), amountPaid: flow.verifiedMinor > 0 ? minorToDecimal(flow.verifiedMinor) : "" } : answers;
    // The payment link (plan 0067): the newest one's state (never its token) and whether this viewer may send another. A submission a correction has replaced has no link to send.
    const link = await deps.database.prepare("SELECT sent_at, send_error, used_at, revoked_at, expires_at, payment_url FROM payment_links WHERE submission_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").bind(id)
      .first<{ sent_at: string | null; send_error: string | null; used_at: string | null; revoked_at: string | null; expires_at: string; payment_url: string | null }>();
    const latest: PaymentLinkSummary | null = link ? { state: paymentLinkState(link, (deps.now ?? Date.now)()), sentAt: link.sent_at, expiresAt: link.expires_at, usedAt: link.used_at, paymentUrl: link.payment_url } : null;
    const detail: CloserPlayerDetail = {
      id: row.id, status: row.status, submittedAt: row.submitted_at, decidedAt: row.decided_at,
      decisionReason: row.status === "changes_requested" || row.status === "rejected" ? row.decision_reason : null,
      closerName: row.closer_name ?? row.submitted_by_email ?? "", canResubmit: row.status === "changes_requested" && row.replaced === 0 && row.submitted_by_user_id === user.id,
      groups: reviewGroups(shown, ledger), remaining, currency: money.currency,
      plan: flow ? { priceMinor: flow.priceMinor, verifiedMinor: flow.verifiedMinor, remainingMinor: flow.remainingMinor } : null,
      ...await journeyAssets(deps.database, row.ghl_contact_id),
      paymentLink: { canSend: row.flow_version !== 2 && canManagePaymentLink(user, row.submitted_by_user_id) && canSendPaymentLink({ status: row.status, remainingMinor: linkBalanceMinor(ledger), replaced: row.replaced !== 0 }), latest },
    };
    return json(detail, 200);
  } catch {
    log("closer_player_failed");
    return denied(500, "The player could not be loaded. Try again.");
  }
}
