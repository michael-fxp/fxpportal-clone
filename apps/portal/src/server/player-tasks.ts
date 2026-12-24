import { actorIdOf } from "@/lib/portal-context";
import { PLAYER_RULES, RULES_VERSION, WELCOME_VIDEO_SETTING, playerTaskSchema } from "@/lib/player-tasks";
import { playerEmbedUrl } from "@/lib/video-link";
import type { PlayerTask, PlayerTasksView } from "@/lib/player-tasks";
import { NEW_FLOW_OPEN } from "@/lib/player-wizard";
import { workOpen } from "@/lib/invoice";
import { applicantName } from "@/lib/player-approvals";
import { whatsappNumber } from "@/lib/onboarding";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { requireSameOrigin } from "./security";
import { can } from "@/lib/permissions";

/**
 * Steps 1 to 5 of the new payment flow on the server (plan 0108, review item 10): the stored tasks (details confirmed, rules ticked; the welcome video is no task since issue #179) for the wizard, and
 * POST /api/player/tasks. Only for the signed-in player's own newest registration, a new-flow one at Proof uploaded or Funds received. Each completion is stored once (the first
 * time wins) and written to the evidence log (`plan_events`, kind `task_completed`). Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const TASK_KEY: Record<PlayerTask, "details" | "rules"> = { confirm_details: "details", rules: "rules" };

/** The welcome video's embed address (the `welcome_video_url` setting), or null: the welcome step reads it here (issue #179), the Homes in `server/welcome-video.ts`. Never throws. */
export async function readWelcomeVideoUrl(database: D1Database): Promise<string | null> {
  try { return playerEmbedUrl((await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(WELCOME_VIDEO_SETTING).first<{ value: string }>())?.value); }
  catch { log("welcome_video_read_failed"); return null; }
}

type Registration = { id: string; flow_version: number; status: string; answers_json: string; payer_name: string | null; payer_email: string | null; payer_whatsapp: string | null; terms_accepted_at: string | null; details: number };
/** The account's newest registration with its plan (null without one). */
const newest = (database: D1Database, accountId: string) => database.prepare(`SELECT s.id, s.flow_version, s.status, s.answers_json, p.payer_name, p.payer_email, p.payer_whatsapp, p.terms_accepted_at,
  EXISTS (SELECT 1 FROM invoice_details d WHERE d.submission_id = s.id) AS details
  FROM onboarding_submissions s LEFT JOIN payment_plans p ON p.submission_id = s.id WHERE s.player_account_id = ? ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<Registration>();
// Issue #180: the Terms of Service are accepted with the proof (or not at all for a card link a funds reviewer issued), so they no longer gate Steps 1 to 5; the status does.
// Issue #176: the steps stay locked until the invoice details are sent (the compulsory screen comes first).
const open = (row: Registration | null): row is Registration => !!row && row.flow_version === 2 && NEW_FLOW_OPEN.includes(row.status) && row.details === 1;

/** The wizard's view of the three stored tasks, or null when the old steps apply (an old-flow registration, or a new-flow one before the payment check). Never throws. */
export async function playerTasks(database: D1Database, accountId: string): Promise<PlayerTasksView | null> {
  try {
    const row = await newest(database, accountId);
    if (!open(row)) return null;
    const [{ results }, videoUrl] = await Promise.all([
      database.prepare("SELECT task, completed_at FROM player_tasks WHERE submission_id = ? AND task IN ('confirm_details', 'rules')").bind(row.id).all<{ task: PlayerTask; completed_at: string }>(),
      readWelcomeVideoUrl(database),
    ]);
    const done = Object.fromEntries(results.map(task => [TASK_KEY[task.task], task.completed_at])) as Partial<Record<"details" | "rules", string>>;
    let answers: Partial<OnboardingAnswers> = {};
    try { answers = JSON.parse(row.answers_json) as Partial<OnboardingAnswers>; } catch { /* shown empty */ }
    const confirm = [
      { label: "Name", value: applicantName({ firstName: answers.firstName ?? "", lastName: answers.lastName ?? "" }) },
      { label: "Email", value: answers.playerEmail ?? "" },
      { label: "WhatsApp", value: whatsappNumber({ phoneCountry: answers.phoneCountry ?? "", whatsappNational: answers.whatsappNational ?? "" }) || answers.whatsappNational || "" },
      ...(row.payer_name ? [{ label: "Payer", value: [row.payer_name, row.payer_email].filter(Boolean).join(", ") }] : []),
    ];
    return { details: done.details ?? null, rules: done.rules ?? null, videoUrl, confirm,
      // Issue #366: the CV and footage are open from Proof uploaded with the invoice details (`open` above); the payment row is done only once the funds are confirmed.
      workOpen: workOpen({ flowVersion: row.flow_version, status: row.status, invoiceDetails: row.details === 1 }), fundsReceived: row.status === "funds_received" };
  } catch { log("player_tasks_read_failed"); return null; }
}

/** POST /api/player/tasks: `{ task: "confirm_details" }` or `{ task: "rules", version, ticked: [every rule id] }`. */
export async function completePlayerTask(request: Request, deps: { database: D1Database; now?: () => number }, user: { id: string; actorId?: string; role: string; status: string } | null): Promise<Response> {
  try {
    try { requireSameOrigin(request); } catch { return json({ error: "Forbidden." }, 403); }
    if (!user || user.status !== "active" || !can(user, "player.self")) return json({ error: "Sign in required." }, 401);
    const parsed = playerTaskSchema.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, 400);
    const database = deps.database, row = await newest(database, user.id);
    if (!open(row)) return json({ error: "This step opens after your payment is sent and your invoice details are in." }, 409);
    const body = parsed.data, at = new Date((deps.now ?? Date.now)()).toISOString();
    const detail = body.task === "rules" ? { version: RULES_VERSION, ticked: PLAYER_RULES.map(rule => rule.id) } : {};
    // The evidence first, only while the task is not stored yet; then the task. A second click (or two at once) stores and logs nothing more.
    const results = await database.batch([
      database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) SELECT ?,?,?,'task_completed',?,? WHERE NOT EXISTS (SELECT 1 FROM player_tasks WHERE submission_id = ? AND task = ?)")
        .bind(crypto.randomUUID(), row.id, at, actorIdOf(user), JSON.stringify({ task: body.task, ...detail }), row.id, body.task),
      database.prepare("INSERT INTO player_tasks(submission_id, account_id, task, completed_at, detail_json) VALUES (?,?,?,?,?) ON CONFLICT(submission_id, task) DO NOTHING").bind(row.id, user.id, body.task, at, JSON.stringify(detail)),
    ]);
    return json({ ok: true, task: body.task, stored: results[1].meta.changes === 1 });
  } catch { log("player_task_failed"); return json({ error: "This step could not be saved. Try again." }, 500); }
}
