import { searchText } from "./search-term";
import { guardianActorLabel, isGuardianRole } from "./portal-context";
import type { StatusTone } from "@fxp/design-system";
import { CV_STATUS_LABEL } from "./cv";
import { managerTitle } from "./manager-title";
import type { CvStatus } from "./cv";
import { REQUEST_STATUS_LABEL } from "./opportunities";
import { DECLINE_REASON_LABEL, isDeclineReason } from "./opportunity-decline";
import type { RequestStatus } from "./opportunities";
import { STAFF_MESSAGES_HREF, staffThreadHref } from "./messages";
import { automaticStageTitle, isStage, isStageCause, stageName } from "./player-stage";
import { preferredLabel } from "./player-windows";
import { CHECKIN_EVENT_TITLE } from "./checkins";
import { FROM_PARTNERS_HREF } from "./partner-opportunities";
import { currentLevel } from "./levels";
import { VIDEO_STATUS_LABEL } from "./video";
import { LAUNCH_MODE_LABELS, launchModeOf } from "./launch";
import type { VideoStatus } from "./video";

const GHL_STATUS_LABEL: Record<string, string> = { onboarding: "Onboarding", active: "Active", paused: "Paused", completed: "Completed" };

/**
 * Issue #275: one timestamped activity log per player, and the admin-only log of all players (`/activity`). Pure: the words, the types and the time format.
 * The rows come from `server/activity-log.ts`, which reads the portal's own event tables. Nothing here writes or reads anything.
 * Event text never carries a note, a message body, an email or a phone number: only what happened, so it shows nothing an admin cannot already see elsewhere.
 */

/** The filter types (issue #275). `status` covers registrations, decisions, pauses, stages and tasks; `account` covers logins, passwords and player record edits. */
export const ACTIVITY_TYPES = ["payment", "cv", "video", "opportunities", "status", "contact", "account"] as const;
export type ActivityType = typeof ACTIVITY_TYPES[number];
export const ACTIVITY_TYPE_LABEL: Record<ActivityType, string> = { payment: "Payment", cv: "CV", video: "Video", opportunities: "Opportunities", status: "Status", contact: "Contact", account: "Account" };
export const isActivityType = (value: unknown): value is ActivityType => typeof value === "string" && (ACTIVITY_TYPES as readonly string[]).includes(value);

/**
 * The type of a new-flow evidence event (`plan_events.kind`), first match in order. The same rules run in SQL (`planKindTypeSql`), so the `/activity` filter and
 * the page agree. A kind that matches nothing is `status`. New kinds land in a type by their words, with no change here.
 */
export const PLAN_KIND_RULES: readonly { type: ActivityType; words: readonly string[] }[] = [
  { type: "video", words: ["video", "clip", "capcut"] },
  { type: "cv", words: ["cv"] },
  { type: "opportunities", words: ["opportunit", "market", "club_"] },
  { type: "contact", words: ["whatsapp", "email", "mail", "letter", "welcome", "reminder", "contact", "message"] },
  { type: "account", words: ["login", "password", "account", "invite", "terms", "sign_in", "parent_"] },
  { type: "payment", words: ["payment", "paid", "pay_", "funds", "proof", "card", "invoice", "instalment", "installment", "split", "vat", "price", "package", "overdue", "offer", "fx", "bank", "receipt", "upgrade", "due", "billing"] },
];
export function planKindType(kind: string): ActivityType {
  const text = kind.toLowerCase();
  return PLAN_KIND_RULES.find(rule => rule.words.some(word => text.includes(word)))?.type ?? "status";
}
/** `planKindType` as an SQL CASE over `column` (the words are constants, never user input). */
export function planKindTypeSql(column: string): string {
  const like = (word: string) => `instr(lower(${column}), '${word.replaceAll("'", "''")}') > 0`;
  return `CASE ${PLAN_KIND_RULES.map(rule => `WHEN ${rule.words.map(like).join(" OR ")} THEN '${rule.type}'`).join(" ")} ELSE 'status' END`;
}

