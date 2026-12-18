import { CV_LINK_AUDIT_ACTION, CV_LINK_BATCH, CV_LINK_WRITES_REFUSED, cvLinkEarlySkip, cvLinkSkipCounts, planCvLinkSwitch } from "@/lib/cv-link-switch";
import type { CvLinkCv, CvLinkFailure, CvLinkPlan, CvLinkPlayer, CvLinkPreview, CvLinkRow, CvLinkRun, CvLinkSummary, CvLinkWrites } from "@/lib/cv-link-switch";
import { CvError, approvedCv } from "./cv";
import { hostedCv } from "./cv-redact";
import type { RedactEnv } from "./cv-redact";
import { GhlError } from "./ghl";
import type { GhlConfig } from "./ghl";
import { isPortalOnly } from "./own-contact";
import { EditError, saveCvLink } from "./player-edit";
import { rowToPlayer } from "./players-store";

/*
 * Issue #652 (epic #657): Switch CV links to the portal (Players › Import from GHL). Existing players' GHL CV Link goes from a Google Drive file to the hosted link `<APP_URL>/cv/<id>`,
 * for the players whose hosted link shows a CV, 25 per press. Preview reads only. Update writes each player through the Edit player save (GHL first, then the D1 copy and the
 * `player.edited` row), with one `cv.link_switched` row in the same D1 batch that keeps the old link, so the change can be undone. Each press plans again from D1, so a switched player
 * is "already switched" and a stopped press resumes where it stopped; a second Update changes 0. It sends no email or notice, and never writes under GHL_READ_ONLY or on staging.
 * Logs carry event names and counts only, never a contact ID, name or link.
 */

/** Whether Update may write: not under GHL_READ_ONLY (which includes staging with its GHL switch off), and never on staging, whose GHL location is production's. */
export const cvLinkWrites = (config: Pick<GhlConfig, "readOnly" | "stagingWrites">): CvLinkWrites => config.readOnly ? { allowed: false, reason: "read_only" } : config.stagingWrites ? { allowed: false, reason: "staging" } : { allowed: true };

/** The origin of APP_URL, where the hosted links point. 503 without a usable one, so no link is ever made from a guess. */
export function cvLinkOrigin(appUrl: string | undefined): string {
  try {
    const url = new URL((appUrl ?? "").trim());
    if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
  } catch { /* refused below */ }
  throw new CvError("The portal address (APP_URL) is not set, so no CV link can be made.", 503);
}

/** What the hosted link `/cv/<id>` shows for this player now (the checks of the page itself: `approvedCv`, then `hostedCv`). A read that fails is "unread", never a guess. */
async function cvOf(env: RedactEnv, contactId: string): Promise<CvLinkCv> {
  try {
    const cv = await approvedCv(env.DB, contactId);
    if (!cv?.file_key) return { state: "none" };
    const portalFlow = cv.portal_flow === 1, file = await hostedCv(env, cv);
    if (!file) return { state: "approved", portalFlow, hosted: "unavailable" };
    await file.body.cancel().catch(() => undefined);
    return { state: "approved", portalFlow, hosted: "shown" };
  } catch {
    console.error(JSON.stringify({ event: "cv_link_check_failed" }));
    return { state: "approved", portalFlow: false, hosted: "unread" };
  }
}

type Planned = { plan: CvLinkPlan; names: Map<string, string> };

/**
 * Every player with their GHL CV Link as the D1 copy holds it, planned (`planCvLinkSwitch`). The hosted link is checked only for a player not skipped for an earlier reason, one after
 * the other. Reads only.
 */
async function planSwitch(env: RedactEnv, origin: string): Promise<Planned> {
  const { results } = await env.DB.prepare(`SELECT p.contact_id, p.first_name, p.last_name, p.list_json,
      EXISTS (SELECT 1 FROM player_cvs c WHERE c.contact_id = p.contact_id AND c.status = 'approved' AND c.file_key IS NOT NULL) AS has_cv
    FROM player_contacts p ORDER BY p.contact_id`).all<{ contact_id: string; first_name: string; last_name: string; list_json: string; has_cv: number }>();
  const names = new Map<string, string>(), rows: CvLinkRow[] = [];
  for (const row of results) {
    const player = rowToPlayer(row);
    names.set(row.contact_id, player.name);
    const base: CvLinkRow = { contactId: row.contact_id, inGhl: !isPortalOnly(row.contact_id), link: player.cvUrl.trim(), cv: row.has_cv === 1 ? { state: "approved", portalFlow: false } : { state: "none" } };
    rows.push(cvLinkEarlySkip(base) ? base : { ...base, cv: await cvOf(env, row.contact_id) });
  }
  return { plan: planCvLinkSwitch(rows, origin), names };
}

