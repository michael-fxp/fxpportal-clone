import { SETTING_NOT_FOUND, normalizeYoutubeUrl } from "@/lib/shortlist";
import type { FormByPayment } from "@/lib/shortlist";
import {
  EDIT_AFTER_FUNDS, SHORTLIST_FIELDS, SHORTLIST_NOT_OPEN, changedFields, draftAnswers, missingFields, parseShortlistAnswers, shortlistPrefill, storedAnswers, shortlistNoticeHref } from "@/lib/shortlist-form";
import type { ShortlistAnswers, ShortlistBalance, ShortlistCardData, ShortlistErrors, ShortlistField, ShortlistFormState, ShortlistProfile, ShortlistSources, ShortlistStepData, ShortlistVersion, ShortlistView, TeamSees } from "@/lib/shortlist-form";
import { intakeSections, shortlistGhlValues } from "@/lib/intake-fields";
import type { IntakeSection } from "@/lib/intake-fields";
import { CV_OWN_FILE, cvReviewFile } from "@/lib/cv";
import { passportName } from "@/lib/field-lists";
import { can } from "@/lib/permissions";
import { customValue, matchLabels } from "@/lib/players";
import { actorIdOf } from "@/lib/portal-context";
import type { GhlContact, GhlField, GhlPlayerDetail } from "@/lib/players";
import { readCv } from "./cv";
import { countedDatabase } from "./d1-query-count";
import { copiedProfile } from "./ghl-copy";
import { readOnlyRefusal } from "./migrated-access";
import { footageOpenSql, formHeldSql } from "./held-players";
import { SHORTLIST_NOTICE_KIND, shortlistNotice } from "./notifications";
import { digest, readCapped, withinRateLimit } from "./onboarding";
import { VIDEO_LINK_SOURCE_SQL, ownContactId, ownVideoLink, profileHasVideo } from "./own-contact";
import type { OwnContact, OwnVideoLink } from "./own-contact";
import { ACCOUNT_FOR_CONTACT_SQL, accountForContact, readLiveState } from "./player-stage";
import { workflowDenied } from "./player-workflow";
import { requireSameOrigin } from "./security";
import { tooFewClipsAt } from "./too-few-clips";
import { GRANDFATHER_DONE_KEY, SHOWN_VIDEO_ID_SQL, contactYoutube, formByPayment, paidInFull, readFormState, readStaffFormState, shortlistBalance, shortlistEnabled, shortlistedBeforeForm, shownVideo, youtubeLinksFor,
  youtubeStatements } from "./shortlist";
import type { ShownVideo } from "./shortlist";
import { JOURNEY_PLAN_SQL, planProfile, targetCountryOf } from "./unpaid-home";
import type { JourneyPlan } from "./unpaid-home";

/**
 * Issue #702: the Shortlist form (migration 0127), behind `shortlist_v1`. The answers are saved in D1 only: no save path calls GHL. Every save writes the form row and one event in
 * one batch (with the #701 YouTube link when it changed, and the admins' bell notice on the first submit). The profile fields and the CV link are read live, never stored.
 * Issue #769: until the first submit the player's answers also save themselves to `shortlist_drafts` (migration 0133), which is not a form: no rule, list or job reads it as one.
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
/** Issue #769: the automatic save's own bucket, so it never uses up the submit's allowance, and the most one request may carry. */
export const DRAFT_RATE_LIMIT = 600, DRAFT_MAX_BYTES = 16 * 1024;
export { SHORTLIST_NOTICE_KIND };

/* ---------- Who can open the form ---------- */

/**
 * The one check behind the Shortlist card (Home and the video step), /player/shortlist and /api/player/shortlist. `off`: `shortlist_v1` is off (404). `owner`: the contact belongs
 * to another account (`accountForContact`), so the form is neither read nor written for this one (404).
 * Issue #897: nobody gets the form before they are paid in full (`paidInFull`). `payment`: that is what is missing, with what is left to pay (`balance`; null: nothing the player can
 * pay, or a failed read). A new-flow player also needs their footage sent first (issue #819; `video`: before that), and gives the video's link once it is approved (`linkLater`).
 * Issue #822: a player who said they have too few clips gets it with no video (`fewClips`), the older player too. Issue #857: a highlight link on the new-flow player's GHL profile
 * is their finished video, as on the video step, so it opens the form too, with the link needed. An older (migrated or old-flow) player with no portal video and no too-few-clips mark,
 * such a link or not, has their own words for the payment (`formByPayment`): `settle` (the settle-date card) or `closed`. Open: `video` is the shown video this check read (null: none). The view and the save that follow use
 * it, not a second read, so a replacement that arrives in between never gets this video's link (issue #723: the save's batch then refuses with 409). `skipped`: open with no video,
 * because the player has too few clips. `link`: open only through this highlight link of the player's own (`ownVideoLink`): the page's key, its prefill and the saves all hold to it.
 */
export type ShortlistFormAccess =
  | { open: false; reason: "off" | "owner" | "video" | "closed" }
  | { open: false; reason: "payment"; balance: ShortlistBalance | null; /** As when open. */ video: ShownVideo | null; skipped?: true }
  | { open: false; reason: "settle"; next: Extract<FormByPayment, { kind: "settle" }> }
  | { open: true; reason: "open"; form: ShortlistFormState; video: ShownVideo | null; skipped?: true; link?: OwnVideoLink };
export async function shortlistFormAccess(deps: Deps, accountId: string, contactId: string): Promise<ShortlistFormAccess> {
  const database = deps.database;
  if (!(await shortlistEnabled(database))) return { open: false, reason: "off" };
  const [owner, live, video] = await Promise.all([accountForContact(database, contactId), readLiveState(database, accountId), shownVideo(database, contactId)]);
  if (owner !== accountId) return { open: false, reason: "owner" };
  const skipped = await fewClips(database, contactId, accountId, video, live.newFlow);
  if (live.newFlow || video || await tooFewClipsAt(database, accountId)) {
    const link = live.newFlow && !video && !skipped ? await ownVideoLink(database, accountId, contactId) : null;
    if (live.newFlow && !video && !skipped && !link) return { open: false, reason: "video" };
    if (!(await paidInFull(database, accountId))) {
      const balance = await shortlistBalance(deps, accountId).catch(() => { log("shortlist_balance_failed"); return null; });
      return { open: false, reason: "payment", balance, video, ...(skipped ? { skipped } : {}) };
    }
    return { open: true, reason: "open", form: await readFormState(database, accountId), video, ...(skipped ? { skipped } : {}), ...(link ? { link } : {}) };
  }
  const next = await formByPayment(deps, accountId);
  if (next?.kind === "settle") return { open: false, reason: "settle", next };
  if (next?.kind !== "shortlist") return { open: false, reason: "closed" };
  return { open: true, reason: "open", form: next.form ?? null, video };
}
/**
 * Issue #822: no portal video, because the player said they have too few clips. A highlight link that comes from GHL later leaves a new-flow player's form open, with the answers they
 * sent. An older player then has a video, so the link is needed. `newFlow`: when the caller read it.
 */
async function fewClips(database: D1Database, contactId: string, accountId: string, video: ShownVideo | null, newFlow?: boolean): Promise<boolean> {
  if (video || !(await tooFewClipsAt(database, accountId))) return false;
  return (newFlow ?? (await readLiveState(database, accountId)).newFlow) || !(await profileHasVideo(database, contactId));
}
export const VIDEO_FIRST = "The Shortlist form opens once you send your footage.";

/* ---------- Reads ---------- */

