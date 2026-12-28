import type { Tone } from "@fxp/design-system";
import { can } from "@/lib/permissions";
import { editorLanding } from "@/lib/nav";
import type { Action, PermissionUser } from "@/lib/permissions";
import { zonedInstant } from "@/lib/letter-fields";
import { requestAdminHref } from "@/lib/opportunities";
import { waitingLate } from "@/lib/opportunity-request-queue";
import { FROM_PARTNERS_HREF } from "@/lib/partner-opportunities";
import { addDays, countryName, todayIn } from "@/lib/payment-plan";
import { STAGES } from "@/lib/player-stage";
import { ADMIN_FLAGS_HREF } from "@/lib/admin-flags";
import { openAdminFlags } from "./admin-flags";
import { listCheckins } from "./checkins";
import { footageOpenSql, notHeldSql, videoOpenSql } from "./held-players";
import { cvVersionSql } from "./cv";
import { staffUnread } from "./messages";
import { noticeAllowedSql } from "./opportunity-work";
import { listRegistrations } from "./onboarding-registrations";
import { nameOf } from "./payment-flow";
import { TASK_KIND_LABEL, openTaskCount } from "./payment-tasks";
import { canWithSettings } from "./permissions";
import { isSeeded, playerCounts } from "./players-store";

/**
 * Issue #381: the staff Dashboard (`/`) as one typed summary. The page reads only this module.
 *
 * - Gating is decided here, on the server, with `can()` (and `canWithSettings` for `funds.review`). A hidden section or figure runs no query.
 * - Each card is one statement (its allowed figures as scalar subqueries), and the cards run in parallel, so the number of D1 calls is fixed whatever the number of players.
 * - Each section fails on its own: a failed read makes only that section `unavailable` (never a 0) and logs `dashboard_<section>_failed` with no personal data.
 * - Figures with no reliable source stay "coming soon" and are named in `comingSoon` (see the pull request for the reasons).
 * - Issue #390: staff without `funds.review` get the Payment tasks card as `locked`, a state that carries no data: no payment-task or due-date query runs for them.
 */

export type Section<T> = { state: "data"; data: T } | { state: "hidden" } | { state: "unavailable" } | { state: "coming_soon" };
/** Issue #390: a card the viewer may know exists but not read. It carries no data, so no figure can reach the page. */
export type Locked = { state: "locked" };
export type DashboardViewer = PermissionUser & { id: string; status: string };

/** One count on a card. `href` is the list it counts (null: no list page); `linkLabel` is the link's accessible name, such as "3 CVs to review". */
export type Figure = { key: string; label: string; value: number; tone: Tone; href: string | null; linkLabel: string };
export type CardData = { total: number; href: string | null; caption?: string; /** A second, quieter line under the caption, such as "2 unread for over 2 days". */ note?: string; figures: Figure[] };
export type PlayersData = { total: number; active: number; paused: number; completed: number; onboarding: number };
export type PathwayData = { bars: { stage: number; label: string; value: number; href: string | null }[]; comingSoon: string[] };
export type ActivityMetric = { key: string; label: string; /** What the count counts, for the link's name ("4 player requests in the last 30 days"). */ noun: string; current: number; previous: number; change: { value: string; direction: "up" | "down" | "neutral" }; href: string };
export type ActivityData = { range: string; from: string; to: string; metrics: ActivityMetric[] };
export type AttentionKind = "payment_task" | "approval" | "card_request" | "due_date" | "deletion" | "checkin" | "flag" | "opportunity_request";
export type AttentionRow = { id: string; kind: AttentionKind; item: string; type: string; status: { label: string; tone: Tone }; overdue: boolean; since: string; href: string; action: string };
export type AttentionData = { rows: AttentionRow[]; viewAll: string | null; failedSources: string[] };

export type DashboardSummary = {
  paymentTasks: Section<number> | Locked;
  players: Section<PlayersData>;
  assets: Section<CardData>;
  requests: Section<CardData>;
  partners: Section<CardData>;
  messages: Section<CardData>;
  opportunities: Section<CardData>;
  pathway: Section<PathwayData>;
  activity: Section<ActivityData>;
  attention: Section<AttentionData>;
};
export type SectionKey = keyof DashboardSummary;

export type DashboardDeps = { database: D1Database; zone?: string; now?: () => number };

