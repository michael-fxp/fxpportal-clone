import type { SidebarGroupData } from "@fxp/design-system";
import type { WizardStep, WizardStepId } from "./player-wizard";

/**
 * Issue #229: the live player's Home and navigation, pure.
 * - Status stages 1 to 5. Stage 1 "Profile live" is automatic; an admin sets 2 to 5 on the player record. Home shows the short names; #230's timeline uses the long ones.
 * - Navigation by state: unpaid (the payment gate) keeps Home only (`lockNav`); paid but not live: Home and Me; live: Home, Market, Opportunities, Me. Settings is a link on Me.
 * - "One thing today": the newest open club feedback with an action (#230), else the next thing the player must do, else nothing.
 */
export const STAGE_TOTAL = 5;
export type StageNumber = 1 | 2 | 3 | 4 | 5;
export const STAGES: readonly { stage: StageNumber; name: string; short: string }[] = [
  { stage: 1, name: "Profile live", short: "Profile live" },
  { stage: 2, name: "Actively being presented", short: "Being presented" },
  { stage: 3, name: "In discussions", short: "In discussions" },
  { stage: 4, name: "Offer stage", short: "Offer stage" },
  { stage: 5, name: "Signed", short: "Signed" },
];
export const isStage = (value: unknown): value is StageNumber => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= STAGE_TOTAL;
export const stageName = (stage: StageNumber) => STAGES[stage - 1].name;
export const stageShort = (stage: StageNumber) => STAGES[stage - 1].short;
/** A split plan live but not fully paid: Home's line, and why the server refuses stages 2 to 5. */
export const STAGE_UNPAID_LINE = "Clubs see your profile once your plan is fully paid.";
export const stageNoticeTitle = (stage: StageNumber) => `Your status changed: ${stageName(stage)}`;

/**
 * Issue #273: the stage moves with real events. Each automatic change carries its cause (NULL: staff set it by hand).
 * - sent_to_club: a request sent to the club lifts the player to stage 2; club_responded: a club response lifts them to stage 3. Only upwards, never past 3.
 * - discussion_lapsed: an automatic stage 3 with no open club discussion and no discussion activity for `AUTO_REVERT_DAYS` returns to stage 2, never lower.
 * - Stages 4 and 5 change only by staff, and a stage 3 staff set by hand is theirs: the revert never touches it.
 */
export const STAGE_CAUSES = ["sent_to_club", "club_responded", "discussion_lapsed"] as const;
export type StageCause = typeof STAGE_CAUSES[number];
export const isStageCause = (value: unknown): value is StageCause => typeof value === "string" && (STAGE_CAUSES as readonly string[]).includes(value);
export const STAGE_CAUSE_LINE: Record<StageCause, string> = { sent_to_club: "request sent to club", club_responded: "club responded", discussion_lapsed: "no club discussion for 30 days" };
export const AUTO_REVERT_DAYS = 30;
export const AUTO_REVERT_MS = AUTO_REVERT_DAYS * 86_400_000;
/** "Stage set automatically to In discussions: club responded". */
export const automaticStageTitle = (stage: StageNumber, cause: StageCause) => `Stage set automatically to ${stageName(stage)}: ${STAGE_CAUSE_LINE[cause]}`;
/**
 * The stage an event moves the player to, or null for no change. `automatic`: the current stage was set by the portal (a stage 3 staff set stays).
 * Raises go up only; the revert goes from an automatic 3 to 2 only, so the floor (2) and the ceiling (4 and 5, staff only) hold.
 */
export function automaticStage(current: { stage: StageNumber; automatic: boolean }, cause: StageCause): StageNumber | null {
  if (cause === "discussion_lapsed") return current.stage === 3 && current.automatic ? 2 : null;
  const target: StageNumber = cause === "sent_to_club" ? 2 : 3;
  return current.stage < target ? target : null;
}

/** The player's status: the admin's stage, else stage 1 from when the profile went live. `at` is an ISO time or null (an old-flow player with no stored date). */
export type PlayerStage = { stage: StageNumber; at: string | null };
export function currentStage(stored: { stage: number; set_at: string } | null, liveAt: string | null): PlayerStage {
  return stored && isStage(stored.stage) ? { stage: stored.stage, at: stored.set_at } : { stage: 1, at: liveAt };
}