export type StoredForm = { accountId: string; answers: ShortlistAnswers; submittedAt: string | null; grandfatheredAt: string | null; updatedAt: string };
/** The contact's form row, only when it is `accountId`'s (the account that owns the contact): another account's row is never read through this contact. */
export async function readShortlistForm(database: D1Database, contactId: string, accountId: string): Promise<StoredForm | null> {
  const row = await database.prepare("SELECT account_id, answers_json, submitted_at, grandfathered_at, updated_at FROM shortlist_forms WHERE contact_id = ? AND account_id = ?").bind(contactId, accountId)
    .first<{ account_id: string; answers_json: string; submitted_at: string | null; grandfathered_at: string | null; updated_at: string }>();
  return row ? { accountId: row.account_id, answers: storedAnswers(row.answers_json), submittedAt: row.submitted_at, grandfatheredAt: row.grandfathered_at, updatedAt: row.updated_at } : null;
}

/** Issue #875: `shortlist_drafts.video_id` of a form that only a GHL link opened: this and the link's digest, for a GHL video has no ID. */
const GHL_VIDEO = "ghl:";
export type StoredDraft = { answers: ShortlistAnswers; /** The portal video the answers were typed for, null with none. */ videoId: string | null; /** With none: the digest of the GHL link the form was opened by. */ linkKey?: string; updatedAt: string; /** Each tab's last save number (JSON). */ writers: string };
/** Issue #769: the draft of `accountId` on the contact, while the form was never submitted. Another account's draft is never read. */
export async function readShortlistDraft(database: D1Database, contactId: string, accountId: string): Promise<StoredDraft | null> {
  const unsent = neverSubmitted(contactId);
  const row = await database.prepare(`SELECT answers_json, video_id, updated_at, writers FROM shortlist_drafts WHERE contact_id = ? AND account_id = ? AND ${unsent.sql}`).bind(contactId, accountId, ...unsent.values)
    .first<{ answers_json: string; video_id: string | null; updated_at: string; writers: string }>();
  if (!row) return null;
  const linkKey = row.video_id?.startsWith(GHL_VIDEO) ? row.video_id.slice(GHL_VIDEO.length) : undefined;
  return { answers: storedAnswers(row.answers_json), videoId: linkKey ? null : row.video_id, ...(linkKey ? { linkKey } : {}), updatedAt: row.updated_at, writers: row.writers };
}
/** The draft's link, when it was typed for the video the player has now, else `otherwise`. `url`: the player's GHL link now, when the caller knows it. */
const draftLink = async (draft: StoredDraft, video: ShownVideo | null, url: string | undefined, otherwise: string) =>
  draft.videoId === (video?.id ?? null) && (!draft.linkKey || url === undefined || draft.linkKey === await digest(url)) ? draft.answers.videoHighlight : otherwise;

/**
 * What a page's answers were read for and its saves are for: the account, the contact and the shown video, or the GHL link when only that opened the form. So a page with an earlier
 * link saves nothing. The player may still type a link of their own: GHL's can be a file the form does not take. Never empty, and a digest, so no ID leaves the server (issue #163).
 */
export const formKeyOf = async (accountId: string, contactId: string, video: ShownVideo | null, link?: OwnVideoLink) =>
  (await digest(JSON.stringify([accountId, contactId, video?.id ?? null, ...(link ? [link.url] : [])]))).slice(0, 16);

/**
 * Issue #769 (Q6): the approved video has no link of its own while the player's own form is submitted (issue #819: maybe sent before the video was approved) or holds another link.
 * `previousLink` is that one ("" for none), never a link another account gave on the contact.
 */
const newVideoNeedsLink = (video: ShownVideo | null, stored: StoredForm | null): { previousLink: string } | null =>
  video?.status === "done" && !video.url && (stored?.submittedAt || stored?.answers.videoHighlight) ? { previousLink: stored.answers.videoHighlight } : null;

/**
 * Issue #819: the form can be saved without the video highlight while the video is not approved yet (issue #822: `skipped`, while the player has too few clips to send). An admin can also correct a form the player sent then, before the player has
 * given the approved video's link.
 */
const linkLater = (video: ShownVideo | null, skipped: boolean, stored: StoredForm | null, admin: boolean) =>
  skipped || !!video && (video.status !== "done" || (admin && !video.url && !!stored?.submittedAt && !stored.answers.videoHighlight));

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

/** The GHL Full Match Link (`contact.full_match_link`), the legacy link the GHL Shortlist form asked for. */
const FULL_MATCH_LABELS = { fullMatch: ["Full Match Link", "Additional Info > Full Match Link", "Full Match"] } as const;

/** The prefill's inputs: the account's newest new-flow plan (onboarding), the contact (GHL copy or live, with its legacy video and full match links) and the #701 link. */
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
      videoUrl: player?.videoUrl ?? "", fullMatch: profile ? customValue(profile.contact, matchLabels(profile.fields, FULL_MATCH_LABELS).fullMatch) : "",
    },
  };
}

/**
 * What the form shows: the draft, else the saved answers (they win over every prefill), else the prefill. The video highlight is the link of the shown video when it has one
 * (the form's save keeps the two equal); a draft typed for this video wins over it. Issue #769: a portal video never takes GHL's older highlight link as a prefill, and a
 * player whose new video still needs a link sees the field empty (`newVideo`); staff keep reading the old one. `video`: the shown video the caller read once
 * (`shortlistFormAccess`, or `shownVideo` for staff). `ghlLink`: that access's `link`. It is the prefill then, not the profile's, which may be of another moment than the key.
 */
export async function shortlistView(database: D1Database, contactId: string, accountId: string, video: ShownVideo | null, profile: ContactProfile | undefined, cvUrl: string,
  fallback?: ProfileFallback, audience: "player" | "staff" = "staff", ghlLink?: OwnVideoLink): Promise<ShortlistView> {
  const [stored, draft, skipped] = await Promise.all([readShortlistForm(database, contactId, accountId), readShortlistDraft(database, contactId, accountId), fewClips(database, contactId, accountId, video)]);
  const own = video?.status === "done" ? video.url : "";
  const needs = audience === "player" ? newVideoNeedsLink(video, stored) : null, ghlUrl = ghlLink?.url ?? profile?.player.videoUrl;
  const prefill = async () => {
    const sources = await shortlistSources(database, contactId, accountId, profile, own);
    return shortlistPrefill({ ...sources, ghl: { ...sources.ghl, videoUrl: video ? "" : ghlUrl ?? "" } });
  };
  const base = stored?.answers ?? await prefill(), link = own || (needs ? "" : base.videoHighlight);
  const answers = draft
    ? { ...draft.answers, videoHighlight: await draftLink(draft, video, ghlUrl, link) }
    : { ...base, videoHighlight: link };
  return {
    profile: profileFields(profile, cvUrl, fallback), answers, saved: !!stored, submittedAt: stored?.submittedAt ?? null, grandfatheredAt: stored?.grandfatheredAt ?? null,
    updatedAt: stored?.updatedAt ?? null, formKey: await formKeyOf(accountId, contactId, video, ghlLink), ...(needs ? { newVideo: needs } : {}), ...(linkLater(video, skipped, stored, audience === "staff") ? { linkLater: true as const } : {}),
    ...(audience === "staff" ? { version: { form: stored?.updatedAt ?? null, draft: draft?.writers ?? null } } : {}),
  };
}

