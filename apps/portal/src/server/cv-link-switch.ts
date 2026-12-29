import { CV_LINK_AUDIT_ACTION, CV_LINK_BATCH, CV_LINK_CHECKS, CV_LINK_NOT_SWITCHED_ACTION, CV_LINK_WRITES_REFUSED, cvLinkEarlySkip, cvLinkSkipCounts, cvLinkSkipReason, cvPortalLink, planCvLinkSwitch } from "@/lib/cv-link-switch";
import type { CvLinkAfter, CvLinkTrigger, CvLinkCv, CvLinkOutcome, CvLinkPlan, CvLinkPlayer, CvLinkPreview, CvLinkRow, CvLinkRun, CvLinkSummary, CvLinkWrites } from "@/lib/cv-link-switch";
import { CV_ATTACHED_NOTE } from "@/lib/cv-ghl-import";
import { CvError, cvVersionSql } from "./cv";
import { hostedCvAvailable } from "./cv-redact";
import type { RedactEnv } from "./cv-redact";
import { GhlError } from "./ghl";
import type { GhlConfig } from "./ghl";
import { isPortalOnly } from "./own-contact";
import { EditError, saveCvLink } from "./player-edit";
import type { CvLinkAudit } from "./player-edit";
import { rowToPlayer } from "./players-store";

/*
 * Issue #652 (epic #657): Switch CV links to the portal (Players › Import from GHL). Existing players' GHL CV Link goes from a Google Drive file to the hosted link `<APP_URL>/cv/<id>`,
 * for the players whose hosted link shows a CV, 25 per press. Preview reads only. Update writes each player through `saveCvLink` (the CV Link only; the old link is read live and kept in
 * one `cv.link_switched` row before GHL is written, then GHL, then the D1 copy and the `player.edited` row). Each press plans again from D1, so a switched player is "already switched"
 * and a stopped press resumes where it stopped; a second Update changes 0. A failure about one player skips that player and lists them; a failure every player would meet stops the press.
 * It sends no email or notice, and never writes under GHL_READ_ONLY or on staging. Logs carry event names and counts only, never a contact ID, name or link.
 */

/** Whether Update may write: not under GHL_READ_ONLY (which includes staging with its GHL switch off), never on staging (its GHL location is production's), and only to a link the copy reads back. */
export function cvLinkWrites(config: Pick<GhlConfig, "readOnly" | "stagingWrites" | "baseUrl">, origin: string): CvLinkWrites {
  if (config.readOnly) return { allowed: false, reason: "read_only" };
  if (config.stagingWrites) return { allowed: false, reason: "staging" };
  // A link on an http address (a dev machine's APP_URL) is only ever written to a local GHL stub (`config.baseUrl` is set for a loopback address only), never to a real location.
  if (!origin.startsWith("https://") && !config.baseUrl) return { allowed: false, reason: "not_https" };
  // The copy reads the link back through the portal's link rule, which needs a domain: a link on `localhost` would vanish from the copy and the plan would never converge.
  if (!new URL(origin).hostname.includes(".")) return { allowed: false, reason: "no_domain" };
  return { allowed: true };
}

/** The origin of APP_URL, where the hosted links point. 503 without a usable one, so no link is ever made from a guess. */
export function cvLinkOrigin(appUrl: string | undefined): string {
  try {
    const url = new URL((appUrl ?? "").trim());
    if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
  } catch { /* refused below */ }
  throw new CvError("The portal address (APP_URL) is not set, so no CV link can be made.", 503);
}

/** The approved CV of a player as one query row gives it (the database alone settles most players; see `planSwitch`). */
type PlayerRow = { contact_id: string; first_name: string; last_name: string; list_json: string; file_key: string | null; portal_flow: number; version: number; has_copy: number; attached: number };

/** What the hosted link `/cv/<id>` shows for this player now (the checks of the page itself, answered from heads and rows). A read that fails is "unread", never a guess. */
async function cvOf(env: RedactEnv, row: PlayerRow): Promise<CvLinkCv> {
  try { return { state: "approved", portalFlow: row.portal_flow === 1, hosted: await hostedCvAvailable(env, { contact_id: row.contact_id, file_key: row.file_key, version: row.version, portal_flow: row.portal_flow }) ? "shown" : "unavailable" }; }
  catch {
    console.error(JSON.stringify({ event: "cv_link_check_failed" }));
    return { state: "approved", portalFlow: false, hosted: "unread" };
  }
}

type Planned = { plan: CvLinkPlan; names: Map<string, string>; unchecked: number };