const HIDDEN = { state: "hidden" } as const;
const UNAVAILABLE = { state: "unavailable" } as const;
const LOCKED: Locked = { state: "locked" };
const DAY_MS = 86_400_000;
export const ATTENTION_LIMIT = 10;
/** A deletion request open this long is overdue (the privacy deadline is shown first). */
export const DELETION_OVERDUE_DAYS = 7;

/** A structured failure line: the event name only, never a person, an id or the error text (it can hold row values). */
const logFailure = (section: string) => console.error(JSON.stringify({ event: `dashboard_${section}_failed` }));

/** Runs one section's reads; a throw (or a null from a helper that swallowed its own error) makes only this section unavailable. */
async function guard<T>(section: string, read: () => Promise<T | null>): Promise<Section<T>> {
  try {
    const data = await read();
    if (data === null) { logFailure(section); return UNAVAILABLE; }
    return { state: "data", data };
  } catch { logFailure(section); return UNAVAILABLE; }
}

/* ---------- Figures ---------- */

type FigureDef = { key: string; label: string; noun: string; one: string; tone: Tone; action: Action; also?: Action; sql: string; href: string | null };
const figure = (def: FigureDef, value: number): Figure => ({ key: def.key, label: def.label, value, tone: def.tone, href: def.href, linkLabel: `${value} ${value === 1 ? def.one : def.noun}` });

/** The figures this viewer may see, in one statement: each allowed figure is a scalar subquery named by its key. Null when none is allowed (the card is hidden). */
async function readFigures(database: D1Database, viewer: DashboardViewer, defs: readonly FigureDef[], binds: readonly unknown[] = []): Promise<Figure[] | null> {
  const allowed = defs.filter(def => can(viewer, def.action) && (!def.also || can(viewer, def.also)));
  if (!allowed.length) return null;
  // `?1` is the only parameter a figure uses; it is bound only when an allowed figure reads it (D1 refuses an unused binding).
  const statement = database.prepare(`SELECT ${allowed.map(def => `(${def.sql}) AS ${def.key}`).join(", ")}`);
  const row = await (allowed.some(def => def.sql.includes("?1")) ? statement.bind(...binds) : statement).first<Record<string, number>>();
  if (!row) throw new Error("no row");
  return allowed.map(def => {
    const value = row[def.key];
    if (typeof value !== "number") throw new Error("not a count");
    return figure(def, value);
  });
}

const sum = (figures: readonly Figure[]) => figures.reduce((total, item) => total + item.value, 0);
/** Issue #390: a stat card's caption from its figures, such as "2 in review · 1 closed". A figure the viewer may not see is left out. */
const captionOf = (figures: readonly Figure[], words: Record<string, string>) => figures.filter(item => item.key in words).map(item => `${item.value} ${words[item.key]}`).join(" · ");
const NONE_WAITING = "None waiting";

/* Assets: the review queues, as the boards show them: no CV of a held player, no footage before the funds are confirmed (issue #819). */
const VIDEO_EDIT_STATUSES = "('ready_for_editing','editing','revision')";
const ASSET_FIGURES: readonly FigureDef[] = [
  { key: "cvs", label: "CVs", noun: "CVs to review", one: "CV to review", tone: "green", action: "cv.review", href: "/cv-review",
    sql: `SELECT COUNT(*) FROM player_cvs WHERE player_cvs.status IN ('own_check','for_review','revision_requested') AND ${notHeldSql("player_cvs.contact_id")}` },
  { key: "videos", label: "Videos", noun: "videos to review", one: "video to review", tone: "amber", action: "videos.manage", href: "/video",
    sql: `SELECT COUNT(*) FROM player_videos v WHERE v.status IN ('admin_review','final_review') AND ${videoOpenSql("v")}` },
  { key: "editing", label: "Editing queue", noun: "highlights in my editing queue", one: "highlight in my editing queue", tone: "blue", action: "videos.edit", href: "/video/editing",
    sql: `SELECT COUNT(*) FROM player_videos v WHERE v.assigned_editor_id = ?1 AND v.status IN ${VIDEO_EDIT_STATUSES} AND ${videoOpenSql("v")}` },
  { key: "broken", label: "Broken videos", noun: "broken videos", one: "broken video", tone: "red", action: "videos.manage", href: "/video",
    sql: `SELECT COUNT(*) FROM player_videos v WHERE v.status = 'files_missing' AND ${videoOpenSql("v")}` },
  { key: "clips", label: "Extra clips", noun: "extra clips to review", one: "extra clip to review", tone: "gray", action: "players.market", href: null,
    sql: `SELECT COUNT(*) FROM player_extra_clips x WHERE x.status = 'pending_review' AND ${footageOpenSql("x.contact_id")}` },
];