/**
 * Issue #769: the Shortlist card of Home and the video step, by the page's and the API's check (`shortlistFormAccess`). Issue #897: locked, with what is left to pay, while only the
 * payment is missing. Null while the form is not the player's yet: no footage, or an older player who has only the payment's own words.
 */
export async function shortlistCard(deps: Deps, accountId: string, contactId: string): Promise<ShortlistCardData | null> {
  const access = await shortlistFormAccess(deps, accountId, contactId);
  return access.open ? openCard(deps, accountId, contactId, access) : access.reason === "payment" ? lockedCard(deps, accountId, access) : null;
}
type LockedAccess = Extract<ShortlistFormAccess, { reason: "payment" }>;
const lockedCard = async ({ database }: Deps, accountId: string, { balance }: LockedAccess): Promise<ShortlistCardData> =>
  ({ form: await readFormState(database, accountId), locked: true, ...(balance ? { balance } : {}) });
async function openCard(deps: Deps, accountId: string, contactId: string, access: Extract<ShortlistFormAccess, { open: true }>): Promise<ShortlistCardData> {
  const { form, video, skipped, link } = access;
  if (!form?.submittedAt) {
    const draft = form ? null : await readShortlistDraft(deps.database, contactId, accountId);
    if (!draft) return { form };
    const missing = missingFields({ ...draft.answers, videoHighlight: await draftLink(draft, video, link?.url, video ? video.url : normalizeYoutubeUrl(link?.url) ?? "") }, { linkLater: linkLater(video, !!skipped, null, false) });
    return { form, ...(missing.length === 1 && missing[0] === "videoHighlight" ? { linkOnly: true as const } : {}) };
  }
  return { form, ...(video?.status === "done" && !video.url ? { newVideo: true as const } : {}) };
}

/** `shortlistCard` for Home, which has the account and not yet its contact. */
export async function ownShortlistCard(deps: Deps, accountId: string): Promise<ShortlistCardData | null> {
  const contactId = await ownContactId(deps.database, accountId);
  return contactId ? shortlistCard(deps, accountId, contactId) : null;
}

/**
 * Issue #793: a completed player's Home has no way into the form, only what is left to pay, and only once the form was sent and the video is approved (issues #819 and #822: before
 * that, paying could not put them on the Shortlist).
 */
export async function completedShortlistCard(deps: Deps, accountId: string): Promise<ShortlistCardData | null> {
  const contactId = await ownContactId(deps.database, accountId), access = contactId && await shortlistFormAccess(deps, accountId, contactId);
  if (!access || access.reason !== "payment" || access.skipped || (access.video && access.video.status !== "done")) return null;
  const card = await lockedCard(deps, accountId, access);
  return card.form?.submittedAt && card.balance ? { ...card, readOnly: true } : null;
}

/**
 * Issue #824: the old flow's Shortlist step, or null while `shortlist_v1` is off (the step then says "Coming soon"). Not open to the player yet: what opens it. A failed read, a
 * player with no contact yet, or a contact of another account: neither, so the step shows the form's name and reason only.
 */
export async function ownShortlistStep(deps: Deps, accountId: string): Promise<ShortlistStepData | null> {
  if (!(await shortlistEnabled(deps.database))) return null;
  try {
    const contactId = await ownContactId(deps.database, accountId);
    if (!contactId) return { card: null };
    const access = await shortlistFormAccess(deps, accountId, contactId);
    if (access.open) return { card: await openCard(deps, accountId, contactId, access) };
    if (access.reason === "payment") return { card: await lockedCard(deps, accountId, access) };
    const opens = { video: VIDEO_FIRST, settle: SHORTLIST_NOT_OPEN, closed: SHORTLIST_NOT_OPEN, off: undefined, owner: undefined }[access.reason];
    return { card: null, ...(opens ? { opens } : {}) };
  } catch { log("home_shortlist_failed"); return { card: null }; }
}

/* ---------- Saves ---------- */

export type SaveWho = { contactId: string; accountId: string; /** The account that pressed Save (an admin, a guardian, or the player). */ actorId: string; admin: boolean; playerName: string };
/**
 * `teamSees`: what staff see of the saved form, by the rules of the staff reads (`footageOpenSql`, `formHeldSql`), read in the save's batch; only the player's route answers it.
 * `submittedAt`: the stored first submit (from the row the batch wrote). `youtubeSynced`: the save also changed the #701 YouTube link (a finished portal video and a changed link).
 * 404: the batch wrote nothing, because the contact is another account's (or has another account's row) or the account was anonymised. 409: the batch wrote nothing, because
 * the video the player sees changed after the save read it (a replacement arrived).
 */
export type SaveResult = { ok: true; submittedAt: string; kind: "submitted" | "edited" | "admin_edited"; youtubeSynced: boolean; teamSees: TeamSees }
  | { ok: false; status: 400; errors: ShortlistErrors } | { ok: false; status: 404 | 409; error: string };
export const NOT_THIS_ACCOUNT = "This form is not open to this account.";
export const VIDEO_CHANGED = "Your video changed. Reload the page.";
export const PLAYER_CHANGED = "The player changed these answers. Reload the page.";

/** A SQL condition with its values, in the order of its `?`. */
type Condition = { sql: string; values: unknown[] };
/** No form row of another account on the contact: a form is read and written only for the account that owns the contact (`accountForContact`). */
const ownRow = (contactId: string, accountId: string): Condition => ({ sql: "NOT EXISTS (SELECT 1 FROM shortlist_forms o WHERE o.contact_id = ? AND o.account_id <> ?)", values: [contactId, accountId] });
/** The contact is still `accountId`'s (`accountForContact`), read inside the write: a contact moved to another account before the write never gets a row under its old owner. */
const ownsContact = (contactId: string, accountId: string): Condition => ({ sql: `(${ACCOUNT_FOR_CONTACT_SQL}) IS ?`, values: [contactId, contactId, accountId] });
/** The video the player sees is still `videoId` (null: still none), read inside the write. */
const shownVideoIs = (contactId: string, videoId: string | null): Condition => ({ sql: `(${SHOWN_VIDEO_ID_SQL}) IS ?`, values: [contactId, videoId] });
/** All that `link` was read from (`ownVideoLink`) is still the same, read inside the write. */
const linkStands = (contactId: string, accountId: string, link: OwnVideoLink): Condition => ({ sql: `(${VIDEO_LINK_SOURCE_SQL}) IS ?`, values: [contactId, accountId, link.source] });
/** The video that gave the player the form is still the one the access check read: the portal video they see and, when only their GHL link opened it, that link. */
const videoStands = (who: Pick<SaveWho, "accountId" | "contactId">, video: ShownVideo | null, link: OwnVideoLink | undefined): Condition =>
  all(shownVideoIs(who.contactId, video?.id ?? null), ...(link ? [linkStands(who.contactId, who.accountId, link)] : []));
/**
 * Runs a save that relies on `link`. When it wrote nothing because what the link was read from changed since the access check, the link is read again: a sync that kept it is no
 * reason to refuse, so the save runs once more; another link, or none, stays the 409. SQL cannot tell the two apart, as the profile selects the link in code.
 */
