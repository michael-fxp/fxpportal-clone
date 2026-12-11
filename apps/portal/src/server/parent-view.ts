import { CHILD_ID, isPendingStatus, parentAgreedLine, parentDocuments, parentPayment, parentReadiness, parentStage } from "@/lib/parent-view";
import type { ParentActions, ParentChildView, ParentPaymentFacts } from "@/lib/parent-view";
import { applicantName } from "@/lib/player-approvals";
import { secondPaymentOverdue } from "@/lib/payment-plan";
import { planInvoicePdf, playerInvoices } from "./invoices";
import { hasStoredLetter, readStoredLetter } from "./letter-store";
import { partsOf } from "./membership";
import { LETTER_FILE, PARENT_TERMS_NOTICE, PARENT_TERMS_NOTICE_TITLE, instalmentTitle, nameOf, offerToday, planPaymentScreen, planProofUpload, playerPlan, secondPayment, termsAcceptance } from "./payment-flow";
import type { FlowDeps, PaymentScreen, PlanRow } from "./payment-flow";
import { PAYMENT_ONLY, TERMS_VERSION } from "@/lib/payment-plan";
import { INVOICE_GATE_STATUSES, INVOICE_TERMS_REQUIRED } from "@/lib/invoice";
import { requireSameOrigin } from "./security";
import { readLiveState, readPlayerStage } from "./player-stage";
import { accountReadiness } from "./staff-readiness";
import { can } from "@/lib/permissions";

/**
 * Issue #270: the parent's read-only view of each linked child, and the parent's own file routes (the Acceptance Letter and the child's issued invoices).
 * Every read starts from `parent_links` for the signed-in parent (never an id the parent chose alone): a child id that is not linked to this parent answers 404, as an unknown one.
 * The child's facts come from the same readers as the player's own pages (the newest new-flow plan, `partsOf`, `secondPayment`, `readinessScore` through `accountReadiness`, the stage store, `playerInvoices`,
 * the stored letter). Nothing here writes (the player's `requestLock` logs an event; the parent view reads the overdue state without it), reads GHL, or logs more than an event name.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const guard = <T>(event: string, work: () => Promise<T>): Promise<T | null> => work().catch(() => { log(event); return null; });
type Deps = { database: D1Database; zone: string; now?: () => number };

/** True only when `childId` is a player account linked to this parent. The one access check of every parent read. */
export async function isLinkedChild(database: D1Database, parentId: string, childId: string): Promise<boolean> {
  if (!CHILD_ID.test(childId)) return false;
  return !!(await database.prepare("SELECT 1 FROM parent_links l JOIN account a ON a.id = l.player_account_id WHERE l.parent_account_id = ? AND l.player_account_id = ? AND a.role = 'player'")
    .bind(parentId, childId).first());
}

/** The linked child's newest new-flow plan, or null (not linked, or no new-flow plan). */
export async function linkedChildPlan(database: D1Database, parentId: string, childId: string): Promise<PlanRow | null> {
  return await isLinkedChild(database, parentId, childId) ? playerPlan(database, childId) : null;
}

async function paymentFacts(database: D1Database, plan: PlanRow | null, zone: string, nowMs: number): Promise<ParentPaymentFacts> {
  if (!plan) return { kind: "none" };
  if (plan.status !== "funds_received") return isPendingStatus(plan.status) ? { kind: "pending", status: plan.status } : { kind: "on_hold" };
  const [parts, second] = await Promise.all([partsOf(database, plan), secondPayment(database, plan)]);
  const late = second && second.dueOn && secondPaymentOverdue({ second: { dueOn: second.dueOn, recorded: !!second.recordedAt } }, offerToday(plan, zone, nowMs))
    ? { title: instalmentTitle(second), amountMinor: Math.max(second.amountMinor - second.recordedMinor, 0), dueOn: second.dueOn } : null;
  return { kind: "paid", ...parts, overdue: late };
}