const REQUEST_FIGURES: readonly FigureDef[] = [
  { key: "fresh", label: "New", noun: "new requests", one: "new request", tone: "red", action: "opportunities.manage", href: "/opportunities?tab=requests&stage=requested",
    sql: "SELECT COUNT(*) FROM opportunity_requests WHERE status = 'requested'" },
  { key: "sent", label: "Awaiting club", noun: "requests sent to a club with no reply yet", one: "request sent to a club with no reply yet", tone: "amber", action: "opportunities.manage", href: "/opportunities?tab=requests&stage=sent_to_club",
    sql: "SELECT COUNT(*) FROM opportunity_requests q WHERE q.status = 'sent_to_club' AND NOT EXISTS (SELECT 1 FROM opportunity_responses r WHERE r.request_id = q.id)" },
  { key: "answer", label: "Awaiting player", noun: "requests waiting for the player's answer", one: "request waiting for the player's answer", tone: "blue", action: "opportunities.manage", href: "/opportunities?tab=requests&stage=club_responded",
    sql: "SELECT COUNT(*) FROM opportunity_responses r JOIN opportunity_requests q ON q.id = r.request_id WHERE r.answer IS NULL AND r.closed_at IS NULL AND r.deadline_at > ?1 AND q.status = 'sent_to_club'" },
];

const PARTNER_FIGURES: readonly FigureDef[] = [
  { key: "active", label: "Active partners", noun: "active partners", one: "active partner", tone: "green", action: "partners.manage", href: "/partners",
    sql: "SELECT COUNT(*) FROM partners WHERE archived_at IS NULL" },
  { key: "assigned", label: "Assigned players", noun: "players assigned to an active partner", one: "player assigned to an active partner", tone: "blue", action: "partners.manage", href: "/partners",
    sql: "SELECT COUNT(DISTINCT pp.contact_id) FROM player_partners pp JOIN partners p ON p.id = pp.partner_id WHERE p.archived_at IS NULL" },
  { key: "submitted", label: "Opportunities to decide", noun: "partner opportunities waiting for a decision", one: "partner opportunity waiting for a decision", tone: "amber", action: "partners.manage", also: "opportunities.manage", href: FROM_PARTNERS_HREF,
    sql: "SELECT COUNT(*) FROM partner_opportunities WHERE status = 'submitted'" },
  // A CV is sent when the partner can open it: an assigned player whose approved CV has a confirmed contact-free copy at the approved version (cv-redact.ts).
  { key: "cvs", label: "CVs sent", noun: "CVs sent to partners", one: "CV sent to partners", tone: "green", action: "partners.manage", href: "/partners",
    sql: `SELECT COUNT(DISTINCT pp.contact_id) FROM player_partners pp JOIN partners p ON p.id = pp.partner_id JOIN player_cvs c ON c.contact_id = pp.contact_id AND c.status = 'approved'
      JOIN cv_partner_copies k ON k.contact_id = c.contact_id AND k.version = ${cvVersionSql("c.contact_id")} WHERE p.archived_at IS NULL` },
  // Opened: the partner downloaded the CV at least once (`partner.cv_opened`, partner-portal.ts, metadata `{"ref":...}`).
  { key: "opened", label: "CVs opened", noun: "CVs opened by partners", one: "CV opened by partners", tone: "blue", action: "partners.manage", href: "/partners",
    sql: `SELECT COUNT(DISTINCT pp.contact_id) FROM player_partners pp JOIN partners p ON p.id = pp.partner_id
      WHERE p.archived_at IS NULL AND EXISTS (SELECT 1 FROM audit_events a WHERE a.action = 'partner.cv_opened' AND a.metadata_json = json_object('ref', pp.ref))` },
];