async function savedOnLink<T extends { ok: boolean; error?: string }>(database: D1Database, who: Pick<SaveWho, "accountId" | "contactId">, link: OwnVideoLink | undefined, save: (link: OwnVideoLink | undefined) => Promise<T>): Promise<T> {
  const result = await save(link);
  if (!link || result.ok || result.error !== VIDEO_CHANGED) return result;
  const now = await ownVideoLink(database, who.accountId, who.contactId);
  return now && now.url === link.url && now.source !== link.source ? save(now) : result;
}
/** The account was not anonymised (Privacy: `deletion_requests` with status `anonymised`; anonymise keeps the account's contact links and payments). */
const notAnonymisedAccount = (accountId: string): Condition => ({ sql: "NOT EXISTS (SELECT 1 FROM deletion_requests d WHERE d.status = 'anonymised' AND d.account_id = ?)", values: [accountId] });
/** No account linked to the contact (its login link or a registration) was anonymised: anonymising one of them blanked the contact's copy too. */
const notAnonymisedContact = (contactId: string): Condition => ({
  sql: `NOT EXISTS (SELECT 1 FROM deletion_requests d WHERE d.status = 'anonymised' AND (d.account_id IN (SELECT account_id FROM player_account_contacts WHERE contact_id = ?)
    OR d.account_id IN (SELECT player_account_id FROM onboarding_submissions WHERE ghl_contact_id = ? AND player_account_id IS NOT NULL)))`,
  values: [contactId, contactId],
});
/** Issue #769: the stored form and the draft are still the ones an admin's Edit window was opened with (`ShortlistView.version`), read inside the write. */
const sameVersion = (contactId: string, accountId: string, version: ShortlistVersion): Condition => ({
  sql: "(SELECT updated_at FROM shortlist_forms WHERE contact_id = ? AND account_id = ?) IS ? AND (SELECT writers FROM shortlist_drafts WHERE contact_id = ? AND account_id = ?) IS ?",
  values: [contactId, accountId, version.form, contactId, accountId, version.draft],
});
const versionOf = (body: unknown): ShortlistVersion | null => {
  const version = (body as { version?: { form?: unknown; draft?: unknown; held?: unknown } } | null | undefined)?.version;
  const text = (value: unknown) => value === null || typeof value === "string";
  return version && text(version.form) && text(version.draft) ? { form: version.form as string | null, draft: version.draft as string | null, ...(version.held === true ? { held: true as const } : {}) } : null;
};
const all = (...conditions: Condition[]): Condition => ({ sql: conditions.map(condition => condition.sql).join(" AND "), values: conditions.flatMap(condition => condition.values) });

/** The condition, against the stored row, that the form was never submitted. Every statement that uses it runs before the row's upsert in the same batch. */
const neverSubmitted = (contactId: string): Condition => ({ sql: "NOT EXISTS (SELECT 1 FROM shortlist_forms f WHERE f.contact_id = ? AND f.submitted_at IS NOT NULL)", values: [contactId] });
const submittedBefore = (contactId: string): Condition => ({ sql: "EXISTS (SELECT 1 FROM shortlist_forms f WHERE f.contact_id = ? AND f.submitted_at IS NOT NULL)", values: [contactId] });
/** The form's fields that can hold the footage. */
const HELD_LINKS = ["videoHighlight", "fullMatch"] as const satisfies readonly ShortlistField[];
const withoutLinks = (answers: ShortlistAnswers): ShortlistAnswers => ({ ...answers, videoHighlight: "", fullMatch: "" });

/**
 * The bell notice for every active admin, only while the form has never been submitted: the condition runs inside the save's batch, so two racing first saves notify once.
 * Issue #819: none while the player waits for funds; `fundsReceivedShortlistNotice` sends it then.
 */
function noticeStatement(database: D1Database, who: SaveWho, at: string, when: Condition): D1PreparedStatement {
  const { title, body } = shortlistNotice(who.playerName);
  return database.prepare(`INSERT INTO notifications (id, account_id, kind, title, body, href, created_at)
    SELECT lower(hex(randomblob(16))), a.id, ?, ?, ?, ?, ? FROM account a WHERE a.role = 'admin' AND a.status = 'active' AND ${when.sql} AND ${footageOpenSql("?")}`)
    .bind(SHORTLIST_NOTICE_KIND, title, body, shortlistNoticeHref(who.contactId), at, ...when.values, who.contactId);
}
/** One event row, only if `when` (on the stored rows) holds. `detail`: a SQL expression for its `detail_json`. */
function eventStatement(database: D1Database, who: SaveWho, at: string, kind: string, detail: Condition, when: Condition): D1PreparedStatement {
  return database.prepare(`INSERT INTO shortlist_form_events (id, contact_id, at, actor_user_id, kind, detail_json) SELECT ?, ?, ?, ?, ?, ${detail.sql} WHERE ${when.sql}`)
    .bind(crypto.randomUUID(), who.contactId, at, who.actorId, kind, ...detail.values, ...when.values);
}
/**
 * The event's `detail_json`: the fields that changed against the answers read before the batch, with `videoHighlight` decided inside the batch, against the stored link (the #701
 * link of the finished video the player sees, else the form's stored answer), so an overlapping save cannot log a link change that did not happen or miss one that did.
 */
function detailExpression(who: SaveWho, videoId: string | null, fields: readonly string[], videoHighlight: string): Condition {
  const others = fields.filter(field => field !== "videoHighlight"), json = (video: boolean) => JSON.stringify({ fields: SHORTLIST_FIELDS.filter(field => (video && field === "videoHighlight") || others.includes(field)) });
  return {
    sql: `CASE WHEN COALESCE(NULLIF((SELECT y.url FROM player_video_youtube y WHERE y.video_id = ?), ''),
      (SELECT json_extract(s.answers_json, '$.videoHighlight') FROM shortlist_forms s WHERE s.contact_id = ? AND s.account_id = ?), '') IS NOT ? THEN ? ELSE ? END`,
    values: [videoId, who.contactId, who.accountId, videoHighlight, json(true), json(false)],
  };
}

/**
 * One save: the server's check of every field (400 with the errors), then one batch. A player's save decides inside the batch, against the stored row, whether it is the first
 * submit: if so, the admins' bell notice and a `submitted` event; else an `edited` event. Then the row (`submitted_at` set once and kept), and the #701 YouTube link when the
 * contact's shown video is finished: that write also decides inside the batch, against the stored link, so two overlapping saves end with the form and #701 holding the same link.
 * An older player with no portal video keeps the link in the answers only (`youtubeSynced` false: no #701 claim). An admin's save is `admin_edited` and sends no notice.
 * Every write needs the contact to be this account's (`accountForContact`, with no row of another account) and the account not anonymised, else the batch writes nothing (404),
 * and the video the player sees to be `video`, else nothing (409: a replacement arrived; the form, its event and the #701 link stay on one video). No GHL call.
 * Issue #769: the same batch deletes the account's draft, and from the row it writes, no later automatic save can change anything (`saveShortlistDraft`). An admin's save also
 * sends back the Edit window's `version`; when the player saved or drafted since, nothing is written (409).
 * `video`: the shown video read once for this save (the player's `shortlistFormAccess`, the admin's `shownVideo`), the one the access check, the link and the guard all use.
 * `link`: the GHL link the access check relied on, when it did; what it was read from must be the same, else nothing is written (409, see `savedOnLink`). An admin's save relies on none.
 * Two racing first saves give one notice per admin and one `submitted` event.
 */
