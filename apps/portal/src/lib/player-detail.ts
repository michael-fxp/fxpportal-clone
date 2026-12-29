import type { ActivityType } from "./activity-log";
import type { FilmingGuideStatus } from "./filming-guide";
import { managerTitle } from "./manager-title";
import type { PlayerTasksView } from "./player-tasks";
import type { EditForm } from "./player-edit";
import type { LevelRange, LevelTier } from "./levels";
import { phoneCountries } from "@fxp/design-system/phone";
import type { StatusTone } from "@fxp/design-system";
import { cvAwaitsPlayer, cvNeedsAdmin } from "./cv";
import { PLAYER_TEAM_HREF } from "./messages";
import type { PlayerCv } from "./cv";
import type { GuardianDetails } from "./guardian";
import type { IntakeCollection } from "./intake-fields";
import type { PaymentLinkState } from "./payment-link";
import type { Issue } from "./player-issues";
import { LINK_PAID_PREFIX, OPEN_PAID_PREFIX, OPEN_VERIFIED_PREFIX, formatMinor } from "./payments";
import type { ApprovalStatus, RegistrationStatus } from "./player-approvals";
import { tabLabels } from "./players";
import { POSITION_NAMES, countryCode, normalizePosition } from "./field-lists";

import type { Player, PlayerDetailFields, PlayerTab } from "./players";
import type { VideoStatus, VideoSummary } from "./video";

/**
 * Pure helpers for the Player Detail page (plan 0068): labels, the next action and the activity list. The server composes the data
 * (`server/player-detail.ts`); everything shown on the page is real GHL or D1 data, and a missing value is shown as "Not recorded".
 */
export const NOT_RECORDED = "Not recorded";

export const DETAIL_TABS = [
  { value: "overview", label: "Overview" }, { value: "ghl", label: "GHL Details" }, { value: "assets", label: "Assets" }, { value: "opportunities", label: "Opportunities" }, { value: "activity", label: "Activity" },
  { value: "social", label: "Social Media" }, { value: "payments", label: "Payments" },
  // Plan 0091: the player's own Home only. The player's Assets tab became these two.
  { value: "cv", label: "CV Upload" }, { value: "video", label: "Video Highlights" },
] as const;
export type DetailTab = typeof DETAIL_TABS[number]["value"];
/** Who is reading the page: `admin` on /players/<id>, `player` on their own Home (plan 0073). */
export type DetailAudience = "admin" | "player";
/** The player's tabs, in this order (plan 0091). */
/** Issue #143: CV Upload and Video Highlights moved into the wizard on the player Home (/player/home). Owner, 18 Nov: no Intake either; My profile keeps Overview and Activity. */
const PLAYER_DETAIL_TABS: readonly DetailTab[] = ["overview", "activity"];
const PLAYER_ONLY_TABS: readonly DetailTab[] = ["cv", "video"];
/** The tabs this audience has, in its order. */
export const detailTabs = (audience: DetailAudience = "admin") => (audience === "admin"
  ? DETAIL_TABS.filter(tab => !PLAYER_ONLY_TABS.includes(tab.value))
  : PLAYER_DETAIL_TABS.map(value => DETAIL_TABS.find(tab => tab.value === value)!));
/**
 * The tab named in `?tab=`, or Overview for anything else, including a tab this audience does not have.
 * Plan 0091: a player's old `?tab=assets` (CV emails already sent, bookmarks) opens CV Upload; the address is left as it is.
 * Issue #394: the staff Intake tab is GHL Details (`ghl`); an old `?tab=intake` link still opens it. A player has neither, so it is Overview for them.
 */
export const detailTab = (value: unknown, audience: DetailAudience = "admin"): DetailTab => {
  const asked = audience === "player" && value === "assets" ? "cv" : audience === "admin" && value === "intake" ? "ghl" : value;
  return detailTabs(audience).find(tab => tab.value === asked)?.value ?? "overview";
};

/** "1-Window" for a Single-window player, "2-Window" for Double. */
export const pathwayLabel = (window: Player["window"]) => (window === "Double" ? "2-Window" : "1-Window");

