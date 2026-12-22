import { SETTING_NOT_FOUND } from "@/lib/shortlist";
import {
  SHORTLIST_NOT_OPEN, changedFields, parseShortlistAnswers, shortlistPrefill, storedAnswers,
} from "@/lib/shortlist-form";
import type { ShortlistAnswers, ShortlistErrors, ShortlistFormState, ShortlistProfile, ShortlistSources, ShortlistView } from "@/lib/shortlist-form";
import { intakeSections, shortlistGhlValues } from "@/lib/intake-fields";
import type { IntakeSection } from "@/lib/intake-fields";
import { CV_OWN_FILE, cvReviewFile } from "@/lib/cv";
import { passportName } from "@/lib/field-lists";
import { can } from "@/lib/permissions";
import { actorIdOf } from "@/lib/portal-context";
import type { GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import { readCv } from "./cv";
import { copiedProfile } from "./ghl-copy";
import { readOnlyRefusal } from "./migrated-access";
import { withinRateLimit } from "./onboarding";
import type { OwnContact } from "./own-contact";
import { accountForContact } from "./player-stage";
import { workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";
import { contactYoutube, shortlistEnabled, shortlistedBeforeForm, youtubeNext, youtubeStatements } from "./shortlist";
import { JOURNEY_PLAN_SQL, planProfile, targetCountryOf } from "./unpaid-home";
import type { JourneyPlan } from "./unpaid-home";

/**
 * Issue #702: the Shortlist form (migration 0127), behind `shortlist_v1`. The answers are saved in D1 only: no save path calls GHL. Every save writes the form row and one event in
 * one batch (with the #701 YouTube link when it changed, and the admins' bell notice on the first submit). The profile fields and the CV link are read live, never stored.
 * Logs carry an event name only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const NO_STORE = { "cache-control": "no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
type Deps = { database: D1Database; zone?: string; now?: () => number };
type Viewer = Parameters<typeof workflowDenied>[0] & { id: string; actorId?: string };
/** The contact's profile as `resolveOwnContact` or the D1 copy give it. */
export type ContactProfile = { player: GhlPlayerDetail; contact: GhlContact; fields: GhlField[] };

export const FORM_RATE_LIMIT = 30;
export const SHORTLIST_NOTICE_KIND = "shortlist_submitted";
/** Where the bell notice opens: Player Detail with its Shortlist card open and in view. */
export const shortlistNoticeHref = (contactId: string) => `/players/${encodeURIComponent(contactId)}?open=shortlist#shortlist`;

/* ---------- Reads ---------- */

export type StoredForm = { accountId: string; answers: ShortlistAnswers; submittedAt: string | null; grandfatheredAt: string | null; updatedAt: string };
export async function readShortlistForm(database: D1Database, contactId: string): Promise<StoredForm | null> {
  const row = await database.prepare("SELECT account_id, answers_json, submitted_at, grandfathered_at, updated_at FROM shortlist_forms WHERE contact_id = ?").bind(contactId)
    .first<{ account_id: string; answers_json: string; submitted_at: string | null; grandfathered_at: string | null; updated_at: string }>();
  return row ? { accountId: row.account_id, answers: storedAnswers(row.answers_json), submittedAt: row.submitted_at, grandfatheredAt: row.grandfathered_at, updatedAt: row.updated_at } : null;
}

/** What Player Detail already read about the player, for a contact with no D1 copy (a portal-only player). */
export type ProfileFallback = Pick<GhlPlayerDetail, "name" | "email" | "phone" | "dateOfBirth">;
/** The read-only part of the form. Residence: GHL's Current Country of Residence, else the contact's own country. Without a profile: `fallback` (the name split at its first space). */
export function profileFields(profile: ContactProfile | undefined, cvUrl: string, fallback?: ProfileFallback): ShortlistProfile {
  if (!profile) {
    const [firstName = "", ...rest] = (fallback?.name ?? "").trim().split(/\s+/);
    return { firstName, lastName: rest.join(" "), email: fallback?.email ?? "", dateOfBirth: fallback?.dateOfBirth ?? "", whatsapp: fallback?.phone ?? "", residence: "", cvUrl };
  }
  const { player, contact, fields } = profile, ghl = shortlistGhlValues(contact, fields);
  const country = String((contact as Record<string, unknown>).country ?? "").trim();
  const residence = String(ghl["Current Country of Residence"] ?? "").trim() || (country ? passportName(country) : "");
  return {
    firstName: String(contact.firstName ?? "").trim(), lastName: String(contact.lastName ?? "").trim(), email: player.email, dateOfBirth: player.dateOfBirth ?? "",
    whatsapp: player.phone, residence, cvUrl,
  };
}

/** The prefill's inputs: the account's newest new-flow plan (onboarding), the contact (GHL copy or live) and the #701 link. */
export async function shortlistSources(database: D1Database, contactId: string, accountId: string, profile: ContactProfile | undefined, youtube?: string): Promise<ShortlistSources> {
  const plan = await database.prepare(JOURNEY_PLAN_SQL).bind(accountId).first<JourneyPlan>().catch(() => null);
  const lead = planProfile(plan?.profile_json), ghl = profile ? shortlistGhlValues(profile.contact, profile.fields) : {}, player = profile?.player;
  const ghlPositions = player ? (player.primaryPositions || player.secondaryPositions ? [...(player.primaryPositions ?? []), ...(player.secondaryPositions ?? [])] : player.positions) : [];
  return {
    club: player?.club ?? "", tmUrl: player?.tmUrl ?? "", youtube: youtube ?? await contactYoutube(database, contactId),
    onboarding: { positions: lead.positions, passports: lead.passports, targetCountry: targetCountryOf(plan) },
    ghl: {
      positions: ghlPositions, passports: ghl["Passports Held"] ?? player?.passportCountry ?? [], preferredCountries: ghl["Preferred Countries"] ?? player?.preferredCountries ?? [],
      contractExpiry: ghl["Contract Expiry Date"], visasHeld: ghl["Visas Held"], availableDate: ghl["Available Date"],
    },
  };
}

/**
 * What the form shows: the saved answers (they win over every prefill), else the prefill. The video highlight is the #701 link when one is saved (the form's save keeps the two
 * equal; a later change on the video step wins).
 */
export async function shortlistView(database: D1Database, contactId: string, accountId: string, profile: ContactProfile | undefined, cvUrl: string, fallback?: ProfileFallback): Promise<ShortlistView> {
  const [stored, youtube] = await Promise.all([readShortlistForm(database, contactId), contactYoutube(database, contactId)]);
  const answers = stored ? { ...stored.answers, videoHighlight: youtube || stored.answers.videoHighlight } : shortlistPrefill(await shortlistSources(database, contactId, accountId, profile, youtube));
  return { profile: profileFields(profile, cvUrl, fallback), answers, saved: !!stored, submittedAt: stored?.submittedAt ?? null, grandfatheredAt: stored?.grandfatheredAt ?? null, updatedAt: stored?.updatedAt ?? null };
}

/* ---------- Saves ---------- */

export type SaveWho = { contactId: string; accountId: string; /** The account that pressed Save (an admin, a guardian, or the player). */ actorId: string; admin: boolean; playerName: string };
export type SaveResult = { ok: true; submittedAt: string; kind: "submitted" | "edited" | "admin_edited" } | { ok: false; status: 400; errors: ShortlistErrors };

/** The bell notice for every active admin, only while the form has never been submitted: the condition runs inside the save's batch, so two racing first saves notify once. */
function noticeStatement(database: D1Database, who: SaveWho, at: string): D1PreparedStatement {
  return database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, ?1, ?2, ?3, ?4, ?5 FROM account a
    WHERE a.role = 'admin' AND a.status = 'active' AND NOT EXISTS (SELECT 1 FROM shortlist_forms f WHERE f.contact_id = ?6 AND f.submitted_at IS NOT NULL)`)
    .bind(SHORTLIST_NOTICE_KIND, `${who.playerName || "A player"} submitted the Shortlist form`, "Open their answers on Player Detail.", shortlistNoticeHref(who.contactId), at, who.contactId);
}

/**
 * One save: the server's check of every field (400 with the errors), then one batch: the bell notice (a player's first submit only), the row (`submitted_at` set once and kept),
 * one event naming the changed fields, and the #701 YouTube link when it changed and the video is done. An admin's save is `admin_edited` and sends no notice. No GHL call.
 */
export async function saveShortlistForm(deps: Deps, who: SaveWho, body: unknown): Promise<SaveResult> {
  const parsed = parseShortlistAnswers(body);
  if (!parsed.ok) return { ok: false, status: 400, errors: parsed.errors };
  const database = deps.database, at = new Date((deps.now ?? Date.now)()).toISOString(), { answers } = parsed;
  const [before, youtube] = await Promise.all([readShortlistForm(database, who.contactId), contactYoutube(database, who.contactId)]);
  const kind = who.admin ? "admin_edited" : before?.submittedAt ? "edited" : "submitted";
  const fields = changedFields(before && { ...before.answers, videoHighlight: youtube || before.answers.videoHighlight }, answers);
  const actor = { id: who.accountId, ...(who.actorId !== who.accountId ? { by: who.actorId } : {}) };
  const link = answers.videoHighlight !== youtube ? await youtubeStatements(database, who.contactId, actor, answers.videoHighlight, at) ?? [] : [];
  await database.batch([
    ...(who.admin || before?.submittedAt ? [] : [noticeStatement(database, who, at)]),
    database.prepare(`INSERT INTO shortlist_forms (contact_id, account_id, answers_json, submitted_at, grandfathered_at, updated_at, updated_by) VALUES (?, ?, ?, ?, NULL, ?, ?)
      ON CONFLICT(contact_id) DO UPDATE SET account_id = excluded.account_id, answers_json = excluded.answers_json, submitted_at = COALESCE(shortlist_forms.submitted_at, excluded.submitted_at),
      updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(who.contactId, who.accountId, JSON.stringify(answers), at, at, who.actorId),
    database.prepare("INSERT INTO shortlist_form_events (id, contact_id, at, actor_user_id, kind, detail_json) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), who.contactId, at, who.actorId, kind, JSON.stringify({ fields })),
    ...link,
  ]);
  return { ok: true, submittedAt: before?.submittedAt ?? at, kind };
}

/* ---------- Routes ---------- */

const invalid = (errors: ShortlistErrors) => answer({ error: "Check the fields marked in the form.", errors }, 400);
const ownCvUrl = async (database: D1Database, contactId: string, player: GhlPlayerDetail) => ((await readCv(database, contactId).catch(() => null))?.status === "approved" ? CV_OWN_FILE : player.cvUrl);

/**
 * GET or PUT /api/player/shortlist: `player.self`; PUT also same origin, the read-only guard and at most 30 an hour. 404 while `shortlist_v1` is off. The contact is the session's
 * own (`own`), never from the request. The form is open only when `youtubeNext` is `{ kind: "shortlist" }` (paid in full, or an unknown payment an admin checked): GET says so
 * (`open: false`), PUT answers 409.
 */
export async function playerShortlistRoute(request: Request, deps: Deps & { own: (user: Viewer) => Promise<OwnContact> }, user: Viewer | null | undefined): Promise<Response> {
  const write = request.method !== "GET";
  if (write) { try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); } }
  const denied = workflowDenied(user, "player.self");
  if (denied) return denied;
  const database = deps.database, viewer = user!;
  if (!(await shortlistEnabled(database))) return answer({ error: SETTING_NOT_FOUND }, 404);
  try {
    if (write) {
      const stop = await readOnlyRefusal(database, viewer.id);
      if (stop) return stop;
      if (!(await withinRateLimit(database, viewer.id, (deps.now ?? Date.now)(), "shortlist-form", FORM_RATE_LIMIT))) return answer({ error: "Too many attempts. Try again later." }, 429);
    }
    const own = await deps.own(viewer);
    if (own.status !== "ready") return answer({ error: "Your profile is being set up. Try again later." }, 409);
    const next = await youtubeNext(deps, viewer.id);
    if (next?.kind !== "shortlist") return write ? answer({ error: SHORTLIST_NOT_OPEN }, 409) : answer({ open: false, next: next ?? null });
    if (!write) return answer({ open: true, view: await shortlistView(database, own.contactId, viewer.id, own, await ownCvUrl(database, own.contactId, own.player)) });
    const result = await saveShortlistForm(deps, { contactId: own.contactId, accountId: viewer.id, actorId: actorIdOf(viewer), admin: false, playerName: own.player.name }, await request.json().catch(() => undefined));
    return result.ok ? answer({ submittedAt: result.submittedAt, kind: result.kind }) : invalid(result.errors);
  } catch { log("shortlist_form_failed"); return answer({ error: "Your form could not be saved. Try again." }, 500); }
}