export async function saveShortlistForm(deps: Deps, who: SaveWho, video: ShownVideo | null, body: unknown, link?: OwnVideoLink): Promise<SaveResult> {
  const database = deps.database, before = await readShortlistForm(database, who.contactId, who.accountId), held = who.admin && !!versionOf(body)?.held;
  const options = { linkLater: held || linkLater(video, await fewClips(database, who.contactId, who.accountId, video), before, who.admin) };
  let parsed = parseShortlistAnswers(body, options);
  // Issue #819: an Edit window opened while the links were held did not show them, so a link left empty there keeps the player's.
  if (held) {
    const typed = before && { ...before.answers, videoHighlight: before.answers.videoHighlight || video?.url || "" }, sent = { ...(body as Partial<ShortlistAnswers>) };
    for (const field of HELD_LINKS) {
      if (sent[field] || !typed?.[field]) continue;
      const kept = parseShortlistAnswers({ ...sent, [field]: typed[field] }, options);
      if (kept.ok || !kept.errors[field]) { sent[field] = typed[field]; parsed = kept; }
    }
  }
  if (!parsed.ok) return { ok: false, status: 400, errors: parsed.errors };
  const at = new Date((deps.now ?? Date.now)()).toISOString(), { answers } = parsed;
  const sameVideo = videoStands(who, video, link), done = video?.status === "done" ? video : null;
  // Issue #769: an admin's save holds only while the player has changed nothing since the Edit window opened (a newer draft, or a newer save).
  const version = who.admin ? versionOf(body) : null;
  if (who.admin && !version) return { ok: false, status: 409, error: PLAYER_CHANGED };
  // Issue #769 (Q6): an admin who leaves the old link in place (the one staff read, or the form's) has not given the new video one, so the player is still asked for it.
  const keptOld = who.admin && video?.status === "done" && !video.url
    && [(await youtubeLinksFor(database, [who.contactId]))[who.contactId], before?.answers.videoHighlight].includes(answers.videoHighlight);
  const mine = all(ownsContact(who.contactId, who.accountId), ownRow(who.contactId, who.accountId), notAnonymisedAccount(who.accountId));
  const current = version ? sameVersion(who.contactId, who.accountId, version) : null;
  const guard = all(mine, sameVideo, ...(current ? [current] : []));
  const fields = changedFields(before && { ...before.answers, videoHighlight: done?.url || before.answers.videoHighlight }, answers);
  const detail = detailExpression(who, done?.id ?? null, fields, answers.videoHighlight);
  const actor = { id: who.accountId, ...(who.actorId !== who.accountId ? { by: who.actorId } : {}) };
  const youtube = done && !keptOld ? await youtubeStatements(database, who.contactId, actor, answers.videoHighlight, at, { ifChanged: true, guard, video: done }) : null;
  const decide = who.admin ? [eventStatement(database, who, at, "admin_edited", detail, guard)] : [
    noticeStatement(database, who, at, all(neverSubmitted(who.contactId), guard)),
    eventStatement(database, who, at, "submitted", detail, all(neverSubmitted(who.contactId), guard)),
    eventStatement(database, who, at, "edited", detail, all(submittedBefore(who.contactId), guard)),
  ];
  // The form's row changes what `sameVersion` reads, so every write under the guard comes before it; the draft goes only when that row is this save's.
  const guarded = [...decide, ...(youtube?.statements ?? [])];
  const results = await database.batch([
    ...guarded,
    database.prepare(`INSERT INTO shortlist_forms (contact_id, account_id, answers_json, submitted_at, grandfathered_at, updated_at, updated_by) SELECT ?, ?, ?, ?, NULL, ?, ? WHERE ${guard.sql}
      ON CONFLICT(contact_id) DO UPDATE SET answers_json = excluded.answers_json, submitted_at = COALESCE(shortlist_forms.submitted_at, excluded.submitted_at),
      updated_at = excluded.updated_at, updated_by = excluded.updated_by WHERE shortlist_forms.account_id = excluded.account_id RETURNING submitted_at`)
      .bind(who.contactId, who.accountId, JSON.stringify(answers), at, at, who.actorId, ...guard.values),
    database.prepare(`DELETE FROM shortlist_drafts WHERE contact_id = ? AND account_id = ? AND ${mine.sql} AND ${sameVideo.sql}
      AND EXISTS (SELECT 1 FROM shortlist_forms f WHERE f.contact_id = ? AND f.account_id = ? AND f.updated_at = ? AND f.updated_by = ?)`)
      .bind(who.contactId, who.accountId, ...mine.values, ...sameVideo.values, who.contactId, who.accountId, at, who.actorId),
    database.prepare(`SELECT ${mine.sql} AS mine, ${sameVideo.sql} AS same, ${current?.sql ?? "1"} AS current, ${footageOpenSql("?")} AS open,
      (SELECT ${formHeldSql("f.contact_id", "f.submitted_at")} FROM shortlist_forms f WHERE f.contact_id = ?) AS held`).bind(...mine.values, ...sameVideo.values, ...(current?.values ?? []), who.contactId, who.contactId),
  ]);
  const now = (results.at(-1)?.results as { mine: number; same: number; current: number; open: number; held: number }[])[0], row = (results[guarded.length].results as { submitted_at: string | null }[])[0];
  if (!row) {
    return !now?.mine ? { ok: false, status: 404, error: NOT_THIS_ACCOUNT } : !now.same ? { ok: false, status: 409, error: VIDEO_CHANGED } : { ok: false, status: 409, error: PLAYER_CHANGED };
  }
  const youtubeSynced = !!youtube && !!results[decide.length + youtube.upsert].meta.changes;
  return { ok: true, submittedAt: row.submitted_at ?? at, kind: who.admin ? "admin_edited" : results[1].meta.changes ? "submitted" : "edited", youtubeSynced, teamSees: now?.open ? "all" : now?.held ? "none" : "answers" };
}

export const ALREADY_SUBMITTED = "This form is already submitted. Reload the page.";
export type DraftSave = { ok: true } | { ok: false; status: 404 | 409; error: string };
/**
 * Issue #769: one automatic save, in one batch. The write itself decides, never a read before it: the contact is still this account's, the account is not anonymised, the form
 * was never submitted (so a late save cannot change a submitted answer) and the video the player sees is still `video`, with `link` as in `saveShortlistForm` (else 409). The draft keeps each browser tab's last
 * `seq` (`writers`), so a late request of any tab changes nothing. `writer` is [a-z0-9]{1,64} (the route checks it). Nothing is checked as a submit, and no event or notice is written.
 */
export async function saveShortlistDraft(deps: Deps, who: Pick<SaveWho, "contactId" | "accountId" | "actorId">, video: ShownVideo | null,
  input: { answers: unknown; writer: string; seq: number }, link?: OwnVideoLink): Promise<DraftSave> {
  const database = deps.database, at = new Date((deps.now ?? Date.now)()).toISOString();
  const mine = all(ownsContact(who.contactId, who.accountId), ownRow(who.contactId, who.accountId), notAnonymisedAccount(who.accountId));
  const sameVideo = videoStands(who, video, link), unsent = neverSubmitted(who.contactId), guard = all(mine, sameVideo, unsent), path = `$."${input.writer}"`;
  const [, after] = await database.batch([
    database.prepare(`INSERT INTO shortlist_drafts (contact_id, account_id, answers_json, video_id, writers, updated_at, updated_by) SELECT ?, ?, ?, ?, json_object(?, ?), ?, ? WHERE ${guard.sql}
      ON CONFLICT(contact_id, account_id) DO UPDATE SET answers_json = excluded.answers_json, video_id = excluded.video_id, writers = json_set(shortlist_drafts.writers, ?, ?),
      updated_at = excluded.updated_at, updated_by = excluded.updated_by WHERE COALESCE(json_extract(shortlist_drafts.writers, ?), -1) < ?`)
      .bind(who.contactId, who.accountId, JSON.stringify(draftAnswers(input.answers)), video?.id ?? (link ? GHL_VIDEO + await digest(link.url) : null), input.writer, input.seq, at, who.actorId, ...guard.values, path, input.seq, path, input.seq),
    database.prepare(`SELECT ${mine.sql} AS mine, ${unsent.sql} AS unsent, ${sameVideo.sql} AS same`).bind(...mine.values, ...unsent.values, ...sameVideo.values),
  ]);
  const now = (after.results as { mine: number; unsent: number; same: number }[])[0];
  if (!now?.mine) return { ok: false, status: 404, error: NOT_THIS_ACCOUNT };
  if (!now.unsent) return { ok: false, status: 409, error: ALREADY_SUBMITTED };
  return now.same ? { ok: true } : { ok: false, status: 409, error: VIDEO_CHANGED };
}

