import { PARTNER_OPEN_WINDOW_MS, PARTNER_REF } from "@/lib/partner-portal";
import type { PartnerPlayer } from "@/lib/partner-portal";
import { can } from "@/lib/permissions";
import { footageIdOf } from "@/lib/video-files";
import { approvedCv } from "./cv";
import { serveRedactedCv, cvUnavailable } from "./cv-files";
import { partnerCv, partnerCvReady } from "./cv-redact";
import type { RedactEnv } from "./cv-redact";
import { clubCard } from "./player-card";
import { footageNotFound, serveFootage } from "./video-files";

/**
 * Issue #268, slice B: the partner's own players (/partner) and their contact-free CV and final highlight video. Every read starts from the signed-in partner's own
 * active (not archived) `partners` row and its `player_partners` rows, and finds a player only by the assignment's random `ref` (migration 0081). The GHL contact id
 * stays on the server: what leaves is `PartnerPlayer` (lib/partner-portal.ts), built field by field, never `ClubCardData` as is. Players with a deletion request
 * (open or anonymised, issue #279) are left out. Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
const notFound = () => json({ error: "Not found." }, 404);

export type PartnerSession = { id: string; role: string; status: string; mustChangePassword?: boolean | null } | null | undefined;
export type PartnerPortalDeps = RedactEnv & { now?: () => number };

/** The signed-in partner's own partner record, only while it is not archived; else null. */
export async function partnerFor(database: D1Database, accountId: string): Promise<{ id: string; name: string } | null> {
  return database.prepare("SELECT id, name FROM partners WHERE account_id = ? AND archived_at IS NULL").bind(accountId).first<{ id: string; name: string }>();
}

/** A player with a deletion request (open or anonymised) is never shown: any account linked to the contact by its login link, a registration or its CV. */
const NOT_DELETING = `NOT EXISTS (SELECT 1 FROM deletion_requests dr WHERE dr.account_id IN (
    SELECT account_id FROM player_account_contacts WHERE contact_id = pp.contact_id
    UNION SELECT player_account_id FROM onboarding_submissions WHERE ghl_contact_id = pp.contact_id AND player_account_id IS NOT NULL
    UNION SELECT player_account_id FROM player_cvs WHERE contact_id = pp.contact_id AND player_account_id IS NOT NULL))`;
const ASSIGNMENTS = `SELECT pp.ref, pp.contact_id, pc.first_name, pc.last_name FROM player_partners pp LEFT JOIN player_contacts pc ON pc.contact_id = pp.contact_id
  WHERE pp.partner_id = ?1 AND pp.ref IS NOT NULL AND ${NOT_DELETING}`;
type Assignment = { ref: string; contact_id: string; first_name: string | null; last_name: string | null };

/** The R2 key of the newest finished final video, when it is a portal upload; else undefined. */
async function finalVideoKey(database: D1Database, contactId: string): Promise<string | undefined> {
  const row = await database.prepare(`SELECT f.url, f.file_key FROM player_video_files f JOIN player_videos v ON v.id = f.video_id
    WHERE v.ghl_contact_id = ? AND v.status = 'done' AND f.kind = 'final' ORDER BY v.created_at DESC, v.rowid DESC, f.created_at DESC, f.rowid DESC LIMIT 1`).bind(contactId).first<{ url: string; file_key: string | null }>();
  if (!row?.file_key || !footageIdOf(row.url)) return undefined;
  return (await database.prepare("SELECT 1 AS x FROM deleted_file_keys WHERE file_key = ?").bind(row.file_key).first()) ? undefined : row.file_key;
}

/** The approved CV's version when partners may see its confirmed copy now; else null. A read error counts as not available. */
async function readyCvVersion(env: RedactEnv, contactId: string): Promise<number | null> {
  try {
    const cv = await approvedCv(env.DB, contactId);
    return cv && await partnerCvReady(env, contactId, cv.version) ? cv.version : null;
  } catch { log("partner_cv_state_failed"); return null; }
}

const clean = (value: string | null | undefined) => (value ?? "").trim().replace(/\s+/g, " ");

/** The allow-list: each field of `PartnerPlayer` is set here, from D1 only (no GHL call). */
async function toPartnerPlayer(env: RedactEnv, row: Assignment): Promise<PartnerPlayer> {
  const [card, cvVersion, video] = await Promise.all([
    clubCard(env.DB, { contactId: row.contact_id, audience: "public" }),
    readyCvVersion(env, row.contact_id),
    finalVideoKey(env.DB, row.contact_id).catch(() => { log("partner_video_state_failed"); return undefined; }),
  ]);
  return {
    ref: row.ref,
    name: clean(card.name) || clean(`${row.first_name ?? ""} ${row.last_name ?? ""}`) || "Player",
    position: clean(card.position?.name),
    age: typeof card.age === "number" ? card.age : null,
    passport: card.passport.region,
    level: clean(card.now.level),
    cv: cvVersion !== null,
    video: Boolean(video),
  };
}