/** Issue #179: the positions an opportunity can name, code and full name, for the Opportunities log. */
export const POSITION_OPTIONS = Object.entries(POSITION_NAMES).map(([value, name]) => ({ value, label: `${name} (${value})` }));
/** "Central Midfielder" for "CM"; anything else as it is. */
export const positionName = (code: string) => POSITION_NAMES[code.toUpperCase() as keyof typeof POSITION_NAMES] ?? code;
/** The position code of a GHL answer ("CM" or "Central Midfielder"), or null when it is not one of the known positions. */
export const positionCode = (value: string): string | null => normalizePosition(value);
/**
 * The player card's position chip (issue #171): the first position, as a short code with its full name. A known code ("CM") or full name ("Central Midfielder") maps to
 * the code; anything else keeps GHL's text for both. undefined without a position.
 */
export function cardPosition(positions: readonly string[]): { code: string; name: string } | undefined {
  const value = positions.map(item => item.trim()).find(Boolean);
  if (!value) return undefined;
  const code = normalizePosition(value);
  return code ? { code, name: POSITION_NAMES[code] } : { code: value, name: value };
}
/** "Striker (ST)" for a known code; anything else as GHL has it. */
export const positionLabel = (code: string) => { const upper = code.toUpperCase() as keyof typeof POSITION_NAMES; return POSITION_NAMES[upper] ? `${POSITION_NAMES[upper]} (${upper})` : code; };

/** `dmy`: the player's own screens read DD/MM/YYYY (issue #171). */
const day = (iso: string, zone = "UTC", dmy = false) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString(dmy ? "en-GB" : "en-US", dmy ? { day: "2-digit", month: "2-digit", year: "numeric", timeZone: zone } : { month: "short", day: "2-digit", year: "numeric", timeZone: zone });
/** "Feb 14, 2002 (24)", or null without a date of birth. */
export const birthLabel = (dateOfBirth: string | null, age: number | null, dmy = false) => (dateOfBirth ? `${day(dateOfBirth, "UTC", dmy)}${age === null ? "" : ` (${age})`}` : null);
/** "Sep 14, 2026" in the business time zone. */
export const eventDate = (iso: string, zone = "Asia/Manila", dmy = false) => day(iso, zone, dmy);

/** "just now", "5m ago", "2h ago", "3 days ago", "2 months ago", "1 year ago". A moment in the future reads "just now". */
export function relativeTime(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24), plural = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"} ago`;
  if (days < 30) return plural(days, "day");
  if (days < 365) return plural(Math.floor(days / 30), "month");
  return plural(Math.floor(days / 365), "year");
}

/** ISO code of a country name, nationality or code (moved to lib/field-lists.ts, issue #277). */
export { countryCode };
/** The emoji flag of a country ("🇵🇭" for Philippines or PH), or "" when the country is not known. */
export function flagEmoji(country: string): string {
  const code = countryCode(country);
  return code ? String.fromCodePoint(...[...code.toUpperCase()].map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65)) : "";
}

/** The countries a player can play for (GHL "Passport Countries", issue #171), as ISO codes and names for the profile card's flags: unknown answers dropped, each country once. */
export function eligibleCountries(passports: readonly string[]): { code: string; name: string }[] {
  const seen = new Set<string>();
  return passports.flatMap(answer => {
    const code = countryCode(answer);
    if (!code || seen.has(code)) return [];
    seen.add(code);
    return [{ code, name: phoneCountries.find(item => item.iso === code)?.name ?? answer.trim() }];
  });
}

/**
 * Issue #658: the player's nationality, the first passport country that names a known country, or null. The setup form has no Nationality field, so callers
 * (draft CV, Me card, club card, staff thread) never read an older plan's stored `profile_json.nationality`.
 */
export const nationalityOf = (passports: readonly string[]): { code: string; name: string } | null => eligibleCountries(passports)[0] ?? null;