/* ---------- Routes ---------- */

const saved = (result: SaveResult, more: { teamSees?: TeamSees } = {}) => result.ok ? answer({ submittedAt: result.submittedAt, kind: result.kind, youtubeSynced: result.youtubeSynced, ...more })
  : result.status === 400 ? answer({ error: "Check the fields marked in the form.", errors: result.errors }, 400) : answer({ error: result.error }, result.status);
/** Issue #769: the page that sent this was read for another account, contact or video, or before the key existed (no key). */
const stalePage = async (body: unknown, accountId: string, contactId: string, video: ShownVideo | null, link?: OwnVideoLink) =>
  (body as { formKey?: unknown } | null | undefined)?.formKey !== await formKeyOf(accountId, contactId, video, link);
const ownCvUrl = async (database: D1Database, contactId: string, player: GhlPlayerDetail) => ((await readCv(database, contactId).catch(() => null))?.status === "approved" ? CV_OWN_FILE : player.cvUrl);

/**
 * GET or PUT /api/player/shortlist: `player.self`; PUT also same origin, the read-only guard and at most 30 an hour. 404 while `shortlist_v1` is off, and 404 while a player
 * has no footage sent, no highlight link in GHL and no too-few-clips mark (`shortlistFormAccess`). The contact is the session's own (`own`), never from the request. A player who is not paid in full
 * (issue #897): GET says so (`open: false`, with `balance`, what is left to pay, or an older player's settle-date step in `next`), PUT answers 409 and stores nothing.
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
    const access = await shortlistFormAccess(deps, viewer.id, own.contactId);
    if (access.reason === "off" || access.reason === "owner") return answer({ error: SETTING_NOT_FOUND }, 404);
    if (access.reason === "video") return answer({ error: VIDEO_FIRST }, 404);
    if (!access.open) return write ? answer({ error: SHORTLIST_NOT_OPEN }, 409) : answer({ open: false, next: access.reason === "settle" ? access.next : null, balance: access.reason === "payment" ? access.balance : null });
    if (!write) return answer({ open: true, view: await shortlistView(database, own.contactId, viewer.id, access.video, own, await ownCvUrl(database, own.contactId, own.player), undefined, "player", access.link) });
    const who = { contactId: own.contactId, accountId: viewer.id, actorId: actorIdOf(viewer), admin: false, playerName: own.player.name };
    const body = await request.json().catch(() => undefined);
    if (await stalePage(body, viewer.id, own.contactId, access.video, access.link)) return answer({ error: VIDEO_CHANGED }, 409);
    const result = await savedOnLink(database, who, access.link, link => saveShortlistForm(deps, who, access.video, body, link));
    return saved(result, result.ok ? { teamSees: result.teamSees } : {});
  } catch { log("shortlist_form_failed"); return answer({ error: "Your form could not be saved. Try again." }, 500); }
}

type DraftBody = { formKey?: unknown; writer?: unknown; seq?: unknown; answers?: unknown };
/**
 * PUT /api/player/shortlist/draft `{ formKey, writer, seq, answers }` (issue #769): the automatic save before the first submit. `player.self`, same origin, the read-only guard,
 * its own rate limit and a size limit. `own`: the session's own contact ID, never from the request. 404 while `shortlist_v1` is off; 409 while the player is not paid in full (issue #897), once submitted, or for a page read for another account, contact or video.
 */
export async function playerShortlistDraftRoute(request: Request, deps: Deps & { own: (user: Viewer) => Promise<string | null> }, user: Viewer | null | undefined): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "player.self");
  if (denied) return denied;
  const database = deps.database, viewer = user!;
  try {
    const stop = await readOnlyRefusal(database, viewer.id);
    if (stop) return stop;
    if (!(await shortlistEnabled(database))) return answer({ error: SETTING_NOT_FOUND }, 404);
    if (!(await withinRateLimit(database, viewer.id, (deps.now ?? Date.now)(), "shortlist-draft", DRAFT_RATE_LIMIT))) return answer({ error: "Too many attempts. Try again later." }, 429);
    const bytes = await readCapped(request, DRAFT_MAX_BYTES);
    if (!bytes) return answer({ error: "These answers are too long to save." }, 413);
    let body: DraftBody | null = null;
    try { body = JSON.parse(new TextDecoder().decode(bytes)) as DraftBody | null; } catch { /* refused below */ }
    const { formKey, writer, seq, answers } = body ?? {};
    if (typeof formKey !== "string" || typeof writer !== "string" || !/^[a-z0-9]{1,64}$/.test(writer) || !Number.isSafeInteger(seq) || !answers || typeof answers !== "object") return answer({ error: "Not a draft." }, 400);
    const contactId = await deps.own(viewer);
    if (!contactId) return answer({ error: "Your profile is being set up. Try again later." }, 409);
    const access = await shortlistFormAccess(deps, viewer.id, contactId);
    if (access.reason === "off" || access.reason === "owner") return answer({ error: SETTING_NOT_FOUND }, 404);
    if (access.reason === "video") return answer({ error: VIDEO_CHANGED }, 409);
    if (!access.open) return answer({ error: SHORTLIST_NOT_OPEN }, 409);
    if (formKey !== await formKeyOf(viewer.id, contactId, access.video, access.link)) return answer({ error: VIDEO_CHANGED }, 409);
    const who = { contactId, accountId: viewer.id, actorId: actorIdOf(viewer) };
    const result = await savedOnLink(database, who, access.link, link => saveShortlistDraft(deps, who, access.video, { answers, writer, seq: seq as number }, link));
    return result.ok ? answer({ saved: true }) : answer({ error: result.error }, result.status);
  } catch { log("shortlist_draft_failed"); return answer({ error: "Your answers could not be saved. Try again." }, 500); }
}

/** PUT /api/players/<contact id>/shortlist: an admin edits on the player's behalf. `players.detail` with the manage right (`players.list`), same origin; 404 while off or with no account. 409 while `edit` is null. */
export async function adminShortlistFormRoute(request: Request, deps: Deps, user: Viewer | null | undefined, contactId: string): Promise<Response> {
  try { requireSameOrigin(request); } catch { return answer({ error: "Not allowed." }, 403); }
  const denied = workflowDenied(user, "players.detail");
  if (denied) return denied;
  if (!can(user!, "players.list")) return answer({ error: "Not allowed." }, 403);
  if (!(await shortlistEnabled(deps.database))) return answer({ error: SETTING_NOT_FOUND }, 404);
  try {
    const accountId = await accountForContact(deps.database, contactId);
    if (!accountId) return answer({ error: "This player has no portal account." }, 404);
    const { form, waiting } = await readStaffFormState(deps.database, contactId, accountId);
    if (waiting && !form?.submittedAt) return answer({ error: EDIT_AFTER_FUNDS }, 409);
    const video = await shownVideo(deps.database, contactId), body = await request.json().catch(() => undefined);
    // Issue #819: while the player waits for funds, staff do not hear of a new video.
    const videoChanged = waiting ? PLAYER_CHANGED : VIDEO_CHANGED;
    if (await stalePage(body, accountId, contactId, video)) return answer({ error: videoChanged }, 409);
    const result = await saveShortlistForm(deps, { contactId, accountId, actorId: user!.id, admin: true, playerName: "" }, video, body);
    return saved(!result.ok && result.status === 409 && result.error === VIDEO_CHANGED ? { ...result, error: videoChanged } : result);
  } catch { log("shortlist_admin_form_failed"); return answer({ error: "The form could not be saved. Try again." }, 500); }
}