async function childView(deps: Deps, child: { id: string; accountName: string }, parentId: string): Promise<ParentChildView> {
  const database = deps.database, nowMs = (deps.now ?? Date.now)();
  const plan = await guard("parent_view_plan_failed", () => playerPlan(database, child.id));
  const zone = plan?.offer_zone || deps.zone;
  const [payment, live, documents] = await Promise.all([
    guard("parent_view_payment_failed", async () => parentPayment(await paymentFacts(database, plan, deps.zone, nowMs))),
    guard("parent_view_live_failed", () => readLiveState(database, child.id)),
    guard("parent_view_documents_failed", async () => {
      if (!plan) return parentDocuments(child.id, { letterStored: false, parts: 1, invoices: [] });
      const [letterStored, invoices, parts] = await Promise.all([hasStoredLetter(database, plan.submission_id), playerInvoices(database, plan.submission_id), partsOf(database, plan)]);
      return parentDocuments(child.id, { letterStored, parts: parts.parts, invoices: invoices.map(row => ({ paymentId: row.payment_id, number: row.invoice_number, issuedAt: row.issued_at, seq: row.seq })) }, zone);
    }),
  ]);
  const liveAt = live?.newFlow ? live.liveAt : null;
  const stage = liveAt ? await guard("parent_view_stage_failed", async () => parentStage(await readPlayerStage(database, child.id, liveAt), zone, nowMs)) : null;
  const readiness = !liveAt && plan ? await guard("parent_view_readiness_failed", async () => {
    // Issue #250: the same reader as the staff pages, so parent, staff and player see one number.
    return parentReadiness(await accountReadiness(database, child.id));
  }) : null;
  return {
    id: child.id, name: (plan && nameOf(plan)) || child.accountName,
    payment, readiness, stage, documents: documents ?? { letter: null, invoices: [] },
    // QA F2: after a rejected first proof the date is picked again with the next proof (the player's rule), so while Awaiting payment the old pick is only the picker's default, not "done".
    agreed: plan ? parentAgreedLine({ termsAt: plan.terms_accepted_at, termsByParent: plan.terms_accepted_by === parentId,
      pickedOn: plan.second_due_picked_at && plan.status !== "awaiting_payment" ? plan.split_due_date : null, pickedByParent: plan.second_due_picked_by === parentId }, zone) : null,
    termsOpen: !!plan && termsOpenForParent(plan, parentId),
  };
}

/** /parent: one view per linked child, by name. Each block fails alone (null, an event name logged); an unreadable child list throws for the page. */
export async function parentView(deps: Deps, parentId: string): Promise<ParentChildView[]> {
  const { results } = await deps.database.prepare(`SELECT a.id, a.name, (SELECT answers_json FROM onboarding_submissions WHERE player_account_id = a.id ORDER BY submitted_at DESC, rowid DESC LIMIT 1) AS answers_json
    FROM parent_links l JOIN account a ON a.id = l.player_account_id WHERE l.parent_account_id = ? AND a.role = 'player' ORDER BY a.name, a.id`).bind(parentId).all<{ id: string; name: string; answers_json: string | null }>();
  return Promise.all(results.map(row => {
    let accountName = row.name;
    try { if (row.answers_json) accountName = applicantName(JSON.parse(row.answers_json) as { firstName: string; lastName: string }) || accountName; } catch { /* the account name stays */ }
    return childView(deps, { id: row.id, accountName }, parentId);
  }));
}

/* ---------- The parent's file routes ---------- */

const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export type ParentSession = { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null | undefined;

/** The shared gate: a same-site GET by an active parent who has set a password. A staff, closer or player session is refused (403); no session 401. */
function parentGate(request: Request, user: ParentSession): Response | null {
  if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) return json({ error: "Forbidden." }, 403);
  if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
  if (!can(user, "parent.self")) return json({ error: "Forbidden." }, 403);
  return null;
}