/** The Players list the player is in (the D1 status, plan 0083), as a badge. A contact with no `player_contacts` row is "Not in a list", whatever its GHL Program Status. */
export function programBadge(player: Pick<PlayerDetailFields, "list">): { label: string; tone: StatusTone } {
  const TONES: Record<PlayerTab, StatusTone> = { active: "success", completed: "info", paused: "warning", onboarding: "neutral" };
  if (player.list) return { label: tabLabels[player.list].replace(/ Players$/, ""), tone: TONES[player.list] };
  return { label: "Not in a list", tone: "neutral" };
}

export type PaymentLabel = "Paid in full" | "Deposit paid" | "Awaiting payment" | "No payment record";
/** From the payments ledger: verified payments against the price. Reported payments that are not verified do not count. */
export function paymentStatusLabel(summary: { priceMinor: number; verifiedMinor: number } | null): PaymentLabel {
  if (!summary || summary.priceMinor <= 0) return "No payment record";
  if (summary.verifiedMinor >= summary.priceMinor) return "Paid in full";
  return summary.verifiedMinor > 0 ? "Deposit paid" : "Awaiting payment";
}

/** Rows of the portal's own tables for one player, as `activityFrom` reads them. */
export type ActivityInput = {
  submissions: readonly { id: string; submittedAt: string; resubmittedFrom: string | null; closerName: string | null }[];
  /** `actorName`: who decided (staff only; the player's own view drops it). */
  decisions: readonly { id: string; decision: "approved" | "changes_requested" | "rejected"; decidedAt: string; actorName?: string | null }[];
  links: readonly { id: string; sentAt: string }[];
  payments: readonly { entryId: string; type: "payment_reported" | "payment_verified" | "reversal"; amountMinor: number; currency: string; createdAt: string; reversesPayment: boolean; entryKey?: string | null }[];
  pauses: readonly { id: string; startedAt: string; resumedAt: string | null; reason: string }[];
  /** The player's own uploads (CV file sent for the check, highlight footage sent). Shown to both audiences. */
  uploads?: readonly { id: string; kind: "cv" | "video"; at: string }[];
  /** Issue #163: an own CV the player deleted, or a highlight submission they withdrew. Shown to both audiences. */
  withdrawals?: readonly { id: string; kind: "cv" | "video"; at: string }[];
  /** Admin only: edits saved in the Edit player modal and Sync with GHL clicks (audit_events), with who did them. Never in the player's own view. */
  changes?: readonly PlayerChange[];
};
/** One `player.edited`, `player.synced` or (issue #356) `player.manager_set` audit row: `fields` are the labels of the edited details; `manager` the new manager's name, null when cleared. */
export type PlayerChange = { id: string; at: string; action: "edited" | "synced" | "manager"; actorName: string | null; fields: readonly string[]; manager?: string | null };

/** The activity title of an edit or a sync, with who did it. */
export function changeTitle(change: Pick<PlayerChange, "action" | "actorName" | "fields" | "manager">): string {
  const by = change.actorName ? ` by ${change.actorName}` : "";
  if (change.action === "manager") return `${managerTitle(change.manager ?? null)}${by}`;
  return change.action === "synced" ? `Synced with GHL${by}` : `Edited player details${change.fields.length ? `: ${change.fields.join(", ")}` : ""}${by}`;
}
/** `type` is the Activity tab's filter (issue #275); `actor` who did it, where known and not already in the title; `href` the related page. */
export type ActivityEvent = { id: string; at: string; title: string; tone: StatusTone; type?: ActivityType; actor?: string; href?: string };