/** The players' rows `planSwitch` reads (`contactId`: that player's only). One query settles who has no CV, who has no confirmed partner copy and who is already switched. */
const playerRows = async (env: RedactEnv, contactId?: string) => (await env.DB.prepare(`SELECT p.contact_id, p.first_name, p.last_name, p.list_json, c.file_key AS file_key,
      coalesce((SELECT portal_flow FROM player_cv_answers x WHERE x.contact_id = p.contact_id), 0) AS portal_flow, ${cvVersionSql("p.contact_id")} AS version,
      EXISTS (SELECT 1 FROM cv_partner_copies k WHERE k.contact_id = p.contact_id AND k.version = ${cvVersionSql("p.contact_id")}) AS has_copy,
      coalesce((SELECT note FROM player_cv_events e WHERE e.contact_id = p.contact_id AND e.to_status = 'approved' ORDER BY e.created_at DESC, e.rowid DESC LIMIT 1) = ?, 0) AS attached
    FROM player_contacts p LEFT JOIN player_cvs c ON c.contact_id = p.contact_id AND c.status = 'approved' AND c.file_key IS NOT NULL
    ${contactId === undefined ? "" : "WHERE p.contact_id = ?"} ORDER BY p.contact_id`).bind(CV_ATTACHED_NOTE, ...(contactId === undefined ? [] : [contactId])).all<PlayerRow>()).results;

/** One player as the plan sees them before the hosted link is checked. A legacy CV with no confirmed partner copy and not staff-attached shows "CV not available": the same answer `hostedCvAvailable` gives, with no read. */
function rowOf(row: PlayerRow): CvLinkRow {
  const cv: CvLinkCv = !row.file_key ? { state: "none" } : row.portal_flow !== 1 && !row.has_copy && !row.attached ? { state: "approved", portalFlow: false, hosted: "unavailable" } : { state: "approved", portalFlow: row.portal_flow === 1 };
  return { contactId: row.contact_id, inGhl: !isPortalOnly(row.contact_id), link: rowToPlayer(row).cvUrl.trim(), cv };
}
/** Whether the plan must still check the hosted link against storage (it costs reads), `origin` as in `cvLinkEarlySkip`. */
const needsCheck = (row: CvLinkRow, origin?: string) => !cvLinkEarlySkip(row, origin) && row.cv.state === "approved" && !row.cv.hosted;

/**
 * Every player with their GHL CV Link as the D1 copy holds it, planned (`planCvLinkSwitch`). The hosted link is checked against storage only for players the database does not settle,
 * one after the other, until `switches` of them would switch or `checks` were made; the rest are counted `unchecked`. `anyHost`: see `planCvLinkSwitch`. Reads only.
 */
async function planSwitch(env: RedactEnv, origin: string, anyHost: boolean, limits: { switches: number; checks: number }): Promise<Planned> {
  const names = new Map<string, string>(), rows: CvLinkRow[] = [], match = anyHost ? undefined : origin;
  let found = 0, checks = 0, unchecked = 0;
  for (const row of await playerRows(env)) {
    const base = rowOf(row);
    names.set(row.contact_id, rowToPlayer(row).name);
    if (!needsCheck(base, match)) { rows.push(base); continue; }
    if (found >= limits.switches || checks >= limits.checks) { unchecked += 1; continue; }
    checks += 1;
    const checked = { ...base, cv: await cvOf(env, row) };
    rows.push(checked);
    if (!cvLinkSkipReason(checked, match)) found += 1;
  }
  return { plan: planCvLinkSwitch(rows, origin, anyHost), names, unchecked };
}

const summaryOf = ({ plan, names }: Planned, writes: CvLinkWrites, target: string): CvLinkSummary => ({
  target, writes, skipped: cvLinkSkipCounts(plan), skips: plan.skip.map(item => ({ contactId: item.contactId, name: names.get(item.contactId) ?? "", reason: item.reason })),
});

/** Preview: what Update would do now. Reads only, so it runs under GHL_READ_ONLY and on staging too. `checks` is the most players whose hosted link it checks against storage. */
export async function previewCvLinkSwitch(env: RedactEnv, config: Pick<GhlConfig, "readOnly" | "stagingWrites" | "baseUrl">, origin: string, options: { checks?: number } = {}): Promise<CvLinkPreview> {
  const writes = cvLinkWrites(config, origin), planned = await planSwitch(env, origin, !writes.allowed, { switches: Infinity, checks: options.checks ?? CV_LINK_CHECKS });
  return { dryRun: true, toSwitch: planned.plan.switch.length, unchecked: planned.unchecked, next: planned.plan.switch.slice(0, CV_LINK_BATCH).map(item => ({ contactId: item.contactId, name: planned.names.get(item.contactId) ?? "", from: item.from })), ...summaryOf(planned, writes, origin) };
}