/** GET /api/parent/children/<child>/letter: the linked child's stored Acceptance Letter PDF. An unlinked child, no plan or no stored letter all answer 404. */
export async function parentLetterFile(request: Request, deps: Pick<FlowDeps, "database" | "files">, user: ParentSession, childId: string): Promise<Response> {
  const refused = parentGate(request, user);
  if (refused) return refused;
  try {
    const plan = await linkedChildPlan(deps.database, user!.id, childId);
    const object = plan ? await readStoredLetter(deps.database, deps.files, plan.submission_id) : null;
    if (!object) return json({ error: "Not found." }, 404);
    return new Response(object.body, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${LETTER_FILE}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  } catch { log("parent_letter_failed"); return json({ error: "The letter could not be opened. Try again." }, 500); }
}

/** GET /api/parent/children/<child>/invoices/<payment id>: one of the linked child's issued invoices. An unlinked child or another plan's payment answers 404. */
export async function parentInvoicePdf(request: Request, deps: Pick<FlowDeps, "database" | "files">, user: ParentSession, childId: string, paymentId: string): Promise<Response> {
  const refused = parentGate(request, user);
  if (refused) return refused;
  try {
    const plan = await linkedChildPlan(deps.database, user!.id, childId);
    return await planInvoicePdf(deps, plan?.submission_id ?? null, paymentId);
  } catch { log("parent_invoice_failed"); return json({ error: "The invoice could not be opened. Try again." }, 500); }
}

/* ---------- Issue #502 (PR B): the parent's payment screen for an unpaid new-flow registration ---------- */

/**
 * The one plan a parent may pay on, or null. All of these must hold, read again on every request:
 * - the child is a player account linked to this parent (`parent_links`, the same check as every parent read);
 * - the plan is that child's own newest new-flow plan (`playerPlan`: a migrated child has none, so their parent's page is unchanged);
 * - the plan names this parent (`payment_plans.parent_account_id`): the link was made for this registration and not removed since (`unlinkParent` clears it);
 * - the plan is still unpaid (Awaiting payment, Card requested or Card link sent). From Proof uploaded on (the team is checking it, or paid) the parent page is read only again.
 */
export async function parentPayablePlan(database: D1Database, parentId: string, childId: string): Promise<PlanRow | null> {
  const plan = await parentOwnPlan(database, parentId, childId);
  return plan && (PAYMENT_ONLY as readonly string[]).includes(plan.status) ? plan : null;
}

/** The plan this parent is linked to for this child (the first three rules above), whatever its status, or null. The route tells "not yours" (403) from "done already" (409) with it. */
async function parentOwnPlan(database: D1Database, parentId: string, childId: string): Promise<PlanRow | null> {
  if (!(await isLinkedChild(database, parentId, childId))) return null;
  const plan = await playerPlan(database, childId);
  return plan && plan.player_account_id === childId && plan.parent_account_id === parentId ? plan : null;
}

/** A parent session that may act: active, password set, the parent role. The player APIs never see a parent session (`allowParent` is off there), so they stay closed to parents. */
const activeParent = (user: ParentSession): user is NonNullable<ParentSession> => !!user && user.status === "active" && !user.mustChangePassword && can(user, "parent.self");

/**
 * The player's payment screen for one linked child, for /parent. Null (the read-only block shows) unless `parentPayablePlan` allows it and the offer is still open: an expired offer
 * has only the player's reopen request, which stays the player's.
 */
export async function parentPaymentScreen(deps: FlowDeps, user: ParentSession, childId: string): Promise<PaymentScreen | null> {
  if (!activeParent(user)) return null;
  const plan = await parentPayablePlan(deps.database, user.id, childId);
  const screen = plan ? await planPaymentScreen(deps, plan, user.id, "parent") : null;
  return screen && !screen.expired && !screen.reopen && (PAYMENT_ONLY as readonly string[]).includes(screen.status) ? screen : null;
}

/**
 * QA check 1: whether the parent can act on this screen now. They can send a proof (`canUpload`), or pay through an open Shopify card link (Card link sent). Card requested
 * and a proof waiting show the screen with nothing to do, so the page does not say "You can pay".
 */
export const parentCanPay = (screen: Pick<PaymentScreen, "canUpload" | "status" | "card">) => screen.canUpload || (screen.status === "card_link_sent" && !!screen.card.invoiceUrl);
/** Owner decision (11 Dec 2026): the actions open on one child's screen. The Terms and the date go with the proof, so they are open only while a proof can be sent. */
export const parentActions = (screen: Pick<PaymentScreen, "canUpload" | "status" | "card" | "termsOpen" | "secondPick">): ParentActions =>
  ({ pay: parentCanPay(screen), terms: screen.canUpload && screen.termsOpen, pick: screen.canUpload && !!screen.secondPick });

/**
 * QA F1: the Terms are open to the parent on their own when the first payment matched before any proof (an Airwallex auto-match, a card link payment): the state where the
 * player agrees at the invoice details step (`submitInvoiceDetails`, the same `INVOICE_GATE_STATUSES` and Terms check). The plan must name this parent.
 */
const termsOpenForParent = (plan: PlanRow, parentId: string) => plan.parent_account_id === parentId && INVOICE_GATE_STATUSES.includes(plan.status) && !plan.terms_accepted_at;
/**
 * QA N1: why the Terms tick is refused (409), said as it is: agreed already; Awaiting payment, where the Terms go with the proof; otherwise (a card payment on its way) they open
 * once the first payment is confirmed.
 */
export const PARENT_TERMS_AGREED = "The Terms of Service are already agreed.";
export const PARENT_TERMS_WITH_PROOF = "Agree to the Terms of Service with your proof of payment.";
export const PARENT_TERMS_LATER = "You can agree to the Terms of Service once the first payment is confirmed.";
const termsClosed = (plan: PlanRow | null) =>
  !plan || plan.terms_accepted_at ? PARENT_TERMS_AGREED : plan.status === "awaiting_payment" ? PARENT_TERMS_WITH_PROOF : PARENT_TERMS_LATER;

/**
 * POST /api/parent/children/<child>/terms `{ terms }`: the linked parent agrees to the Terms of Service for the child when the payment matched before any proof (QA F1). The same
 * statements as the player's invoice-step tick (`termsAcceptance`), with the parent as the actor and `via: "parent_tick"`. 403 for anything but this child's linked parent on
 * the child's own plan (checked first); then 400 without the current Terms version, 409 when the Terms are not open (already agreed by either, or not in that state). Once only:
 * the statements hold only while the Terms are open, so a race gives one 200. The player gets an in-app notice.
 */
export async function parentAcceptTerms(request: Request, deps: FlowDeps, user: ParentSession, childId: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
    if (!activeParent(user)) return json({ error: "Forbidden." }, 403);
    const plan = await parentOwnPlan(deps.database, user.id, childId);
    if (!plan) return json({ error: "Forbidden." }, 403);
    const body = await request.json().catch(() => null) as { terms?: unknown } | null;
    if (!body || typeof body !== "object" || Object.keys(body).some(key => key !== "terms")) return json({ error: INVOICE_TERMS_REQUIRED, fields: { terms: INVOICE_TERMS_REQUIRED } }, 400);
    if (body.terms !== TERMS_VERSION) return json({ error: INVOICE_TERMS_REQUIRED, fields: { terms: INVOICE_TERMS_REQUIRED } }, 400);
    if (!termsOpenForParent(plan, user.id)) return json({ error: termsClosed(plan) }, 409);
    const at = new Date((deps.now ?? Date.now)()).toISOString(), id = plan.submission_id;
    const gate = `EXISTS (SELECT 1 FROM onboarding_submissions WHERE id = ? AND flow_version = 2 AND status IN (${INVOICE_GATE_STATUSES.map(() => "?").join(", ")}))
      AND EXISTS (SELECT 1 FROM payment_plans WHERE submission_id = ? AND parent_account_id = ?)`;
    const results = await deps.database.batch(termsAcceptance(deps.database, { submissionId: id, actorId: user.id, at, detail: { via: "parent_tick", by: "parent" }, where: gate, binds: [id, ...INVOICE_GATE_STATUSES, id, user.id] }));
    if (results[1].meta.changes !== 1) return json({ error: termsClosed(await parentOwnPlan(deps.database, user.id, childId)) }, 409);
    if (plan.player_account_id) await deps.database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), plan.player_account_id, "payment_parent_terms", PARENT_TERMS_NOTICE_TITLE, PARENT_TERMS_NOTICE, "/player/home", at).run().catch(() => log("parent_terms_notice_failed"));
    return json({ ok: true });
  } catch { log("parent_terms_failed"); return json({ error: "Your answer could not be saved. Try again." }, 500); }
}