/** Every recorded event, newest first: submitted, decided, payment link sent, payments reported, verified or reversed, paused and unpaused, and (admin only) edits and GHL syncs. Price changes are not events. */
export function activityFrom(input: ActivityInput): ActivityEvent[] {
  const events: ActivityEvent[] = [];
  for (const row of input.submissions) events.push({ id: `submitted-${row.id}`, at: row.submittedAt, tone: "info", type: "status", title: `${row.resubmittedFrom ? "Corrected registration resubmitted" : "Registration submitted"}${row.closerName ? ` by ${row.closerName}` : ""}` });
  const DECIDED = { approved: ["Registration approved", "success"], changes_requested: ["Changes requested", "warning"], rejected: ["Registration rejected", "danger"] } as const;
  for (const row of input.decisions) events.push({ id: `decision-${row.id}`, at: row.decidedAt, title: DECIDED[row.decision][0], tone: DECIDED[row.decision][1], type: "status", ...(row.actorName?.trim() ? { actor: row.actorName.trim() } : {}) });
  for (const row of input.links) events.push({ id: `link-${row.id}`, at: row.sentAt, title: "Payment link sent", tone: "info", type: "payment" });
  // A form amount with its automatic verification (plan 0079) is one event.
  const keys = new Set(input.payments.map(row => row.entryKey));
  const fromForm = (key: string | null | undefined) => key?.startsWith(OPEN_PAID_PREFIX) && keys.has(`${OPEN_VERIFIED_PREFIX}${key.slice(OPEN_PAID_PREFIX.length)}`);
  for (const row of input.payments) {
    if ((row.type === "reversal" && !row.reversesPayment) || row.entryKey?.startsWith(OPEN_VERIFIED_PREFIX)) continue;
    const money = formatMinor(row.amountMinor, row.currency);
    const [title, tone]: [string, StatusTone] = fromForm(row.entryKey) ? [`Payment of ${money} entered on the form, counted as verified`, "success"] : row.entryKey?.startsWith(LINK_PAID_PREFIX) ? [`Payment of ${money} reported by payment link`, "neutral"] : row.type === "payment_reported" ? [`Payment of ${money} reported`, "neutral"] : row.type === "payment_verified" ? [`Payment of ${money} verified`, "success"] : [`Payment of ${money} reversed`, "danger"];
    events.push({ id: `payment-${row.entryId}`, at: row.createdAt, title, tone, type: "payment" });
  }
  for (const row of input.pauses) {
    events.push({ id: `paused-${row.id}`, at: row.startedAt, title: row.reason ? `Paused: ${row.reason}` : "Paused", tone: "warning", type: "status" });
    if (row.resumedAt) events.push({ id: `resumed-${row.id}`, at: row.resumedAt, title: "Unpaused", tone: "success", type: "status" });
  }
  for (const row of input.uploads ?? []) events.push({ id: `upload-${row.id}`, at: row.at, title: row.kind === "cv" ? "CV uploaded" : "Highlight footage sent", tone: "info", type: row.kind });
  for (const row of input.withdrawals ?? []) events.push({ id: `withdrawn-${row.id}`, at: row.at, title: row.kind === "cv" ? "Uploaded CV deleted by the player" : "Highlight submission withdrawn by the player", tone: "warning", type: row.kind });
  for (const row of input.changes ?? []) events.push({ id: `${row.action}-${row.id}`, at: row.at, title: changeTitle(row), tone: row.action === "synced" ? "neutral" : "info", type: "account" });
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id));
}

/** `action` either opens another page (`href`) or switches to a tab of this one (`tab`). */
export type NextAction = { kind: "approval" | "payment" | "assets" | "none"; title: string; description: string; action?: { label: string; href?: string; tab?: DetailTab } };

/** The CV is missing only with no record and no GHL link: an approved CV or a kept old link is not missing (plan 0075). Any other record has its own wording. */
const cvMissing = (cv: Pick<PlayerCv, "status"> | null | undefined, player: Pick<Player, "cvUrl">) => (cv ? false : !player.cvUrl);