/** "today", else "d Mon" ("3 Nov") in the zone; "" when unknown. */
export function updatedText(at: string | null, zone: string, nowMs: number): string {
  const time = at ? Date.parse(at) : NaN;
  if (Number.isNaN(time)) return "";
  const day = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  if (day(time) === day(nowMs)) return "today";
  return new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short" }).format(new Date(time));
}
/** "Stage 2 of 5 · updated today"; without a date "Stage 2 of 5". */
export const stageMeta = (stage: PlayerStage, zone: string, nowMs: number) => {
  const updated = updatedText(stage.at, zone, nowMs);
  return `Stage ${stage.stage} of ${STAGE_TOTAL}${updated ? ` · updated ${updated}` : ""}`;
};

/** "Good morning" before noon, "Good afternoon" until 6 pm, "Good evening" after, in the zone. */
export function greeting(zone: string, nowMs: number): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(new Date(nowMs)));
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}
/** The first name in capitals ("JORDAN"); the whole name when it has one word. */
export const firstNameCaps = (name: string) => (name.trim().split(/\s+/)[0] ?? "").toUpperCase();

/**
 * Decision 2: an old-flow player (no new-flow tasks) whose old wizard steps are all done (Payment & approval, CV, video; Shortlist and Opportunities are "soon") is live for the
 * navigation and Home. A new-flow player is live once `profile_live_at` is set (issue #227).
 */
export function oldFlowComplete(steps: readonly WizardStep[] | undefined): boolean {
  if (!steps?.length || steps.some(step => step.id === "welcome")) return false;
  return steps.filter(step => step.phase !== "soon").every(step => step.phase === "done");
}

/**
 * Issue #487: the one live rule for an old-flow player (no new-flow `welcome` step): every old step done (`oldFlowComplete`), or a migrated existing player
 * (`player_contacts.migrated_live_at`, set on import for the statuses in `MIGRATED_LIVE_STATUSES`). A new-flow player is never live here: they are live by `profile_live_at` only.
 * `playerIsLive` (server) is the only caller outside this file; Home, the nav, Market, Opportunities, the requests API and the Shortlist card all go through it.
 */
export function oldFlowLive(steps: readonly WizardStep[] | undefined, migratedLiveAt: string | null): boolean {
  if (steps?.some(step => step.id === "welcome")) return false;
  return migratedLiveAt !== null || oldFlowComplete(steps);
}

/**
 * Issue #487 (owner decision 8 Dec 2026), widened by issue #502 (epic #500 decision 3, #502 decisions 1 and 2): every imported status lands on the live Home, Onboarding included.
 * A migrated player never sees the onboarding steps; what is missing for Apply (an approved CV, a linked video) is listed on Home's "To unlock Apply" card instead.
 * This replaces #474 owner decision 1 ("players imported as Onboarding keep the step list").
 */
export const MIGRATED_LIVE_STATUSES = ["active", "completed", "paused", "onboarding"] as const;
/**
 * The SQL value of `migrated_live_at` for a contact being added: `?` (the time, bound by the caller) when `status` is in `MIGRATED_LIVE_STATUSES` and the contact has no
 * new-flow registration (`newFlowContactSql`: on the contact or on an account linked to it, #516 QA), else NULL. `status` and `contact` are SQL expressions. Migrations 0098 and 0105 (Onboarding, issue #502) backfill with the same
 * rule; keep them in step.
 */
export const migratedLiveSql = (status: string, contact: string) =>
  `CASE WHEN ${status} IN (${MIGRATED_LIVE_STATUSES.map(value => `'${value}'`).join(", ")}) AND NOT ${newFlowContactSql(contact)} THEN ? END`;

/**
 * Issue #501, shared by #516: THE new-flow rule. A contact with a new-flow (`flow_version = 2`) registration, on the contact or on an account linked to it. `contact` is an SQL
 * expression for the contact ID. Every "is this player new-flow / migrated" rule uses it (#516 QA round 2): `migratedLiveSql`, `migratedContactSql` (and so the migrated reads in
 * `server/migrated-access.ts` and `readMigratedLiveAt`), the first status of a new row (`newContactStatusSql`), the GHL status sync (record only), the launch pilot picker and
 * the launch counts.
 */