/**
 * The one place that decides what a failed switch means. A failure that names this player (GHL has no such contact: 404; GHL refused the change: 400 or 422; the contact is too large to
 * copy; the CV Link was changed in GHL; the portal's own check refused it) skips the player. Any other failure is one every player would meet (GHL down, rate-limited or refusing the
 * token, no CV Link field in the location, a database failure), so it stops the press.
 */
export function cvLinkOutcomeOf(error: unknown): Extract<CvLinkOutcome, { kind: "skipped" | "stop" }> {
  if (error instanceof EditError) {
    switch (error.code) {
      case "not_found": return { kind: "skipped", reason: "not_in_ghl" };
      case "changed_in_ghl": return { kind: "skipped", reason: "changed_in_ghl" };
      case "anonymised": return { kind: "skipped", reason: "rejected" };
      case "invalid": return { kind: "stop", reason: "other" };
      case "no_field": return { kind: "stop", reason: "no_field" };
      case "nothing_changed": return { kind: "stop", reason: "other" };
    }
  }
  if (error instanceof GhlError) {
    if (error.status === 404) return { kind: "skipped", reason: "not_in_ghl" };
    if (error.status === 413) return { kind: "skipped", reason: "too_large" };
    if (error.upstream === 400 || error.upstream === 422) return { kind: "skipped", reason: "rejected" };
    return { kind: "stop", reason: "ghl" };
  }
  return { kind: "stop", reason: "other" };
}

/** An audit row for a player (audit_events is keyed by account, so the actor is also the affected account and the contact goes in the metadata, as `changeStatement` does). */
const auditStatement = (database: D1Database, actor: { id: string }, id: string, action: string, meta: Record<string, string>) =>
  database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, actor.id, action, actor.id, JSON.stringify(meta), new Date().toISOString());

/** The `cv.link_switched` row of one switch (`saveCvLink`'s audit): it keeps the old link, read live, with `extra` saying which press or approval made it. */
const switchAudit = (database: D1Database, actor: { id: string }, item: { contactId: string; to: string }, extra: Record<string, string>): CvLinkAudit => {
  const id = crypto.randomUUID();
  return {
    record: from => auditStatement(database, actor, id, CV_LINK_AUDIT_ACTION, { contactId: item.contactId, from, to: item.to, ...extra }).run(),
    forget: () => database.prepare("DELETE FROM audit_events WHERE id = ?").bind(id).run(),
  };
};

/** The most plans one Update press makes when refused players fill its batch. */
const CV_LINK_ROUNDS = 4;

/**
 * Update: switches up to 25 players, one after the other, each through `saveCvLink` (the old link into a `cv.link_switched` row, then GHL, then the copy and the `player.edited` row).
 * A player whose own change is refused is skipped and listed (`cvLinkOutcomeOf`) and the press goes on; a failure every player would meet stops it and is reported. What was done stays done
 * and the next press resumes. `remaining` counts players the press did not look at yet. 409 `CvError` when writes are off (`cvLinkWrites`: nothing is planned or written).
 */