/** One task for the admin, first match: a registration waiting for approval, a payment still owed, a CV in the workflow (plan 0075), a missing CV or video; else nothing. */
export function nextActionFor(state: { submission: { id: string; status: ApprovalStatus } | null; payment: PaymentLabel; player: Pick<Player, "cvUrl" | "videoUrl">; cv?: Pick<PlayerCv, "status" | "contactId" | "held" | "portalFlow" | "revisionBy"> | null; cvRemoved?: boolean }): NextAction {
  // Issue #727: a removed CV waits on nobody, and nobody is asked to add it again.
  const { submission, payment, player, cvRemoved } = state, cv = cvRemoved ? null : state.cv;
  if (submission?.status === "pending_review") return { kind: "approval", title: "Registration awaiting approval", description: "Review the registration and the payment receipt.", action: { label: "Review in Approvals", href: `/approvals/${encodeURIComponent(submission.id)}` } };
  if (submission?.status === "awaiting_payment") return { kind: "payment", title: "Awaiting payment", description: "No payment receipt yet. The payment link is sent from the registration's review page.", action: { label: "Open in Approvals", href: `/approvals/${encodeURIComponent(submission.id)}` } };
  if (payment === "Awaiting payment" || payment === "Deposit paid") return { kind: "payment", title: payment === "Deposit paid" ? "Balance outstanding" : "Awaiting payment", description: "Verified payments do not cover the program price yet.", action: { label: "View payments", tab: "payments" } };
  // Issue #654: a change the team asked for waits on the player's reply in Messages. A reply moves nothing, so the CV stays in the CV Review queue until an admin uploads the update.
  if (cv && !cv.held && cvAwaitsPlayer(cv.status, cv.revisionBy)) return { kind: "assets", title: "Waiting for the player's reply about the CV", description: "The team asked for a change. When the player replies in Messages, update the CV from CV Review; it stays in the queue until then.", action: { label: "Open CV Review", href: `/cv-review/${encodeURIComponent(cv.contactId ?? "")}` } };
  if (cv && !cv.held && cvNeedsAdmin(cv.status, cv.portalFlow)) return { kind: "assets", title: "CV to review", description: "This player's CV is waiting on an admin.", action: { label: "Open CV Review", href: `/cv-review/${encodeURIComponent(cv.contactId ?? "")}` } };
  if (cv && (cv.status === "ready_for_player" || cv.status === "own_failed")) return { kind: "assets", title: "Waiting on the player", description: "The player answers next, from their Player Portal." };
  const noCv = !cvRemoved && cvMissing(cv, player), missing = [noCv && "CV", !player.videoUrl && "highlight video"].filter(Boolean);
  if (missing.length) return { kind: "assets", title: `${missing.join(" and ").replace(/^./, letter => letter.toUpperCase())} missing`, description: noCv ? "The player adds their CV from their Player Portal." : "It shows here once it is on the player's GHL record.", action: { label: "View assets", tab: "assets" } };
  return { kind: "none", title: "No pending action", description: "Nothing needs your attention for this player." };
}

/** Issue #394: the note under the staff Next Action card while the player's work is not open yet. */
export const NEXT_ACTION_LOCKED = "Locked until payment & onboarding complete.";
const NOT_APPROVED_YET: readonly RegistrationStatus[] = ["pending_review", "awaiting_payment", "changes_requested", "proof_uploaded", "card_requested", "card_link_sent"];
/**
 * Issue #394: the locked note shows while the player is held (`isHeld`, #366: waiting for funds with no invoice details yet) or their newest registration is not approved yet
 * (old flow: before approval; new flow: before the funds are received). No registration in the portal (onboarded before it) and a registration on hold: no note.
 */
export const nextActionLocked = (state: { held: boolean; registration: RegistrationStatus | null | undefined }) => state.held || (!!state.registration && NOT_APPROVED_YET.includes(state.registration));