/** PUT /api/players/<contact id>/shortlist: an admin edits on the player's behalf. `players.detail` with the manage right (`players.list`), same origin; 404 while off or with no account. */
export async function adminShortlistFormRoute(request: Request, deps: Deps, user: Viewer | null | undefined, contactId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "players.detail");
  if (denied) return denied;
  if (!can(user!, "players.list")) return answer({ error: "Not allowed." }, 403);
  if (!(await shortlistEnabled(deps.database))) return answer({ error: SETTING_NOT_FOUND }, 404);
  try {
    const accountId = await accountForContact(deps.database, contactId);
    if (!accountId) return answer({ error: "This player has no portal account." }, 404);
    const result = await saveShortlistForm(deps, { contactId, accountId, actorId: user!.id, admin: true, playerName: "" }, await request.json().catch(() => undefined));
    return result.ok ? answer({ submittedAt: result.submittedAt, kind: result.kind }) : invalid(result.errors);
  } catch { log("shortlist_admin_form_failed"); return answer({ error: "The form could not be saved. Try again." }, 500); }
}

/* ---------- Staff view ---------- */

export type ShortlistFormEvent = { at: string; kind: string; actorName: string; fields: string[] };
/**
 * The Player Detail Shortlist card's form part: the state, the portal answers (null: none stored), GHL's Shortlist answers for the fallback (from the D1 copy), the view the admin's
 * Edit opens (saved answers or the prefill) and the newest events. D1 only.
 */