/** "Setup saved" from `setup_saved`. */
export const kindLabel = (kind: string) => { const text = kind.replaceAll("_", " ").trim(); return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Event"; };

/** One row as `server/activity-log.ts` reads it from any source. `detail` is the source's own JSON (kind-specific, never shown raw). */
export type ActivityRow = {
  id: string; at: string; source: ActivitySourceKey; kind: string; type: ActivityType;
  contactId: string | null; playerName: string | null; submissionId: string | null; refId: string | null;
  actorId: string | null; actorName: string | null; actorRole: string | null; detail: Record<string, unknown>;
};
/**
 * The sources (issue #275). A new source adds its own key here, a describer in `DESCRIBE` and a source in `server/activity-log.ts` (`ACTIVITY_SOURCES`); nothing else changes.
 * Messaging (#266: message, announcement), fixed prices (#257: price), privacy requests (#279: privacy) and player withdrawals (#163: withdrawal) came this way.
 */
export type ActivitySourceKey = "plan" | "cv" | "cv_upload" | "video" | "stage" | "opportunity" | "contact" | "submission" | "decision" | "link" | "pause" | "resume" | "edit"
  | "message" | "announcement" | "price" | "privacy" | "withdrawal" | "welcome_pack" | "checkin" | "partner_opportunity" | "ghl_sync" | "launch" | "ghl_status" | "decline";

/** One entry as the pages show it. `actor` is a name, "Player" or "System"; `href` the related page. */
export type LogEntry = { id: string; at: string; type: ActivityType; title: string; tone: StatusTone; actor: string; href?: string; contactId: string | null; playerName: string | null };

const enc = encodeURIComponent;
const playerHref = (row: ActivityRow) => (row.contactId ? `/players/${enc(row.contactId)}` : undefined);
const approvalHref = (row: ActivityRow) => (row.submissionId ? `/approvals/${enc(row.submissionId)}` : undefined);
const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

/** The words of a plan event (the new payment flow's evidence log). A few kinds read better with their detail; the rest are their kind in words. */
function planTitle(row: ActivityRow): [string, StatusTone] {
  const { kind, detail } = row;
  if (kind === "task_completed") return [`Task completed${text(detail.task) ? `: ${kindLabel(text(detail.task)).toLowerCase()}` : ""}`, "success"];
  if (kind === "market_added" || kind === "market_removed") return [`Market ${kind === "market_added" ? "added" : "removed"}${text(detail.country) ? `: ${text(detail.country)}` : ""}${text(detail.levelTier) ? `, ${currentLevel(text(detail.levelTier))}` : ""}`, "info"];
  // Issue #264: an overdue instalment locks the player's opportunity requests.
  if (kind === "opportunity_requests_locked") return ["Opportunity requests locked: instalment overdue", "warning"];
  // Issue #276: the onboard-by lock and its reminders.
  if (kind === "onboarding_lock_started") return ["Onboarding locked: onboard-by date passed", "warning"];
  if (kind === "onboarding_lock_lifted") return ["Onboarding lock lifted", "success"];
  if (kind === "onboard_reminder_sent") return ["Onboarding reminder sent", "neutral"];
  // Issue #270: staff invite or remove a parent (the address is never logged).
  if (kind === "parent_linked") return [detail.status === "active" ? "Parent linked" : "Parent invited", "info"];
  if (kind === "parent_unlinked") return ["Parent removed", "warning"];
  if (kind === "parent_flagged") return ["Parent not linked", "warning"];
  // Issue #297: the Shortlist: the player's settle date, an admin's payment check and the player's YouTube link.
  if (kind === "balance_settle_date_set") return [`Settle date set: ${text(detail.settleOn) || "not given"}`, "info"];
  if (kind === "shortlist_payment_checked") return ["Payment checked for the Shortlist", "success"];
  if (kind === "youtube_link_set") return ["YouTube link added", "info"];
  // Issue #141: an admin's Double Window dates, and the player's preferred next window.
  if (kind === "window_dates_set") return [`Window dates set: first window ends ${text(detail.firstWindowEndsOn) || "not set"}, program ends ${text(detail.programEndsOn) || "not set"}`, "info"];
  if (kind === "window_preferred") return [`Preferred next window: ${preferredLabel(text(detail.window))}`, "info"];
  // Issue #307: the Welcome Pack on the welcome emails.
  if (kind === "welcome_pack_missing") return ["Welcome Pack not attached", "warning"];
  if (kind === "welcome_pack_resent") return [`Welcome Pack resent to the ${detail.recipient === "parent" ? "parent" : "player"}`, "info"];
  if (kind === "vat_decided") return [`VAT decided: ${detail.decision === "vat" ? "VAT" : "no VAT"}`, "info"];
  if (/cleared/.test(kind)) return [kindLabel(kind), "success"];
  if (/fail|declin|refus|overdue|expired|reject/.test(kind)) return [kindLabel(kind), "danger"];
  if (/received|approved|accepted|verified|paid|completed|activated|cleared/.test(kind)) return [kindLabel(kind), "success"];
  return [kindLabel(kind), "neutral"];
}

/** The words, tone and related page of each source. */
const DESCRIBE: Record<ActivitySourceKey, (row: ActivityRow) => { title: string; tone: StatusTone; href?: string }> = {
  plan: row => { const [title, tone] = planTitle(row); return { title, tone, href: approvalHref(row) }; },
  cv: row => {
    const to = row.kind as CvStatus, label = CV_STATUS_LABEL[to] ?? kindLabel(row.kind);
    return { title: to === "own_check" ? "CV uploaded" : `CV moved to ${label}`, tone: to === "approved" ? "success" : to === "own_failed" ? "danger" : "info", href: row.contactId ? `/cv-review/${enc(row.contactId)}` : undefined };
  },
  cv_upload: row => ({ title: "CV uploaded to prefill the form", tone: "info", href: row.contactId ? `/cv-review/${enc(row.contactId)}` : undefined }),
  video: row => {
    const assigned = { assigned: "Video editor assigned", reassigned: "Video editor changed", capcut: "Video CapCut link added", deliverable: "Video deliverable updated", label_approved: "Video label suggestion approved", label_declined: "Video label suggestion declined" } as Record<string, string>;
    const label = VIDEO_STATUS_LABEL[row.kind as VideoStatus];
    const title = assigned[row.kind] ?? (row.kind === "uploaded" ? "Highlight footage sent" : `Video moved to ${label ?? kindLabel(row.kind)}`);
    return { title: row.kind.startsWith("label_") && text(row.detail.label) ? `${title}: ${text(row.detail.label)}` : title, tone: row.kind === "done" || row.kind === "label_approved" ? "success" : row.kind === "files_missing" ? "warning" : "info", href: "/video" };
  },
  // Issue #273: an automatic change says so, with the event that caused it (the actor is "System").
  stage: row => {
    const stage = Number(row.detail.stage), cause = row.detail.cause;
    const title = isStage(stage) && isStageCause(cause) ? automaticStageTitle(stage, cause) : `Stage set: ${isStage(stage) ? stageName(stage) : "unknown"}`;
    return { title, tone: "info", href: playerHref(row) };
  },
  opportunity: row => {
    const what = [text(row.detail.position), text(row.detail.country)].filter(Boolean).join(", ");
    const title = row.kind === "requested" ? `Opportunity requested${what ? ` (${what})` : ""}` : `Opportunity request: ${REQUEST_STATUS_LABEL[row.kind as RequestStatus] ?? kindLabel(row.kind)}${what ? ` (${what})` : ""}`;
    return { title, tone: row.kind === "sent_to_club" ? "success" : row.kind === "not_a_fit" ? "warning" : "info", href: playerHref(row) };
  },
  // A staff note's text stays on its own page: the log says only that one was added.
  contact: row => ({ title: row.kind === "whatsapp_tap" ? `WhatsApp opened to the ${row.detail.target === "support" ? "support team" : "closer"}` : "Staff note added", tone: "neutral", href: approvalHref(row) }),
  submission: row => ({ title: row.detail.resubmitted ? "Corrected registration resubmitted" : "Registration submitted", tone: "info", href: approvalHref(row) }),
  decision: row => {
    const words = { approved: ["Registration approved", "success"], changes_requested: ["Changes requested", "warning"], rejected: ["Registration rejected", "danger"] } as Record<string, [string, StatusTone]>;
    const [title, tone] = words[row.kind] ?? [kindLabel(row.kind), "neutral"];
    return { title, tone, href: approvalHref(row) };
  },
  link: row => ({ title: "Payment link sent", tone: "info", href: approvalHref(row) }),
  // The pause reason is a staff note: it stays on the player page.
  pause: row => ({ title: "Paused", tone: "warning", href: playerHref(row) }),
  resume: row => ({ title: "Unpaused", tone: "success", href: playerHref(row) }),
  edit: row => {
    if (row.kind === "player.manager_set") return { title: managerTitle(row.detail.to ? String(row.detail.toName ?? "") || "another account" : null), tone: "info", href: playerHref(row) };
    const fields = Array.isArray(row.detail.fields) ? row.detail.fields.map(String) : [];
    return { title: row.kind === "player.synced" ? "Synced with GHL" : `Edited player details${fields.length ? `: ${fields.join(", ")}` : ""}`, tone: row.kind === "player.synced" ? "neutral" : "info", href: playerHref(row) };
  },
  // A message's or an announcement's text stays in Messages: the log says only that one was sent.
  message: row => ({ title: row.kind === "player" ? "Message sent by the player" : "Message sent by staff", tone: "neutral", href: row.refId ? staffThreadHref(row.refId) : STAFF_MESSAGES_HREF }),
  announcement: row => {
    const count = Number(row.detail.recipients), who = { live: "live players", window: "a window's players", stage: "players at one stage" }[row.kind] ?? "players";
    return { title: `Announcement posted to ${who}${Number.isFinite(count) ? ` (${count})` : ""}`, tone: "info", href: STAFF_MESSAGES_HREF };
  },
  price: row => {
    const currency = text(row.detail.currency), program = text(row.detail.program);
    const title = row.kind === "mode" ? `${currency} prices switched to ${row.detail.to === "fixed" ? "fixed" : "live rate"}` : `Fixed ${currency} price set${program ? `: ${program}` : ""}`;
    return { title, tone: "info", href: "/price-book" };
  },
  // Issue #307: an admin uploaded a Welcome Pack version.
  welcome_pack: row => ({ title: `Welcome Pack v${text(row.detail.label) || "?"} uploaded`, tone: "info", href: "/settings" }),
  privacy: row => (row.kind === "anonymised" ? { title: "Personal data anonymised", tone: "warning", href: "/privacy-requests" } : { title: "Data deletion requested", tone: "warning", href: "/privacy-requests" }),
  // Issue #265: a check-in step. The answers stay on the player page's Check-ins card.
  checkin: row => {
    const tone: StatusTone = row.kind === "answered" ? "success" : row.kind === "missed" || row.kind === "final_notice_sent" ? "danger" : row.kind === "reminded" || row.kind === "completed" ? "warning" : "info";
    const late = row.kind === "answered" && row.detail.late === true ? " (late)" : "";
    const dates = row.kind === "hold_added" && text(row.detail.startsOn) ? `: ${text(row.detail.startsOn)} to ${text(row.detail.endsOn)}` : "";
    return { title: `${CHECKIN_EVENT_TITLE[row.kind] ?? `Check-in: ${kindLabel(row.kind).toLowerCase()}`}${late}${dates}`, tone, href: playerHref(row) };
  },
  // Issue #268: a partner's opportunity submission and its Publish or Decline (the decline reason stays on the Opportunities log).
  partner_opportunity: row => {
    const what = [text(row.detail.partner), text(row.detail.country)].filter(Boolean).join(", "), suffix = what ? ` (${what})` : "";
    if (row.kind === "published") return { title: `Partner opportunity published${suffix}`, tone: "success", href: FROM_PARTNERS_HREF };
    if (row.kind === "declined") return { title: `Partner opportunity declined${suffix}`, tone: "warning", href: FROM_PARTNERS_HREF };
    return { title: `Opportunity sent by a partner${suffix}`, tone: "info", href: FROM_PARTNERS_HREF };
  },
  // Issue #593 (spec 7.2): a player's decline of a matched opportunity (Tell us why or Decline anyway) and the team's decision on a reason. The note stays on the player's page.
  decline: row => {
    const what = text(row.detail.shown), suffix = what ? ` (${what})` : "", reason = text(row.detail.reason);
    const words: Record<string, [string, StatusTone]> = {
      tell_us_why: [`Declined a matched opportunity and told us why${isDeclineReason(reason) ? `: ${DECLINE_REASON_LABEL[reason].toLowerCase()}` : ""}${suffix}`, "warning"],
      decline_anyway: [`Declined a matched opportunity anyway: guarantee ended${suffix}`, "danger"],
      reason_accepted: [`Decline reason accepted: guarantee unchanged${suffix}`, "success"],
      guarantee_ended: [`Decline reviewed: guarantee ended${suffix}`, "danger"],
    };
    const [title, tone] = words[row.kind] ?? [kindLabel(row.kind), "neutral"];
    return { title, tone, href: playerHref(row) };
  },
  // Issue #329: the GHL sync switch on staging, with the time it turns off (an expiry has no actor: System).
  ghl_sync: row => {
    const until = activityTime(text(row.detail.until));
    if (row.kind === "ghl_sync.on") return { title: `GHL sync on staging turned on${until ? ` until ${until}` : ""}`, tone: "warning", href: "/settings" };
    if (row.kind === "ghl_sync.expired") return { title: "GHL sync on staging turned off: 60 minutes passed", tone: "neutral", href: "/settings" };
    return { title: "GHL sync on staging turned off", tone: "neutral", href: "/settings" };
  },
  // Issue #478: /launch, the player's account activation (the attempt number only, never a code) and the admin switch.
  launch: row => {
    const attempt = Number(row.detail.attempt), tries = Number.isFinite(attempt) && attempt > 0 ? ` (try ${attempt} of 5)` : "";
    const words: Record<string, [string, StatusTone]> = {
      launch_code_sent: ["Activation code sent", "info"], launch_code_failed: [`Wrong activation code${tries}`, "warning"], launch_code_locked: [`Activation code locked${tries}`, "danger"],
      launch_completed: ["Account activated at /launch", "success"], "launch.on": ["Activation page /launch opened", "warning"], "launch.off": ["Activation page /launch closed", "neutral"],
      "launch.pilot_on": ["Ticked for the activation pilot", "info"], "launch.pilot_off": ["Unticked from the activation pilot", "neutral"],
    };
    // Issue #503: the launch mode, from and to (Off / Pilot / Everyone).
    if (row.kind === "launch.mode") {
      const from = LAUNCH_MODE_LABELS[launchModeOf(row.detail.from)], to = LAUNCH_MODE_LABELS[launchModeOf(row.detail.to)];
      return { title: `Activation mode changed from ${from} to ${to}`, tone: to === "Off" ? "neutral" : "warning", href: "/players/import" };
    }
    const [title, tone] = words[row.kind] ?? [kindLabel(row.kind), "neutral"];
    return { title, tone, href: row.kind.startsWith("launch.") && !row.kind.startsWith("launch.pilot_") ? "/players/import" : playerHref(row) };
  },
  // Issue #163: the player deleted their uploaded CV or withdrew their highlight submission (its upload and status events are deleted with it).
  // Issue #502: a membership status the contact sync copied from GHL (`player_status_events`, no actor).
  ghl_status: row => {
    const label = (status: unknown) => GHL_STATUS_LABEL[String(status)] ?? kindLabel(String(status ?? ""));
    return { title: `Status changed in GHL: ${label(row.detail.from)} → ${label(row.kind)}`, tone: row.kind === "paused" ? "warning" : row.kind === "active" ? "success" : "info", href: playerHref(row) };
  },
  withdrawal: row => (row.kind === "cv" ? { title: "Uploaded CV deleted by the player", tone: "warning", href: playerHref(row) } : { title: "Highlight submission withdrawn by the player", tone: "warning", href: playerHref(row) }),
};

/**
 * Who did it: the account's name (its email when it has none), "Player" for a player account, "<Parent Name> (Guardian)" for a guardian acting for their child (issue #605),
 * "Partner" for a partner account (issue #268), "System" for no actor or an unknown one.
 */
export function actorLabel(row: Pick<ActivityRow, "actorId" | "actorName" | "actorRole">): string {
  if (isGuardianRole(row.actorRole)) return guardianActorLabel(row.actorName);
  if (row.actorRole === "player") return "Player";
  if (row.actorRole === "partner") return "Partner";
  if (!row.actorId) return "System";
  return row.actorName?.trim() || "System";
}

export function describeRow(row: ActivityRow): LogEntry {
  const { title, tone, href } = DESCRIBE[row.source](row);
  return { id: row.id, at: row.at, type: row.type, title, tone, actor: actorLabel(row), ...(href ? { href } : {}), contactId: row.contactId, playerName: row.playerName };
}

/** One page of `/activity`; an actor filter choice. */
export type ActivityPage = { entries: LogEntry[]; total: number; page: number; pages: number; size: number };
export type ActorOption = { value: string; label: string };

/** "26/11/2026 14:05" in the business time zone (issue #275: DD/MM/YYYY HH:mm). An unreadable moment is "". */
export function activityTime(iso: string, zone = "Asia/Manila"): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(time)).map(part => [part.type, part.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** Newest first; the same moment falls back to the ID, so the order never changes between reads. */
export const byNewest = <T extends { at: string; id: string }>(a: T, b: T) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id);

/** The `/activity` filters, read from the URL or the API's query string. Unknown values are dropped; the page is at least 1 and the size one of `PAGE_SIZES`. */
export const PAGE_SIZES = [25, 50, 100] as const;
export type ActivityFilters = { type?: ActivityType; contactId?: string; q?: string; actor?: string; from?: string; to?: string; page: number; size: number };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function readFilters(params: URLSearchParams): ActivityFilters {
  const value = (key: string) => params.get(key)?.trim() || undefined;
  const type = value("type"), size = Number(value("size")), page = Math.floor(Number(value("page")));
  const contactId = value("player"), actor = value("actor"), from = value("from"), to = value("to"), q = searchText(params.get("q")) || undefined;
  return {
    ...(isActivityType(type) ? { type } : {}),
    ...(contactId && /^[A-Za-z0-9_-]{1,120}$/.test(contactId) ? { contactId } : {}),
    ...(q ? { q } : {}),
    ...(actor && /^[A-Za-z0-9_-]{1,64}$/.test(actor) ? { actor } : {}),
    ...(from && DAY.test(from) ? { from } : {}),
    ...(to && DAY.test(to) ? { to } : {}),
    page: Number.isFinite(page) && page > 0 ? page : 1,
    size: (PAGE_SIZES as readonly number[]).includes(size) ? size : PAGE_SIZES[0],
  };
}
/** The filters back as a query string (the page's URL and the API call). Page 1 and the default size are left out. */
export function filterQuery(filters: Partial<ActivityFilters>): string {
  const params = new URLSearchParams();
  if (filters.type) params.set("type", filters.type);
  if (filters.contactId) params.set("player", filters.contactId);
  if (filters.q) params.set("q", filters.q);
  if (filters.actor) params.set("actor", filters.actor);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.page && filters.page > 1) params.set("page", String(filters.page));
  if (filters.size && filters.size !== PAGE_SIZES[0]) params.set("size", String(filters.size));
  const query = params.toString();
  return query ? `?${query}` : "";
}