/**
 * POST /api/parent/children/<child>/payment/proof: the parent sends the first payment's proof on their linked child's unpaid plan, with the same form and checks as the player's
 * (`planProofUpload`). Refused with 403 for a cross-site request, a non-parent session, a child not linked to this parent, a plan that does not name this parent or is not the
 * child's own; with 409 once the plan is past Awaiting payment (done by the player or the parent, paid, Card requested or Card link sent). The events name the parent as the actor (`by: "parent"`).
 */
export async function parentUploadProof(request: Request, deps: FlowDeps, user: ParentSession, childId: string): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
    if (!activeParent(user)) return json({ error: "Forbidden." }, 403);
    const own = await parentOwnPlan(deps.database, user.id, childId);
    if (!own) return json({ error: "Forbidden." }, 403);
    // Owner decision (11 Dec 2026): the linked parent of a plan that is past the unpaid states (the player or the parent already sent the proof, accepted the Terms and picked the
    // date, or it is paid) is told it is done: 409, nothing written.
    const plan = await parentPayablePlan(deps.database, user.id, childId);
    if (!plan) return json({ error: "A proof of payment cannot be sent now." }, 409);
    return await planProofUpload(request, deps, plan, { id: user.id, parent: true });
  } catch { log("parent_proof_failed"); return json({ error: "Your proof could not be sent. Try again later." }, 500); }
}