export const newFlowContactSql = (contact: string) => `(EXISTS (SELECT 1 FROM onboarding_submissions ms WHERE ms.ghl_contact_id = ${contact} AND ms.flow_version = 2)
  OR EXISTS (SELECT 1 FROM player_account_contacts ml JOIN onboarding_submissions ms ON ms.player_account_id = ml.account_id WHERE ml.contact_id = ${contact} AND ms.flow_version = 2))`;

/**
 * Issue #501 (QA fix): THE rule for "a migrated contact", whose balance comes from GHL. `migrated_live_at` set and no new-flow (`flow_version = 2`) registration, neither
 * on the contact nor on an account linked to it. The balance lock, Sent to club, Player Detail and the Players list all use this one condition, so the staff display and the
 * lock cannot disagree: a new-flow player's money always comes from their plan, never from the GHL fields. `c` is the `player_contacts` table or alias.
 */
export const migratedContactSql = (c: string) => `(${c}.migrated_live_at IS NOT NULL AND NOT ${newFlowContactSql(`${c}.contact_id`)})`;

/**
 * Issue #516 (QA F1): the status a `player_contacts` row is added with by the sync or the new-flow copy. A new-flow player's membership status is the portal's own (#502
 * decision 2), so their row starts as Onboarding, as a new-flow player without a copy has; GHL's status never applies. Anyone else gets `status` (GHL's, an SQL expression).
 */
export const newContactStatusSql = (status: string, contact: string) => `CASE WHEN ${newFlowContactSql(contact)} THEN 'onboarding' ELSE ${status} END`;

/** Player Detail's staff line for a migrated live player: "Migrated live player since 8 Dec 2026" (the date in the zone); without a readable date, the label only. */
export function migratedLiveLine(at: string, zone: string): string {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return "Migrated live player";
  return `Migrated live player since ${new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", year: "numeric" }).format(new Date(time))}`;
}

export const PLAYER_MARKET = "/player/market";
export const PLAYER_OPPORTUNITIES = "/player/opportunities";
export const PLAYER_PROFILE = "/player/profile";
export const PLAYER_MESSAGES = "/player/messages";
/**
 * The paid player's pages for the tab island (Home is added first by `playerTabs`): Me before live; Market, Opportunities and Me once live.
 * Issue #266: with `messages`, Messages comes before Me, its badge the player's unread count (messages and announcements).
 * Issue #793: a completed player has Opportunities (the locked roles preview) live or not; Market still needs a profile that went live.
 */
export function playerNav(live: boolean, messages?: { unread: number }, completed = false): SidebarGroupData[] {
  const me = { label: "Me", icon: "user" as const, href: PLAYER_PROFILE };
  const inbox = messages ? [{ label: "Messages", icon: "messages" as const, href: PLAYER_MESSAGES, badge: messages.unread > 0 ? messages.unread : undefined }] : [];
  const market = live ? [{ label: "Market", icon: "globe" as const, href: PLAYER_MARKET }] : [];
  const opportunities = live || completed ? [{ label: "Opportunities", icon: "briefcase" as const, href: PLAYER_OPPORTUNITIES }] : [];
  return [{ items: [...market, ...opportunities, ...inbox, me] }];
}

/** The "one thing today" card: a title and one action. Issue #265: `alert`, a warning line in red with a dot (a missed check-in). */
export type OneThing = { title: string; action: { label: string; href: string }; alert?: string };
/** #230 fills this: the newest open club feedback that asks the player for something. */
export type ClubFeedback = { title: string; actionLabel: string; href: string; at: string };
/**
 * The source order: (1) the newest open club feedback with an action; (2) the next thing the player must do: the first wizard step that is the player's turn (`action`),
 * opened at its `?step=`; (3) nothing: no card. Never invented copy: the feedback's own words, or the step's title with "Continue".
 */
export function oneThingToday(input: { feedback?: readonly ClubFeedback[]; steps?: readonly WizardStep[] }): OneThing | null {
  const feedback = [...(input.feedback ?? [])].filter(item => item.title.trim() && item.href).sort((a, b) => b.at.localeCompare(a.at))[0];
  if (feedback) return { title: feedback.title, action: { label: feedback.actionLabel || "Open", href: feedback.href } };
  const step = input.steps?.find(item => item.phase === "action");
  return step ? { title: step.title, action: { label: "Continue", href: stepHref(step.id) } } : null;
}
const stepHref = (id: WizardStepId) => `/player/home?step=${id}`;