/** Issue #844: `range` is what Edit player and the Shortlist card open with: the range in use (a single level is from and to the same tier), null with no tier or the plan's level alone. */
export type PlayerLevels = { set: LevelTier | null; plan: LevelTier | null; range: LevelRange | null };
/** What the page and `GET /api/players/[id]` return. Dates are ISO strings; `activity` is newest first. */
export type PlayerDetail = {
  player: PlayerDetailFields;
  /** The newest registration in the portal for this player, if any (players onboarded before the portal have none). */
  submission: { id: string; status: ApprovalStatus; submittedAt: string } | null;
  /** The closer or admin who submitted that registration. */
  closer: { name: string } | null;
  payment: { label: PaymentLabel; priceMinor: number; verifiedMinor: number; remainingMinor: number; currency: string } | null;
  /** An open pause recorded in the portal. */
  pause: { reason: string; startedAt: string } | null;
  /** The guardian the player saved in Settings (plan 0073), for the admin's read-only row. Never in the player's own view: they manage it in Settings. */
  guardian: GuardianDetails | null;
  /** The player's newest video in the portal (plan 0076), read only, for staff. Not in the player's own view: their card comes with PR B. */
  video?: VideoSummary | null;
  /** Issue #228: staff only: when the player watched the filming guide, that they did not, or that the gate is off. Never in the player's own view. */
  filmingGuide?: FilmingGuideStatus;
  /** Issue #822: staff only: when the player said they have too few clips to send, while they have no video. */
  tooFewClipsAt?: string;
  /** Issue #876: staff only: what opportunity matching lacks for a migrated player, each with the link where staff set it. Absent when nothing is missing and for any other player. */
  matchGaps?: Issue[];
  /** The final link of a portal video in `done`, from D1 (plan 0076): what the Highlight video row shows when GHL has no link. Never an earlier status, which a player may not open (decision 2). */
  doneVideoUrl?: string;
  /** The CV workflow's record in D1 (plan 0075); null when the player has made no choice yet. */
  cv: PlayerCv | null;
  /** Issue #727, staff only: the player was anonymised, so the portal holds no CV of theirs. `cv.status` still names the last step it reached. Never in the player's own view. */
  cvRemoved?: true;
  activity: ActivityEvent[];
  nextAction: NextAction;
  /** When the profile was copied from GHL into D1 (plan 0084), for the admin's "Copied from GHL" line; null or absent when it was read from GHL live. Never in the player's own view. */
  copiedAt?: string | null;
  /** Admin only: the contact was approved while GHL was read-only, so the profile is the approved registration's and GHL has no contact to edit or sync. */
  portalOnly?: boolean;
  /** Admin only: the Edit player modal's fields and current values. Never in the player's own view. */
  edit?: EditForm;
  /** Issue #763: `player.level` before the two are merged, for the Shortlist card: `set` is the GHL tier an admin can change, `plan` the closer's. Absent for a portal-only player. Never in the player's own view. */
  levels?: PlayerLevels;
  /** The football intake field map (plan 0086), built on the server for the audience: three collections for staff, CV + highlights and Shortlist for the player. */
  intake?: IntakeCollection[];
  /** The player's own view only (issue #143): what the wizard's steps are worked out from. `payNowUrl` is the provider link the sender pasted on the newest payment link while it can be used; `linkState` is that link's state, null when no link was made yet. */
  /** Staff only: the newest registration's status and its latest payment link's state (null when none), for the player progress stepper. Null: no registration in the portal. */
  registration?: { status: RegistrationStatus; linkState: PaymentLinkState | null } | null;
  journey?: { onboarding: RegistrationStatus | null; receipt: boolean; video: VideoStatus | null; /** Issue #490: an older video is done (or the newest is new footage): the video step stays done. */ videoDoneBefore?: boolean; /** Issue #822: the player said they have too few clips. */ tooFewClips?: boolean; payNowUrl: string | null; linkState: PaymentLinkState | null;
    /** A new-flow registration at Proof uploaded or Funds received (plan 0108, review item 10): Steps 1 to 5's stored tasks. Absent or null: the old steps. */
    tasks?: PlayerTasksView | null };
};