export type AdminShortlistForm = { state: ShortlistFormState; updatedAt: string | null; answers: ShortlistAnswers | null; ghl: IntakeSection[]; edit: ShortlistView; events: ShortlistFormEvent[] };
export async function adminShortlistForm(database: D1Database, contactId: string, accountId: string, fallback?: ProfileFallback & { cvUrl?: string }): Promise<AdminShortlistForm> {
  const [profile, cv] = await Promise.all([copiedProfile(database, contactId).catch(() => undefined), readCv(database, contactId).catch(() => null)]);
  const edit = await shortlistView(database, contactId, accountId, profile, cv?.status === "approved" ? cvReviewFile(contactId) : profile?.player.cvUrl ?? fallback?.cvUrl ?? "", fallback);
  const { results } = await database.prepare(`SELECT e.at, e.kind, e.detail_json, a.name FROM shortlist_form_events e LEFT JOIN account a ON a.id = e.actor_user_id
    WHERE e.contact_id = ? ORDER BY e.at DESC, e.rowid DESC LIMIT 10`).bind(contactId).all<{ at: string; kind: string; detail_json: string; name: string | null }>();
  const fieldsOf = (json: string) => { try { const value = JSON.parse(json) as { fields?: unknown }; return Array.isArray(value.fields) ? value.fields.filter((item): item is string => typeof item === "string") : []; } catch { return []; } };
  return {
    state: edit.saved ? { submittedAt: edit.submittedAt, grandfatheredAt: edit.grandfatheredAt } : null, updatedAt: edit.updatedAt, answers: edit.saved ? edit.answers : null,
    ghl: profile ? intakeSections(profile.contact, profile.fields, "admin").find(collection => collection.key === "shortlist")?.sections ?? [] : [], edit,
    events: results.map(row => ({ at: row.at, kind: row.kind, actorName: row.name ?? "System", fields: fieldsOf(row.detail_json) })),
  };
}