const OPPORTUNITY_FIGURES: readonly FigureDef[] = [
  { key: "open", label: "Posted", noun: "open opportunities", one: "open opportunity", tone: "green", action: "opportunities.manage", href: "/opportunities",
    sql: "SELECT COUNT(*) FROM opportunities WHERE status = 'open' AND archived_at IS NULL" },
  { key: "review", label: "In review", noun: "partner opportunities in review", one: "partner opportunity in review", tone: "amber", action: "opportunities.manage", href: FROM_PARTNERS_HREF,
    sql: "SELECT COUNT(*) FROM partner_opportunities WHERE status = 'submitted'" },
  { key: "closed", label: "Closed", noun: "closed opportunities", one: "closed opportunity", tone: "gray", action: "opportunities.manage", href: "/opportunities",
    sql: "SELECT COUNT(*) FROM opportunities WHERE status = 'closed' AND archived_at IS NULL" },
];

async function assets(database: D1Database, viewer: DashboardViewer): Promise<Section<CardData>> {
  if (!ASSET_FIGURES.some(def => can(viewer, def.action))) return HIDDEN;
  return guard("assets", async () => {
    const figures = (await readFigures(database, viewer, ASSET_FIGURES, [viewer.id]))!, total = sum(figures);
    const href = figures.find(item => item.href)?.href ?? null;
    // Issue #390: the total is labelled "For review" (the breakdown card's label), zero included.
    return { total, href, caption: "For review", figures };
  });
}

async function requests(database: D1Database, viewer: DashboardViewer, nowMs: number): Promise<Section<CardData>> {
  if (!can(viewer, "opportunities.manage")) return HIDDEN;
  return guard("requests", async () => {
    const figures = (await readFigures(database, viewer, REQUEST_FIGURES, [new Date(nowMs).toISOString()]))!, total = sum(figures);
    return { total, href: "/opportunities?tab=requests", caption: total ? "Open" : NONE_WAITING, figures };
  });
}

async function partners(database: D1Database, viewer: DashboardViewer): Promise<Section<CardData>> {
  if (!can(viewer, "partners.manage")) return HIDDEN;
  return guard("partners", async () => {
    const figures = (await readFigures(database, viewer, PARTNER_FIGURES))!, rest = figures.slice(1);
    const count = (key: string) => rest.find(item => item.key === key)?.value ?? 0, cvs = count("cvs");
    // Issue #390: "X assigned · Y to decide" (the second part only for someone who may decide partner opportunities), then "Z CVs sent to partners · W opened".
    return { total: figures[0].value, href: "/partners", caption: captionOf(rest, { assigned: "assigned", submitted: "to decide" }),
      note: `${cvs} ${cvs === 1 ? "CV" : "CVs"} sent to partners · ${count("opened")} opened`, figures: rest };
  });
}

/** Players are told "We reply within 2 business days" (components/messages.tsx); an unread thread older than this needs a reply now. */
const REPLY_DAYS = 2;