export async function switchCvLinks(env: RedactEnv, config: GhlConfig, actor: { id: string }, origin: string, options: { batch?: number; checks?: number } = {}): Promise<CvLinkRun> {
  const writes = cvLinkWrites(config, origin);
  if (!writes.allowed) throw new CvError(CV_LINK_WRITES_REFUSED[writes.reason], 409);
  const size = options.batch ?? CV_LINK_BATCH, checks = options.checks ?? CV_LINK_CHECKS, tried = new Set<string>();
  let planned = await planSwitch(env, origin, false, { switches: size, checks });
  const summary = summaryOf(planned, writes, origin), runId = crypto.randomUUID();
  let switched = 0, unchanged = 0, skippedNow = 0, failed: CvLinkRun["failed"] = null;
  // Refused players are not remembered and stay first in the plan, so the press plans again past them (a few rounds at most): they can never stall every later press.
  for (let round = 0; round < CV_LINK_ROUNDS; round += 1) {
    const fresh = planned.plan.switch.filter(item => !tried.has(item.contactId));
    for (const item of fresh) {
      if (switched + unchanged >= size) break;
      tried.add(item.contactId);
      const audit = switchAudit(env.DB, actor, item, { runId });
      const player: CvLinkPlayer = { contactId: item.contactId, name: planned.names.get(item.contactId) ?? "" };
      let outcome: CvLinkOutcome;
      try { outcome = { kind: await saveCvLink(config, env.DB, actor, item.contactId, item.to, audit) }; }
      catch (error) { outcome = cvLinkOutcomeOf(error); console.error(JSON.stringify({ event: "cv_link_switch_failed", outcome: outcome.kind, reason: outcome.reason })); }
      if (outcome.kind === "switched") switched += 1;
      else if (outcome.kind === "unchanged") unchanged += 1;
      else if (outcome.kind === "skipped") { skippedNow += 1; summary.skipped[outcome.reason] += 1; summary.skips.push({ ...player, reason: outcome.reason }); }
      else { failed = { ...player, reason: outcome.reason }; tried.delete(item.contactId); break; }
    }
    if (failed || switched + unchanged >= size || !fresh.length || !planned.unchecked) break;
    planned = await planSwitch(env, origin, false, { switches: skippedNow + size - switched - unchanged, checks });
  }
  const remaining = planned.plan.switch.filter(item => !tried.has(item.contactId)).length + planned.unchecked;
  console.log(JSON.stringify({ event: "cv_link_switch", switched, unchanged, skipped: skippedNow, failed: failed ? 1 : 0, remaining }));
  return { dryRun: false, switched, unchanged, skippedNow, failed, remaining, ...summary };
}

/**
 * Issue #667: after one approval or partner copy confirmation (`trigger`), this player's GHL CV Link becomes the hosted link by the batch switch's own rules and write (`saveCvLink`:
 * the old link into a `cv.link_switched` row, then GHL, then the copy and the `player.edited` row). Anything else is one `cv.link_not_switched` row with the reason, for the CV history:
 * writes refused here (GHL_READ_ONLY, staging), no CV the hosted link would show (a legacy CV before its partner copy is confirmed), or a failure, which the batch switch can repeat.
 * A link that already is the hosted link writes nothing. `origin` is null when APP_URL or GHL's settings could not be read. Never throws: the approval stands whatever happens here.
 */
export async function switchCvLinkAfter(env: RedactEnv, config: GhlConfig | null, origin: string | null, actor: { id: string }, contactId: string, trigger: CvLinkTrigger): Promise<CvLinkAfter> {
  let outcome: CvLinkAfter;
  try { outcome = await switchOne(env, config, origin, actor, contactId, trigger); }
  catch { outcome = { kind: "not_switched", reason: "other" }; }
  console.log(JSON.stringify({ event: "cv_link_after_approval", trigger, outcome: outcome.kind, ...(outcome.kind === "not_switched" ? { reason: outcome.reason } : {}) }));
  if (outcome.kind === "not_switched" && outcome.reason !== "already_portal") {
    try { await auditStatement(env.DB, actor, crypto.randomUUID(), CV_LINK_NOT_SWITCHED_ACTION, { contactId, reason: outcome.reason, trigger }).run(); }
    catch { console.error(JSON.stringify({ event: "cv_link_after_audit_failed" })); }
  }
  return outcome;
}

async function switchOne(env: RedactEnv, config: GhlConfig | null, origin: string | null, actor: { id: string }, contactId: string, trigger: CvLinkTrigger): Promise<CvLinkAfter> {
  if (!config || !origin) return { kind: "not_switched", reason: "no_app_url" };
  const writes = cvLinkWrites(config, origin);
  if (!writes.allowed) return { kind: "not_switched", reason: writes.reason };
  const [found] = await playerRows(env, contactId);
  // No copy of this player in D1 yet: the next sync adds one, and the batch switch then sees them.
  if (!found) return { kind: "not_switched", reason: "no_copy" };
  const base = rowOf(found), row = needsCheck(base, origin) ? { ...base, cv: await cvOf(env, found) } : base, skip = cvLinkSkipReason(row, origin);
  if (skip) return { kind: "not_switched", reason: skip };
  const to = cvPortalLink(origin, contactId);
  try {
    // One try per GHL request (OQ2): a failure is recorded and left to the batch switch, and the work stays inside the `waitUntil` time.
    const saved = await saveCvLink({ ...config, once: true }, env.DB, actor, contactId, to, switchAudit(env.DB, actor, { contactId, to }, { trigger }));
    return saved === "switched" ? { kind: "switched" } : { kind: "not_switched", reason: "already_portal" };
  } catch (error) { return { kind: "not_switched", reason: cvLinkOutcomeOf(error).reason }; }
}
