import { CHILD_ID, isPendingStatus, parentDocuments, parentPayment, parentReadiness, parentStage } from "@/lib/parent-view";
import type { ParentChildView, ParentPaymentFacts } from "@/lib/parent-view";
import { applicantName } from "@/lib/player-approvals";
import { secondPaymentOverdue } from "@/lib/payment-plan";
import { readinessScore } from "@/lib/readiness";
import { cvSummary } from "./cv";
import { storedProfile } from "./ghl-copy";
import type { GhlConfig } from "./ghl";
import { planInvoicePdf, playerInvoices } from "./invoices";
import { hasStoredLetter, readStoredLetter } from "./letter-store";
import { partsOf } from "./membership";
import { ownContactId } from "./own-contact";
import { LETTER_FILE, instalmentTitle, nameOf, offerToday, playerFlowRecord, playerPlan, secondPayment } from "./payment-flow";
import type { FlowDeps, PlanRow } from "./payment-flow";
import { readLiveState, readPlayerStage } from "./player-stage";
import { playerTasks } from "./player-tasks";
import { videoSummary } from "./videos";
import { can } from "@/lib/permissions";

/**
 * Issue #270: the parent's read-only view of each linked child, and the parent's own file routes (the Acceptance Letter and the child's issued invoices).
 * Every read starts from `parent_links` for the signed-in parent (never an id the parent chose alone): a child id that is not linked to this parent answers 404, as an unknown one.
 * The child's facts come from the same readers as the player's own pages (the newest new-flow plan, `partsOf`, `secondPayment`, `readinessScore`, the stage store, `playerInvoices`,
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

/** The highlight video link of the D1 contact copy (the player's Home counts it as a done video). D1 only: with no stored field list GHL would be asked, so it counts as none. */
async function storedVideo(database: D1Database, contactId: string): Promise<boolean> {
  if (!(await database.prepare("SELECT 1 FROM ghl_fields LIMIT 1").first())) return false;
  const stored = await storedProfile({ token: "", locationId: "", contactType: "", readOnly: true } satisfies GhlConfig, database, contactId);
  return !!stored?.player.videoUrl;
}

async function paymentFacts(database: D1Database, plan: PlanRow | null, zone: string, nowMs: number): Promise<ParentPaymentFacts> {
  if (!plan) return { kind: "none" };
  if (plan.status !== "funds_received") return isPendingStatus(plan.status) ? { kind: "pending", status: plan.status } : { kind: "on_hold" };
  const [parts, second] = await Promise.all([partsOf(database, plan), secondPayment(database, plan)]);
  const late = second && second.dueOn && secondPaymentOverdue({ second: { dueOn: second.dueOn, recorded: !!second.recordedAt } }, offerToday(plan, zone, nowMs))
    ? { title: instalmentTitle(second), amountMinor: Math.max(second.amountMinor - second.recordedMinor, 0), dueOn: second.dueOn } : null;
  return { kind: "paid", ...parts, overdue: late };
}

async function childView(deps: Deps, child: { id: string; accountName: string }): Promise<ParentChildView> {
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
    const [record, tasks, contactId] = await Promise.all([playerFlowRecord(database, child.id), playerTasks(database, child.id), ownContactId(database, child.id)]);
    const [cv, video, ghlVideo] = contactId ? await Promise.all([cvSummary(database, contactId), videoSummary(database, contactId), storedVideo(database, contactId).catch(() => false)]) : [null, null, false];
    return parentReadiness(readinessScore({ onboarding: (record?.status ?? null) as Parameters<typeof readinessScore>[0]["onboarding"], cv: cv?.status ?? null, cvPortal: !!cv?.portalFlow, video: video?.status ?? null, ghlVideo, tasks }));
  }) : null;
  return {
    id: child.id, name: (plan && nameOf(plan)) || child.accountName,
    payment, readiness, stage, documents: documents ?? { letter: null, invoices: [] },
  };
}

/** /parent: one view per linked child, by name. Each block fails alone (null, an event name logged); an unreadable child list throws for the page. */
export async function parentView(deps: Deps, parentId: string): Promise<ParentChildView[]> {
  const { results } = await deps.database.prepare(`SELECT a.id, a.name, (SELECT answers_json FROM onboarding_submissions WHERE player_account_id = a.id ORDER BY submitted_at DESC, rowid DESC LIMIT 1) AS answers_json
    FROM parent_links l JOIN account a ON a.id = l.player_account_id WHERE l.parent_account_id = ? AND a.role = 'player' ORDER BY a.name, a.id`).bind(parentId).all<{ id: string; name: string; answers_json: string | null }>();
  return Promise.all(results.map(row => {
    let accountName = row.name;
    try { if (row.answers_json) accountName = applicantName(JSON.parse(row.answers_json) as { firstName: string; lastName: string }) || accountName; } catch { /* the account name stays */ }
    return childView(deps, { id: row.id, accountName });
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