/* ---------- Staff view ---------- */

export type ShortlistFormEvent = { at: string; kind: string; actorName: string; fields: string[] };
/**
 * The Player Detail Shortlist card's form part: the state, the portal answers (null: none stored), GHL's Shortlist answers for the fallback (from the D1 copy), the view the admin's
 * Edit opens (the draft, the saved answers or the prefill) and the newest events. Issue #769: `draft` says an unsubmitted draft exists and what a submit of it would refuse; its
 * values never show as the player's answers. D1 only. `cvRemoved` (issue #727): an anonymised player's CV is not linked.
 * Issue #819: while the player waits for the first funds, a form or a draft from this time reads as if there were none (`readStaffFormState`), its log lines are left out and no link the
 * player typed is shown; a form sent before stays. `edit` is null then unless such a form is shown: an edit would write over answers staff cannot see. It is null with a hidden form or
 * without one, so it tells staff nothing.
 */
export type AdminShortlistForm = {
  state: ShortlistFormState; updatedAt: string | null; answers: ShortlistAnswers | null; ghl: IntakeSection[]; edit: ShortlistView | null; events: ShortlistFormEvent[];
  draft?: { updatedAt: string; missing: ShortlistField[] };
};
export async function adminShortlistForm(database: D1Database, contactId: string, accountId: string, fallback?: ProfileFallback & { cvUrl?: string }, cvRemoved = false): Promise<AdminShortlistForm> {
  const [profile, cv, video, { form: state, waiting, sentHeld }] = await Promise.all([copiedProfile(database, contactId).catch(() => undefined), readCv(database, contactId).catch(() => null), shownVideo(database, contactId),
    readStaffFormState(database, contactId, accountId)]);
  const view = waiting && !state?.submittedAt ? null
    : await shortlistView(database, contactId, accountId, video, profile, cvRemoved ? "" : cv?.status === "approved" ? cvReviewFile(contactId) : profile?.player.cvUrl ?? fallback?.cvUrl ?? "", fallback);
  const edit: ShortlistView | null = view && waiting ? { ...view, answers: withoutLinks(view.answers), linkLater: true, version: { ...view.version!, held: true } } : view;
  const [stored, draft, links] = await Promise.all([sentHeld ? null : readShortlistForm(database, contactId, accountId), readShortlistDraft(database, contactId, accountId), youtubeLinksFor(database, [contactId])]);
  const { results } = await database.prepare(`SELECT e.at, e.kind, e.detail_json, a.name FROM shortlist_form_events e LEFT JOIN account a ON a.id = e.actor_user_id
    WHERE e.contact_id = ? AND (e.kind = 'admin_edited' OR NOT ${formHeldSql("e.contact_id", "e.at")}) ORDER BY e.at DESC, e.rowid DESC LIMIT 10`).bind(contactId).all<{ at: string; kind: string; detail_json: string; name: string | null }>();
  const hidden = (fields: readonly string[]) => waiting ? fields.filter(field => !HELD_LINKS.some(link => link === field)) : [...fields];
  const fieldsOf = (json: string) => { try { const value = JSON.parse(json) as { fields?: unknown }; return Array.isArray(value.fields) ? value.fields.filter((item): item is string => typeof item === "string") : []; } catch { return []; } };
  return {
    state, updatedAt: stored?.updatedAt ?? null,
    // The video highlight is the link staff use: the newest there is, so a new video with no link yet keeps the old one. Issue #819: while the player waits for funds, only a finished video's.
    answers: stored ? waiting ? { ...withoutLinks(stored.answers), videoHighlight: links[contactId] ?? "" } : { ...stored.answers, videoHighlight: links[contactId] || stored.answers.videoHighlight } : null,
    ...(draft && edit ? { draft: { updatedAt: draft.updatedAt, missing: missingFields(edit.answers, edit) } } : {}),
    ghl: profile ? intakeSections(profile.contact, profile.fields, "admin").find(collection => collection.key === "shortlist")?.sections ?? [] : [], edit,
    events: results.map(row => ({ at: row.at, kind: row.kind, actorName: row.name ?? "System", fields: hidden(fieldsOf(row.detail_json)) })),
  };
}

/* ---------- Grandfathering (owner decision 7: shortlisted on release day stays shortlisted) ---------- */

export { GRANDFATHER_DONE_KEY };
export const GRANDFATHER_CURSOR_KEY = "shortlist_grandfather_cursor", GRANDFATHER_BATCH = 25;
/** The contact whose grandfathering write last lost to a change of owner (issue #723): the next call checks it again, and a second loss there is a confirmed skip. */
export const GRANDFATHER_RECHECK_KEY = "shortlist_grandfather_recheck";
/**
 * The bounds of one call: at most `maxBatches` pages of `GRANDFATHER_BATCH` contacts, and at most `queryBudget` D1 queries. A Worker invocation may make 1,000 D1 queries
 * (Workers Paid; one `batch` counts as one). The 15-minute cron shares its invocation with every other scheduled job, so it spends at most 400 here; the on-demand route runs
 * alone and spends at most 800.
 */
export const GRANDFATHER_CRON = { maxBatches: 8, queryBudget: 400 } as const, GRANDFATHER_ON_DEMAND = { maxBatches: 20, queryBudget: 800 } as const;
/** Kept free before each contact: more than one contact's check and its writes take (measured in tests/shortlist-form-702.test.ts). */
export const CONTACT_QUERY_RESERVE = 30;
export type GrandfatherCounts = { shortlistGrandfatherChecked: number; shortlistGrandfathered: number; shortlistGrandfatherDone: boolean; shortlistGrandfatherBatches: number };
const setting = (database: D1Database, key: string, value: string, at: string) => database.prepare(`INSERT INTO portal_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'shortlist-grandfather')
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`).bind(key, value, at);
/** Every contact with a portal account (a login link or a registration) and no form row yet, in contact ID order after `cursor`. */
const CANDIDATES_SQL = `SELECT contact_id FROM (SELECT contact_id FROM player_account_contacts UNION SELECT ghl_contact_id FROM onboarding_submissions
  WHERE player_account_id IS NOT NULL AND ghl_contact_id IS NOT NULL AND ghl_contact_id <> '') c
  WHERE contact_id > ? AND NOT EXISTS (SELECT 1 FROM shortlist_forms f WHERE f.contact_id = c.contact_id) ORDER BY contact_id LIMIT ?`;