/** The one thing asked of the player, in their own words (plan 0073): first match, payment owed, then what their CV needs from them (plan 0075; issue #654: a change the team asked for, answered in Messages), then a missing video (plan 0076), then a CV that is with the team. Never a link to a staff page. */
export function playerNextAction(state: { status: ApprovalStatus | null; payment: PaymentLabel; player: Pick<Player, "cvUrl" | "videoUrl">; cv?: Pick<PlayerCv, "status" | "revisionBy"> | null; videoStarted?: boolean }): NextAction {
  const { status, payment, player, cv, videoStarted = false } = state, toAssets = { label: "Open CV upload", href: "/player/home?step=cv" };
  if (status === "awaiting_payment" || payment === "Awaiting payment" || payment === "Deposit paid") return { kind: "payment", title: "Payment outstanding", description: "Contact the FUTXPERFORM team if you have questions." };
  if (cvMissing(cv, player)) return { kind: "assets", title: "Add your CV", description: "Fill in the FUTXPERFORM CV form.", action: toAssets };
  if (cv?.status === "ready_for_player") return { kind: "assets", title: "Review your CV", description: "Approve it, or ask for a change.", action: toAssets };
  if (cv?.status === "own_failed") return { kind: "assets", title: "Your CV needs a change", description: "The team left you a note. Fill in the FUTXPERFORM CV form.", action: toAssets };
  // Issue #654: a change the team asked for is the player's to answer in Messages; one the player asked for is the team's work (below, "with the team").
  if (cvAwaitsPlayer(cv?.status, cv?.revisionBy)) return { kind: "assets", title: "Reply to the team about your CV", description: "The team asked for a change to your CV. Reply in Messages.", action: { label: "Open Messages", href: PLAYER_TEAM_HREF } };
  // The portal cannot tell whether the form was sent, so this stays until an admin moves it on.
  if (cv?.status === "form_sent") return { kind: "assets", title: "Complete your CV form", description: "Fill in the CV form, if you have not sent it yet.", action: toAssets };
  // Plan 0076: a player who has sent footage is not asked again; plan 0091 moved the form to the Video Highlights tab. The video has no CV gate (decision 6), so this comes before "with the team", which says nothing is needed.
  if (!player.videoUrl && !videoStarted) return { kind: "assets", title: "Highlight video missing", description: "Send your footage in the Video highlights step.", action: { label: "Open Video highlights", href: "/player/home?step=video" } };
  if (cv && cv.status !== "approved") return { kind: "assets", title: "Your CV is with the team", description: "Nothing is needed from you right now." };
  return { kind: "none", title: "No pending action", description: "Nothing is needed from you right now." };
}

/**
 * The page's data as a player may see it (plan 0073), applied on the server because `PlayerDetail` is a client component and everything passed to it reaches the browser.
 * No partners, no raw Program Status (the Players list stays, for the badge), no level (an admin's is internal, issue #763), no pause reason, no registration ID, no guardian, and the staff name from the submitter's account name only, never an email.
 * Of the CV (plan 0075): status, source, the latest note and whether a PDF exists; for an own CV the player may delete, its file ID (issue #163). No CV review link, event actors or history.
 */
export function toPlayerView(source: { detail: PlayerDetail; activityInput: ActivityInput; staffName: string | null; videoStarted?: boolean }): PlayerDetail {
  const { detail, activityInput, staffName, videoStarted } = source, staff = staffName?.trim() ?? "";
  return {
    player: { ...detail.player, partners: [], programStatus: "", balance: undefined, level: undefined, levelFrom: undefined },
    submission: null,
    closer: staff && !staff.includes("@") ? { name: staff } : null,
    payment: detail.payment,
    pause: null,
    guardian: null,
    doneVideoUrl: detail.doneVideoUrl,
    cv: detail.cv && { status: detail.cv.status, source: detail.cv.source, note: detail.cv.note, hasFile: detail.cv.hasFile, ...(detail.cv.portalFlow ? { portalFlow: true } : {}), ...(detail.cv.pdfRef ? { pdfRef: detail.cv.pdfRef } : {}), ...(detail.cv.fileId ? { fileId: detail.cv.fileId } : {}), ...(detail.cv.revisionBy ? { revisionBy: detail.cv.revisionBy } : {}) },
    activity: activityFrom({ ...activityInput, changes: [], submissions: activityInput.submissions.map(row => ({ ...row, closerName: null })), decisions: activityInput.decisions.map(row => ({ ...row, actorName: null })), pauses: activityInput.pauses.map(row => ({ ...row, reason: "" })) }),
    nextAction: playerNextAction({ status: detail.submission?.status ?? null, payment: detail.payment?.label ?? "No payment record", player: detail.player, cv: detail.cv, videoStarted }),
  };
}