async function messages(database: D1Database, viewer: DashboardViewer, nowMs: number): Promise<Section<CardData>> {
  const inbox = can(viewer, "messages.inbox"), bell = can(viewer, "notifications.view");
  if (!inbox && !bell) return HIDDEN;
  return guard("messages", async () => {
    const overdueBefore = new Date(nowMs - REPLY_DAYS * DAY_MS).toISOString();
    const [threads, overdue, mine] = await Promise.all([
      inbox ? staffUnread(database) : null,
      inbox ? database.prepare("SELECT COUNT(*) AS n FROM message_threads WHERE last_player_message_at IS NOT NULL AND last_player_message_at > COALESCE(staff_read_at, '') AND last_player_message_at < ?")
        .bind(overdueBefore).first<{ n: number }>().then(row => row?.n ?? 0) : null,
      bell ? database.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND read_at IS NULL AND ${noticeAllowedSql("account_id")}`).bind(viewer.id).first<{ n: number }>().then(row => row?.n ?? 0) : null,
    ]);
    const figures: Figure[] = [];
    if (threads !== null) figures.push({ key: "unread", label: "Unread threads", value: threads, tone: "amber", href: "/messages", linkLabel: `${threads} unread message ${threads === 1 ? "thread" : "threads"}` });
    if (mine !== null) figures.push({ key: "notifications", label: "My unread notifications", value: mine, tone: "blue", href: "/notifications", linkLabel: `${mine} unread ${mine === 1 ? "notification" : "notifications"}` });
    const total = sum(figures);
    // Issue #390: "X unread". There is no total thread count (no new data), so the reference's "Y threads" is a follow-up.
    return { total, href: figures[0].href, caption: `${total} unread`, note: overdue === null ? undefined : `${overdue} unread for over ${REPLY_DAYS} days`, figures };
  });
}

async function opportunities(database: D1Database, viewer: DashboardViewer): Promise<Section<CardData>> {
  if (!can(viewer, "opportunities.manage")) return HIDDEN;
  return guard("opportunities", async () => {
    const figures = (await readFigures(database, viewer, OPPORTUNITY_FIGURES))!, rest = figures.slice(1);
    return { total: figures[0].value, href: "/opportunities", caption: captionOf(rest, { review: "in review", closed: "closed" }), figures: rest };
  });
}

/* ---------- Players and payment tasks (live before #381, moved here unchanged) ---------- */

async function players(database: D1Database, viewer: DashboardViewer): Promise<Section<PlayersData>> {
  if (!can(viewer, "players.list")) return HIDDEN;
  return guard("player_counts", async () => {
    const counts = await playerCounts(database);
    // After the seed, Onboarding also counts the saved registrations not approved yet, as the Players Onboarding tab lists them. A failed lookup leaves the players' count.
    let onboarding = counts.onboarding;
    if (await isSeeded(database).catch(() => false)) {
      onboarding += await listRegistrations(database, { offset: 0, limit: 0 }).then(result => result.total).catch(() => { logFailure("registration_count"); return 0; });
    }
    return { active: counts.active, paused: counts.paused, completed: counts.completed, onboarding, total: counts.active + counts.paused + counts.completed + onboarding };
  });
}

/* ---------- Player Pathway ---------- */

/** Issue #390: the Dashboard's short stage names. Dashboard labels only: `STAGES` (Home, the timeline, the player record) keeps its own names. */
export const PATHWAY_LABELS: Record<number, string> = { 1: "Profile live", 2: "Presented", 3: "In talks", 4: "Offer", 5: "Signed" };

async function pathway(database: D1Database, viewer: DashboardViewer): Promise<Section<PathwayData>> {
  if (!can(viewer, "players.stage")) return HIDDEN;
  return guard("pathway", async () => {
    const { results } = await database.prepare("SELECT stage, COUNT(*) AS n FROM player_stages WHERE stage BETWEEN 2 AND 5 GROUP BY stage").all<{ stage: number; n: number }>();
    const href = can(viewer, "players.list") ? "/players" : null;
    return {
      bars: STAGES.filter(item => item.stage >= 2).map(item => ({ stage: item.stage, label: PATHWAY_LABELS[item.stage], value: results.find(row => row.stage === item.stage)?.n ?? 0, href })),
      comingSoon: [PATHWAY_LABELS[STAGES[0].stage]],
    };
  });
}

/* ---------- Activity ---------- */

/** The business day `day` starts at this UTC moment. A day with no midnight (a DST gap) falls back to UTC midnight. */
function dayStartIso(day: string, zone: string): string {
  const found = zonedInstant(day, "00:00", zone);
  return new Date(found.ok ? found.ms : Date.parse(`${day}T00:00:00Z`)).toISOString();
}

/**
 * The two 30-day windows in the business time zone, both ends included as days: the current one is today and the 29 days before it (day 0 to day 29), the previous one is
 * day 30 to day 59. `edges` are UTC moments: current = [currentStart, end), previous = [previousStart, currentStart).
 */
export function activityWindows(zone: string, nowMs: number) {
  const today = todayIn(zone, nowMs), from = addDays(today, -29), previousFrom = addDays(today, -59);
  return { from, to: today, previousFrom, previousTo: addDays(today, -30),
    edges: { previousStart: dayStartIso(previousFrom, zone), currentStart: dayStartIso(from, zone), end: dayStartIso(addDays(today, 1), zone) } };
}

/** The change against the previous window. A previous count of 0 (or no change) is neutral: never Infinity or NaN. */
export function changeOf(current: number, previous: number): ActivityMetric["change"] {
  if (current === previous) return { value: "No change", direction: "neutral" };
  if (previous === 0) return { value: "None before", direction: "neutral" };
  return { value: `${Math.round(Math.abs(current - previous) / previous * 100)}%`, direction: current > previous ? "up" : "down" };
}

type ActivityDef = { key: string; label: string; noun: string; action: Action; table: string; column: string; href: (window: { from: string; to: string }) => string };
const ACTIVITY: readonly ActivityDef[] = [
  { key: "posted", label: "Opportunities", noun: "opportunities posted", action: "opportunities.manage", table: "opportunities", column: "created_at", href: () => "/opportunities" },
  { key: "requests", label: "Requests", noun: "player requests", action: "activity.view", table: "opportunity_requests", column: "created_at", href: w => `/activity?type=opportunities&from=${w.from}&to=${w.to}` },
  { key: "stages", label: "Stage changes", noun: "stage changes", action: "activity.view", table: "player_stage_history", column: "set_at", href: w => `/activity?type=status&from=${w.from}&to=${w.to}` },
];

async function activity(database: D1Database, viewer: DashboardViewer, zone: string, nowMs: number): Promise<Section<ActivityData>> {
  const allowed = ACTIVITY.filter(def => can(viewer, def.action));
  if (!allowed.length) return HIDDEN;
  return guard("activity", async () => {
    const window = activityWindows(zone, nowMs);
    const columns = allowed.flatMap(def => [
      `(SELECT COUNT(*) FROM ${def.table} WHERE ${def.column} >= ?2 AND ${def.column} < ?3) AS ${def.key}_now`,
      `(SELECT COUNT(*) FROM ${def.table} WHERE ${def.column} >= ?1 AND ${def.column} < ?2) AS ${def.key}_before`,
    ]);
    const row = await database.prepare(`SELECT ${columns.join(", ")}`).bind(window.edges.previousStart, window.edges.currentStart, window.edges.end).first<Record<string, number>>();
    if (!row) return null;
    return {
      range: "Last 30 days", from: window.from, to: window.to,
      metrics: allowed.map(def => {
        const current = row[`${def.key}_now`], previous = row[`${def.key}_before`];
        return { key: def.key, label: def.label, noun: def.noun, current, previous, change: changeOf(current, previous), href: def.href(window) };
      }),
    };
  });
}

/* ---------- Needs Attention ---------- */

type Named = { answers_json: string | null; player_email: string | null };
const playerOf = (row: Named) => (row.answers_json ? nameOf({ answers_json: row.answers_json }) : "") || row.player_email || "Unnamed player";
const OPEN: AttentionRow["status"] = { label: "Open", tone: "amber" };
const OVERDUE: AttentionRow["status"] = { label: "Overdue", tone: "red" };

/** "View all" for the top row's kind: its queue. Due-date requests have no list of their own; they are decided on the registration, reached from Approvals. */
export const ATTENTION_QUEUE: Record<AttentionKind, string> = {
  payment_task: "/payment-tasks", approval: "/approvals", card_request: "/approvals?tab=cards", due_date: "/approvals", deletion: "/privacy-requests", checkin: "/checkins", flag: ADMIN_FLAGS_HREF, opportunity_request: "/opportunities?tab=requests",
};

/** Overdue first, then oldest first. */
export const byPriority = (a: AttentionRow, b: AttentionRow) => Number(b.overdue) - Number(a.overdue) || a.since.localeCompare(b.since) || a.id.localeCompare(b.id);

type Source = { key: string; label: string; read: () => Promise<AttentionRow[]> };

function attentionSources(deps: Required<DashboardDeps>, viewer: DashboardViewer, fundsReview: boolean): Source[] {
  const { database, zone } = deps, nowMs = deps.now(), today = todayIn(zone, nowMs), limit = ATTENTION_LIMIT, sources: Source[] = [];
  if (fundsReview) {
    sources.push({ key: "payment_tasks", label: "Payment tasks", read: async () => (await database.prepare(`SELECT t.id, t.kind, t.created_at, s.answers_json, s.player_email FROM payment_tasks t
      LEFT JOIN onboarding_submissions s ON s.id = t.submission_id WHERE t.status = 'open' ORDER BY t.created_at, t.id LIMIT ${limit}`).all<Named & { id: string; kind: string; created_at: string }>()).results
      .map(row => ({ id: `task:${row.id}`, kind: "payment_task", item: `${row.answers_json || row.player_email ? playerOf(row) : "No player matched"} · ${TASK_KIND_LABEL[row.kind as keyof typeof TASK_KIND_LABEL] ?? "Payment task"}`,
        type: "Payment task", status: OPEN, overdue: false, since: row.created_at, href: "/payment-tasks", action: "Open" })) });
    sources.push({ key: "due_dates", label: "Due-date requests", read: async () => (await database.prepare(`SELECT d.id, d.submission_id, d.requested_on, d.requested_at, s.answers_json, s.player_email
      FROM due_date_requests d JOIN onboarding_submissions s ON s.id = d.submission_id WHERE d.status = 'open' ORDER BY (d.requested_on < ?1) DESC, d.requested_at, d.id LIMIT ${limit}`)
      .bind(today).all<Named & { id: string; submission_id: string; requested_on: string; requested_at: string }>()).results
      .map(row => ({ id: `due:${row.id}`, kind: "due_date", item: `${playerOf(row)} · new due date ${row.requested_on}`, type: "Due-date request",
        status: row.requested_on < today ? OVERDUE : OPEN, overdue: row.requested_on < today, since: row.requested_at, href: `/approvals/${encodeURIComponent(row.submission_id)}`, action: "Decide" })) });
  }
  if (can(viewer, "approvals.decide")) {
    sources.push({ key: "approvals", label: "Approvals", read: async () => (await database.prepare(`SELECT id, submitted_at, answers_json, player_email FROM onboarding_submissions
      WHERE status = 'pending_review' ORDER BY submitted_at, id LIMIT ${limit}`).all<Named & { id: string; submitted_at: string }>()).results
      .map(row => ({ id: `approval:${row.id}`, kind: "approval", item: playerOf(row), type: "Approval", status: { label: "Pending review", tone: "amber" }, overdue: false,
        since: row.submitted_at, href: `/approvals/${encodeURIComponent(row.id)}`, action: "Review" })) });
  }
  if (can(viewer, "registrations.all")) {
    sources.push({ key: "card_requests", label: "Card requests", read: async () => (await database.prepare(`SELECT c.id, c.requested_at, s.answers_json, s.player_email FROM card_requests c
      JOIN onboarding_submissions s ON s.id = c.submission_id WHERE c.closed_at IS NULL AND s.flow_version = 2 ORDER BY c.requested_at, c.id LIMIT ${limit}`)
      .all<Named & { id: string; requested_at: string }>()).results
      .map(row => ({ id: `card:${row.id}`, kind: "card_request", item: playerOf(row), type: "Card request", status: OPEN, overdue: false, since: row.requested_at,
        href: "/approvals?tab=cards", action: "Open" })) });
  }
  if (can(viewer, "privacy.requests")) {
    const overdueBefore = new Date(nowMs - DELETION_OVERDUE_DAYS * DAY_MS).toISOString();
    sources.push({ key: "deletions", label: "Deletion requests", read: async () => (await database.prepare(`SELECT d.id, d.requested_at, a.name, a.email FROM deletion_requests d
      LEFT JOIN account a ON a.id = d.account_id WHERE d.status = 'open' ORDER BY d.requested_at, d.id LIMIT ${limit}`).all<{ id: string; requested_at: string; name: string | null; email: string | null }>()).results
      .map(row => ({ id: `deletion:${row.id}`, kind: "deletion", item: row.name?.trim() || row.email || "Unnamed account", type: "Deletion request",
        status: row.requested_at <= overdueBefore ? OVERDUE : OPEN, overdue: row.requested_at <= overdueBefore, since: row.requested_at, href: "/privacy-requests", action: "Open" })) });
  }
  if (can(viewer, "flags.manage")) {
    sources.push({ key: "admin_flags", label: "Flags", read: async () => (await openAdminFlags(database, limit))
      .map(row => ({ id: `flag:${row.id}`, kind: "flag", item: `${row.name} · ${row.title}`, type: "Flag", status: OPEN, overdue: false, since: row.createdAt, href: ADMIN_FLAGS_HREF, action: "Open" })) });
  }
  if (can(viewer, "opportunities.manage")) {
    // Issue #862: the players' requests nobody answered yet; late (High priority) from 48 hours. Review opens the request's preview.
    sources.push({ key: "opportunity_requests", label: "Opportunity requests", read: async () => (await database.prepare(`SELECT r.id, r.created_at, a.name, o.country, o.division FROM opportunity_requests r
      JOIN opportunities o ON o.id = r.opportunity_id LEFT JOIN account a ON a.id = r.account_id WHERE r.status = 'requested' ORDER BY r.created_at, r.id LIMIT ${limit}`)
      .all<{ id: string; created_at: string; name: string | null; country: string; division: string | null }>()).results
      .map(row => { const overdue = waitingLate(row.created_at, nowMs); return { id: `request:${row.id}`, kind: "opportunity_request", item: `${row.name?.trim() || "Unnamed player"} · ${[countryName(row.country), row.division].filter(Boolean).join(" · ")}`,
        type: "Opportunity request", status: overdue ? OVERDUE : OPEN, overdue, since: row.created_at, href: requestAdminHref(row.id), action: "Review" }; }) });
  }
  if (can(viewer, "checkins.manage")) {
    // listCheckins makes a fixed number of reads (live players, cycles, holds). It is the heaviest read here, so it is its own source: its failure leaves the other rows.
    sources.push({ key: "checkins", label: "Check-ins", read: async () => (await listCheckins({ database, zone, now: deps.now }))
      .filter(row => row.state === "final_notice_due" || row.flagged).slice(0, limit)
      .map(row => ({ id: `checkin:${row.accountId}`, kind: "checkin", item: row.name, type: "Check-in",
        status: row.state === "final_notice_due" ? { label: "Final notice due", tone: "red" } : { label: "Flagged", tone: "amber" },
        overdue: row.state === "final_notice_due", since: row.lastAnsweredAt ?? "", href: "/checkins", action: "Open" })) });
  }
  return sources;
}

async function attention(deps: Required<DashboardDeps>, viewer: DashboardViewer, fundsReview: boolean): Promise<Section<AttentionData>> {
  const sources = attentionSources(deps, viewer, fundsReview);
  if (!sources.length) return HIDDEN;
  const results = await Promise.all(sources.map(source => source.read().then(rows => ({ source, rows }), () => { logFailure(source.key); return { source, rows: null }; })));
  const failed = results.filter(result => result.rows === null);
  if (failed.length === results.length) { logFailure("attention"); return UNAVAILABLE; }
  const rows = results.flatMap(result => result.rows ?? []).sort(byPriority).slice(0, ATTENTION_LIMIT);
  return { state: "data", data: { rows, viewAll: rows.length ? ATTENTION_QUEUE[rows[0].kind] : null, failedSources: failed.map(result => result.source.label) } };
}

/* ---------- The summary ---------- */

/** Who leaves `/` and where to: closers to the Closer Dashboard, players to Home, partners to their own page (the layout sends partners first), editor-only staff to their board. Null: other staff, who stay. */
export function dashboardRedirect(user: PermissionUser): string | null {
  if (can(user, "partner.self")) return "/partner";
  if (can(user, "registrations.own")) return "/closers";
  if (can(user, "player.self")) return "/player/home";
  // Editor Portal (portal 0.147.1): staff with only the Highlight Editors hub land on the Editor's Task Board.
  return editorLanding(user);
}

/** The whole Dashboard for one staff member. Closers, players and partners never reach it (the page and the layout redirect them). */
export async function dashboardSummary(deps: DashboardDeps, viewer: DashboardViewer): Promise<DashboardSummary> {
  const full: Required<DashboardDeps> = { database: deps.database, zone: deps.zone || "Asia/Manila", now: deps.now ?? Date.now };
  const { database, zone } = full, nowMs = full.now();
  // Funds review is a setting in D1: read once (only for someone the role allows), for the Payment tasks card and the payment and due-date rows.
  const active = viewer.status === "active";
  const fundsReview = active && await canWithSettings(database, viewer, "funds.review").catch(() => { logFailure("funds_review"); return false; });
  const [paymentTasks, players_, assets_, requests_, partners_, messages_, opportunities_, pathway_, activity_, attention_] = await Promise.all([
    // Issue #390: every other active staff member gets the card locked, with no count and no query (a CSS blur over a real number would still send it).
    fundsReview ? guard("payment_tasks", () => openTaskCount(database)) : active ? LOCKED : HIDDEN,
    players(database, viewer), assets(database, viewer), requests(database, viewer, nowMs), partners(database, viewer), messages(database, viewer, nowMs),
    opportunities(database, viewer), pathway(database, viewer), activity(database, viewer, zone, nowMs), attention(full, viewer, fundsReview),
  ]);
  return { paymentTasks, players: players_, assets: assets_, requests: requests_, partners: partners_, messages: messages_, opportunities: opportunities_, pathway: pathway_, activity: activity_, attention: attention_ };
}