/* ---------- Grandfathering (owner decision 7: shortlisted on release day stays shortlisted) ---------- */

export const GRANDFATHER_DONE_KEY = "shortlist_grandfather_done", GRANDFATHER_CURSOR_KEY = "shortlist_grandfather_cursor", GRANDFATHER_BATCH = 25;
export type GrandfatherCounts = { shortlistGrandfatherChecked: number; shortlistGrandfathered: number; shortlistGrandfatherDone: boolean };
const setting = (database: D1Database, key: string, value: string, at: string) => database.prepare(`INSERT INTO portal_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'shortlist-grandfather')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(key, value, at);
/** Every contact with a portal account (a login link or a registration), in contact ID order after `cursor`. */
const CANDIDATES_SQL = `SELECT contact_id FROM (SELECT contact_id FROM player_account_contacts UNION SELECT ghl_contact_id FROM onboarding_submissions
  WHERE player_account_id IS NOT NULL AND ghl_contact_id IS NOT NULL AND ghl_contact_id <> '') WHERE contact_id > ? ORDER BY contact_id LIMIT ?`;

/**
 * A one-time snapshot, bounded per run. Each contact after the cursor that the rule before the form (live and paid, `shortlistedBeforeForm`) calls shortlisted and that has no form
 * row gets one: `grandfathered_at` set, `submitted_at` NULL, the answers prefilled from its GHL Shortlist answers (the D1 copy; never GHL live), and a `grandfathered` event. The
 * row insert does nothing when a row exists and the event has a fixed ID, so a repeat or a concurrent run adds nothing twice. The cursor moves past each contact checked; a failed
 * check stops the run there (the next run retries it). A run that reaches the end writes the done marker, and every later run returns at once. Only while `shortlist_v1` is on.
 */
export async function runShortlistGrandfather(deps: Deps & { batch?: number }): Promise<GrandfatherCounts> {
  const database = deps.database, counts: GrandfatherCounts = { shortlistGrandfatherChecked: 0, shortlistGrandfathered: 0, shortlistGrandfatherDone: false };
  if (!(await shortlistEnabled(database))) return counts;
  const read = async (key: string) => (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? null;
  if (await read(GRANDFATHER_DONE_KEY)) return { ...counts, shortlistGrandfatherDone: true };
  const batch = Math.max(1, Math.min(deps.batch ?? GRANDFATHER_BATCH, 200)), cursor = (await read(GRANDFATHER_CURSOR_KEY)) ?? "";
  const { results } = await database.prepare(CANDIDATES_SQL).bind(cursor, batch).all<{ contact_id: string }>();
  let last = cursor, failed = false;
  for (const { contact_id: contactId } of results) {
    try {
      const accountId = await accountForContact(database, contactId);
      if (accountId && !(await database.prepare("SELECT 1 AS found FROM shortlist_forms WHERE contact_id = ?").bind(contactId).first())) {
        const videoUrl = (await database.prepare("SELECT json_extract(list_json, '$.videoUrl') AS url FROM player_contacts WHERE contact_id = ? AND json_valid(list_json)").bind(contactId).first<{ url: string | null }>())?.url ?? "";
        if (await shortlistedBeforeForm(deps, contactId, accountId, typeof videoUrl === "string" ? videoUrl : "")) {
          const at = new Date((deps.now ?? Date.now)()).toISOString(), profile = await copiedProfile(database, contactId).catch(() => undefined);
          const answers = shortlistPrefill(await shortlistSources(database, contactId, accountId, profile));
          const [inserted] = await database.batch([
            database.prepare(`INSERT INTO shortlist_forms (contact_id, account_id, answers_json, submitted_at, grandfathered_at, updated_at, updated_by) VALUES (?, ?, ?, NULL, ?, ?, 'shortlist-grandfather')
              ON CONFLICT(contact_id) DO NOTHING`).bind(contactId, accountId, JSON.stringify(answers), at, at),
            database.prepare(`INSERT OR IGNORE INTO shortlist_form_events (id, contact_id, at, actor_user_id, kind, detail_json) SELECT ?, ?, ?, 'shortlist-grandfather', 'grandfathered', '{"fields":[]}'
              WHERE EXISTS (SELECT 1 FROM shortlist_forms WHERE contact_id = ? AND grandfathered_at = ?)`).bind(`grandfathered:${contactId}`, contactId, at, contactId, at),
          ]);
          if (inserted.meta.changes) counts.shortlistGrandfathered += 1;
        }
      }
      counts.shortlistGrandfatherChecked += 1;
      last = contactId;
    } catch { log("shortlist_grandfather_contact_failed"); failed = true; break; }
  }
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const done = !failed && results.length < batch;
  await database.batch([...(last !== cursor ? [setting(database, GRANDFATHER_CURSOR_KEY, last, at)] : []), ...(done ? [setting(database, GRANDFATHER_DONE_KEY, at, at)] : [])]);
  return { ...counts, shortlistGrandfatherDone: done };
}

/** The anonymise statements for one account and its contacts: the events, the form rows and the admins' bell notices about them. */
export function shortlistPrivacyStatements(database: D1Database, accountId: string, contactIds: readonly string[]): D1PreparedStatement[] {
  const marks = contactIds.map(() => "?").join(",");
  return [
    ...(contactIds.length ? [database.prepare(`DELETE FROM shortlist_form_events WHERE contact_id IN (${marks})`).bind(...contactIds)] : []),
    database.prepare("DELETE FROM shortlist_form_events WHERE contact_id IN (SELECT contact_id FROM shortlist_forms WHERE account_id = ?)").bind(accountId),
    ...(contactIds.length ? [
      database.prepare(`DELETE FROM shortlist_forms WHERE contact_id IN (${marks})`).bind(...contactIds),
      database.prepare(`DELETE FROM notifications WHERE kind = '${SHORTLIST_NOTICE_KIND}' AND href IN (${marks})`).bind(...contactIds.map(shortlistNoticeHref)),
    ] : []),
    database.prepare("DELETE FROM shortlist_forms WHERE account_id = ?").bind(accountId),
  ];
}