/** Every assignment of this partner (owner decision 3: also those without a CV or video yet), by name. */
export async function listPartnerPlayers(env: RedactEnv, partnerId: string): Promise<PartnerPlayer[]> {
  const { results } = await env.DB.prepare(ASSIGNMENTS).bind(partnerId).all<Assignment>();
  const players = await Promise.all(results.map(row => toPartnerPlayer(env, row)));
  return players.sort((a, b) => a.name.localeCompare(b.name) || a.ref.localeCompare(b.ref));
}

/** One assignment of this partner by its ref, with the contact id for the server's own use; null for a malformed, unknown or another partner's ref. */
async function assignment(database: D1Database, partnerId: string, ref: string): Promise<Assignment | null> {
  if (!PARTNER_REF.test(ref)) return null;
  return database.prepare(`${ASSIGNMENTS} AND pp.ref = ?2`).bind(partnerId, ref).first<Assignment>();
}

/** One of this partner's players by ref (the detail page), or null (404). */
export async function partnerPlayer(env: RedactEnv, partnerId: string, ref: string): Promise<PartnerPlayer | null> {
  const row = await assignment(env.DB, partnerId, ref);
  return row ? toPartnerPlayer(env, row) : null;
}

/* ---------- APIs ---------- */

/** Same origin only; an active partner login with its password set; an active partner record. Else 403 or 401. Every partner API starts here (slices B and C). */
export async function partnerGate(request: Request, database: D1Database, user: PartnerSession): Promise<{ partnerId: string; accountId: string } | Response> {
  if (["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) return json({ error: "Forbidden." }, 403);
  if (!user || user.status !== "active" || user.mustChangePassword) return json({ error: "Sign in required." }, 401);
  if (!can(user, "partner.self")) return json({ error: "Forbidden." }, 403);
  const partner = await partnerFor(database, user.id);
  if (!partner) return json({ error: "Forbidden." }, 403);
  return { partnerId: partner.id, accountId: user.id };
}

/** `partner.cv_opened` / `partner.video_opened`: the partner account is actor and affected, `{ ref }` the metadata; at most one per ref and kind every 10 minutes. */
async function auditOpen(deps: PartnerPortalDeps, accountId: string, action: "partner.cv_opened" | "partner.video_opened", ref: string) {
  const now = (deps.now ?? Date.now)(), metadata = JSON.stringify({ ref });
  await deps.DB.prepare(`INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json, created_at) SELECT ?1, ?2, ?3, ?2, ?4, ?5
      WHERE NOT EXISTS (SELECT 1 FROM audit_events WHERE affected_user_id = ?2 AND action = ?3 AND metadata_json = ?4 AND created_at > ?6)`)
    .bind(crypto.randomUUID(), accountId, action, metadata, new Date(now).toISOString(), new Date(now - PARTNER_OPEN_WINDOW_MS).toISOString()).run()
    .catch(() => log("partner_audit_failed"));
}

/** GET /api/partner/players: the partner's players (the allow-listed fields only). */
export async function partnerPlayersRoute(request: Request, deps: PartnerPortalDeps, user: PartnerSession): Promise<Response> {
  try {
    const allowed = await partnerGate(request, deps.DB, user);
    if (allowed instanceof Response) return allowed;
    return json({ players: await listPartnerPlayers(deps, allowed.partnerId) });
  } catch { log("partner_players_failed"); return json({ error: "Your players could not be loaded. Try again." }, 500); }
}

/** GET /api/partner/players/<ref>/cv: the confirmed contact-free copy (`partnerCv`) as "CV.pdf"; 404 for a ref that is not this partner's; 503 "CV not available". */
export async function partnerCvRoute(request: Request, deps: PartnerPortalDeps, user: PartnerSession, ref: string): Promise<Response> {
  try {
    const allowed = await partnerGate(request, deps.DB, user);
    if (allowed instanceof Response) return allowed;
    const row = await assignment(deps.DB, allowed.partnerId, ref);
    if (!row) return notFound();
    const cv = await approvedCv(deps.DB, row.contact_id);
    const served = cv ? await serveRedactedCv(await partnerCv(deps, row.contact_id, cv.version)) : null;
    if (!served) return cvUnavailable();
    await auditOpen(deps, allowed.accountId, "partner.cv_opened", row.ref);
    return served;
  } catch { log("partner_cv_failed"); return cvUnavailable(); }
}

/** GET /api/partner/players/<ref>/video: the newest finished final video from R2, with Range; 404 for a ref that is not this partner's or no video yet. */
export async function partnerVideoRoute(request: Request, deps: PartnerPortalDeps, user: PartnerSession, ref: string): Promise<Response> {
  try {
    const allowed = await partnerGate(request, deps.DB, user);
    if (allowed instanceof Response) return allowed;
    const row = await assignment(deps.DB, allowed.partnerId, ref);
    if (!row) return notFound();
    const response = await serveFootage(deps.PORTAL_FILES, await finalVideoKey(deps.DB, row.contact_id), request);
    if (response.ok) await auditOpen(deps, allowed.accountId, "partner.video_opened", row.ref);
    return response;
  } catch { log("partner_video_failed"); return footageNotFound(); }
}