const summaryOf = ({ plan, names }: Planned, writes: CvLinkWrites): CvLinkSummary => ({
  writes, skipped: cvLinkSkipCounts(plan), skips: plan.skip.map(item => ({ contactId: item.contactId, name: names.get(item.contactId) ?? "", reason: item.reason })),
});

/** Preview: what Update would do now. Reads only, so it runs under GHL_READ_ONLY and on staging too. */
export async function previewCvLinkSwitch(env: RedactEnv, config: Pick<GhlConfig, "readOnly" | "stagingWrites">, origin: string): Promise<CvLinkPreview> {
  const planned = await planSwitch(env, origin);
  return { dryRun: true, toSwitch: planned.plan.switch.length, next: planned.plan.switch.slice(0, CV_LINK_BATCH).map(item => ({ contactId: item.contactId, name: planned.names.get(item.contactId) ?? "", from: item.from })), ...summaryOf(planned, cvLinkWrites(config)) };
}

/** One failed switch as the report names it. A contact GHL no longer has is not a failure: it is skipped as `not_in_ghl` and the press goes on. */
function failureOf(error: unknown): CvLinkFailure | "not_in_ghl" {
  if (error instanceof EditError) return error.status === 404 ? "not_in_ghl" : error.status === 409 ? "no_field" : "other";
  if (error instanceof GhlError) return error.status === 404 ? "not_in_ghl" : "ghl";
  return "other";
}

/**
 * Update: switches up to 25 players, one after the other, each through `saveCvLink` (GHL first, then the copy, the `player.edited` row and the `cv.link_switched` row with the old link, in one
 * D1 batch). The first failure stops the press and is reported; what was done stays done and the next press resumes. 409 `CvError` when writes are off or APP_URL is not an https address with a domain (nothing is planned or written).
 */
export async function switchCvLinks(env: RedactEnv, config: GhlConfig, actor: { id: string }, origin: string, options: { batch?: number } = {}): Promise<CvLinkRun> {
  const writes = cvLinkWrites(config);
  if (!writes.allowed) throw new CvError(CV_LINK_WRITES_REFUSED[writes.reason], 409);
  // A link on an http address (a dev machine's APP_URL) is only ever written to a local GHL stub (`config.baseUrl` is set for a loopback address only), never to a real location.
  if (!origin.startsWith("https://") && !config.baseUrl) throw new CvError("CV links are only written from an https APP_URL, so nothing was written.", 409);
  // The copy reads the link back through the portal's link rule, which needs a domain: a link on `localhost` would vanish from the copy and the plan would never converge.
  if (!new URL(origin).hostname.includes(".")) throw new CvError("CV links need an APP_URL with a domain name, not localhost, so nothing was written.", 409);
  const planned = await planSwitch(env, origin), summary = summaryOf(planned, writes), runId = crypto.randomUUID();
  const batch = planned.plan.switch.slice(0, options.batch ?? CV_LINK_BATCH);
  let switched = 0, unchanged = 0, gone = 0, failed: CvLinkRun["failed"] = null;
  for (const item of batch) {
    const audit = (from: string, now: string) => env.DB.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), actor.id, CV_LINK_AUDIT_ACTION, actor.id, JSON.stringify({ contactId: item.contactId, from, to: item.to, runId }), now);
    try {
      if (await saveCvLink(config, env.DB, actor, item.contactId, item.to, audit) === "switched") switched += 1; else unchanged += 1;
    } catch (error) {
      const reason = failureOf(error), player: CvLinkPlayer = { contactId: item.contactId, name: planned.names.get(item.contactId) ?? "" };
      console.error(JSON.stringify({ event: "cv_link_switch_failed", reason }));
      if (reason === "not_in_ghl") { gone += 1; summary.skipped.not_in_ghl += 1; summary.skips.push({ ...player, reason: "not_in_ghl" }); continue; }
      failed = { ...player, reason };
      break;
    }
  }
  const remaining = planned.plan.switch.length - switched - unchanged - gone;
  console.log(JSON.stringify({ event: "cv_link_switch", switched, unchanged, failed: failed ? 1 : 0, remaining }));
  return { dryRun: false, switched, unchanged, failed, remaining, ...summary };
}