/**
 * A one-time snapshot, run in bounded calls. Each contact after the cursor that the rule before the form (live and paid, `shortlistedBeforeForm`) calls shortlisted and that has
 * no form row gets one: `grandfathered_at` set, `submitted_at` NULL, the answers prefilled from its GHL Shortlist answers and legacy links (the D1 copy; never GHL live), and a
 * `grandfathered` event. The row insert does nothing when a row exists and the event has a fixed ID, so a repeat or a concurrent run adds nothing twice. The cursor moves past
 * each contact checked: a write, or a confirmed skip (not eligible, a row already, anonymised). A failed check stops the call there (the next call retries it). So does a write
 * that lost to a change of owner (issue #723): the contact is noted (`GRANDFATHER_RECHECK_KEY`) and the next call checks it under its new owner; if that recheck loses to a
 * change of owner again, it counts as a confirmed skip, so one contact cannot stall the job. A page shorter than the batch is the end: the done marker is written, every later call
 * returns at once, and from then on the Shortlist needs the form (`readStaffFormState`). Only while `shortlist_v1` is on. An anonymised account, or a contact any anonymised
 * account is linked to, never gets a row: the insert itself checks it, since anonymise keeps the contact link, the payment and the live state.
 * Late enablement: the job grandfathers whoever is live and paid when it reaches them, so turning `shortlist_v1` on long after a deploy also grandfathers the players who became
 * paid in between. `shortlist_v1` is already on in staging and production, so the job starts with the first cron call after the deploy.
 */
export async function runShortlistGrandfather(deps: Deps & { batch?: number; maxBatches?: number; queryBudget?: number }): Promise<GrandfatherCounts> {
  const counts: GrandfatherCounts = { shortlistGrandfatherChecked: 0, shortlistGrandfathered: 0, shortlistGrandfatherDone: false, shortlistGrandfatherBatches: 0 };
  const counted = countedDatabase(deps.database), database = counted.database;
  if (!(await shortlistEnabled(database))) return counts;
  const read = async (key: string) => (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? null;
  if (await read(GRANDFATHER_DONE_KEY)) return { ...counts, shortlistGrandfatherDone: true };
  const batch = Math.max(1, Math.min(deps.batch ?? GRANDFATHER_BATCH, 200)), maxBatches = Math.max(1, deps.maxBatches ?? GRANDFATHER_CRON.maxBatches);
  const budget = deps.queryBudget ?? GRANDFATHER_CRON.queryBudget, room = () => counted.used() + CONTACT_QUERY_RESERVE <= budget;
  const start = (await read(GRANDFATHER_CURSOR_KEY)) ?? "", recheck = await read(GRANDFATHER_RECHECK_KEY);
  let last = start, stopped = false, ownerChanged: string | null = null;
  while (!stopped && !counts.shortlistGrandfatherDone && counts.shortlistGrandfatherBatches < maxBatches && room()) {
    const { results } = await database.prepare(CANDIDATES_SQL).bind(last, batch).all<{ contact_id: string }>();
    counts.shortlistGrandfatherBatches += 1;
    for (const { contact_id: contactId } of results) {
      if (!room()) { stopped = true; break; }
      try {
        const outcome = await grandfatherOne({ ...deps, database }, contactId);
        if (outcome === "owner_changed" && contactId !== recheck) { log("shortlist_grandfather_owner_changed"); ownerChanged = contactId; stopped = true; break; }
        if (outcome === "owner_changed") log("shortlist_grandfather_recheck_skipped");
        if (outcome === "grandfathered") counts.shortlistGrandfathered += 1;
        counts.shortlistGrandfatherChecked += 1;
        last = contactId;
      } catch { log("shortlist_grandfather_contact_failed"); stopped = true; break; }
    }
    if (!stopped && results.length < batch) counts.shortlistGrandfatherDone = true;
  }
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const writes = [...(last !== start ? [setting(database, GRANDFATHER_CURSOR_KEY, last, at)] : []), ...(ownerChanged ? [setting(database, GRANDFATHER_RECHECK_KEY, ownerChanged, at)] : []),
    ...(counts.shortlistGrandfatherDone ? [setting(database, GRANDFATHER_DONE_KEY, at, at)] : [])];
  if (writes.length) await database.batch(writes);
  return counts;
}

/**
 * One contact. `grandfathered`: it got a row. `skipped`: a confirmed skip (no owner, not eligible, a row already, or anonymised). `owner_changed`: the insert wrote nothing
 * because the contact's owner changed after this check read it (read in the same batch), so the new owner was never checked.
 */
async function grandfatherOne(deps: Deps, contactId: string): Promise<"grandfathered" | "skipped" | "owner_changed"> {
  const database = deps.database, accountId = await accountForContact(database, contactId);
  if (!accountId) return "skipped";
  const videoUrl = async () => {
    const url = (await database.prepare("SELECT json_extract(list_json, '$.videoUrl') AS url FROM player_contacts WHERE contact_id = ? AND json_valid(list_json)").bind(contactId).first<{ url: unknown }>())?.url;
    return typeof url === "string" ? url : "";
  };
  if (!(await shortlistedBeforeForm(database, contactId, accountId, videoUrl))) return "skipped";
  const at = new Date((deps.now ?? Date.now)()).toISOString(), profile = await copiedProfile(database, contactId).catch(() => undefined);
  const answers = shortlistPrefill(await shortlistSources(database, contactId, accountId, profile));
  const owner = ownsContact(contactId, accountId), allowed = all(owner, notAnonymisedAccount(accountId), notAnonymisedContact(contactId));
  const [inserted, , still] = await database.batch([
    database.prepare(`INSERT INTO shortlist_forms (contact_id, account_id, answers_json, submitted_at, grandfathered_at, updated_at, updated_by)
      SELECT ?, ?, ?, NULL, ?, ?, 'shortlist-grandfather' WHERE ${allowed.sql} ON CONFLICT(contact_id) DO NOTHING`).bind(contactId, accountId, JSON.stringify(answers), at, at, ...allowed.values),
    database.prepare(`INSERT OR IGNORE INTO shortlist_form_events (id, contact_id, at, actor_user_id, kind, detail_json) SELECT ?, ?, ?, 'shortlist-grandfather', 'grandfathered', '{"fields":[]}'
      WHERE EXISTS (SELECT 1 FROM shortlist_forms WHERE contact_id = ? AND grandfathered_at = ?)`).bind(`grandfathered:${contactId}`, contactId, at, contactId, at),
    database.prepare(`SELECT ${owner.sql} AS same`).bind(...owner.values),
  ]);
  if (inserted.meta.changes) return "grandfathered";
  return (still.results as { same: number }[])[0]?.same ? "skipped" : "owner_changed";
}

/**
 * The anonymise statements for one account: its own form rows (`account_id`), their events and the admins' bell notices about them, found from those rows inside the batch, so
 * they run before the rows go. Never by contact: an old guardian match can link the account to a contact another account owns, and that owner's form stays. The notice's link is
 * `shortlistNoticeHref` built in SQL; contact IDs are URL-safe (GHL IDs), so `encodeURIComponent` leaves them as they are. Issue #769: its drafts too.
 */
export function shortlistPrivacyStatements(database: D1Database, accountId: string): D1PreparedStatement[] {
  const forms = "SELECT contact_id FROM shortlist_forms WHERE account_id = ?";
  return [
    database.prepare(`DELETE FROM shortlist_form_events WHERE contact_id IN (${forms})`).bind(accountId),
    database.prepare(`DELETE FROM notifications WHERE kind = ? AND href IN (SELECT '/players/' || contact_id || '?open=shortlist#shortlist' FROM shortlist_forms WHERE account_id = ?)`)
      .bind(SHORTLIST_NOTICE_KIND, accountId),
    database.prepare("DELETE FROM shortlist_forms WHERE account_id = ?").bind(accountId),
    database.prepare("DELETE FROM shortlist_drafts WHERE account_id = ?").bind(accountId),
  ];
}
