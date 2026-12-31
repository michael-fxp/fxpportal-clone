import type { SidebarGroupData } from "@fxp/design-system";
import { canView } from "@/lib/player-approvals";
import { buildNav } from "@/lib/nav";
import { canUseInbox } from "@/lib/messages";
import { can } from "@/lib/permissions";
import { actsAsGuardian, guardianOf } from "@/lib/portal-context";
import { frameJourney } from "@/lib/journey-tracker";
import type { JourneyInput } from "@/lib/journey-tracker";
import { usesPlayerShell } from "@/lib/player-wizard";
import type { WizardStep } from "@/lib/player-wizard";
import { sectionUser } from "./app-gate";
import type { SectionGuard } from "./app-gate";
import { messagesV2Enabled } from "./chat";
import { db } from "./db";
import { readGhlSync } from "./ghl-sync";
import { playerUnread, staffUnread } from "./messages";
import { opportunityWork } from "./opportunity-work";
import { ownContacts } from "./own-contacts";
import type { OwnContacts } from "./own-contacts";
import { ownPlayerCountries, ownPlayerJourney, ownPlayerPosition } from "./own-player-page";
import { pendingApprovalCount } from "./player-approvals";
import { openTaskCount } from "./payment-tasks";
import { readPlayerPhoto } from "./player-photo";

/**
 * Issue #537 (PRD #535, decisions 3 and 11): the `(app)` layout's streamed sections. The layout starts each one without awaiting it and passes the Promise to the shell,
 * which shows a fitted placeholder until it arrives. Each one runs the per-request guard (`sectionUser`) itself and answers its empty value when the guard refuses, and none
 * rejects: a failed read answers the same empty value the layout showed before. `guard` is `sectionUser` in the layout; a test passes its own gates.
 */
const log = (event: string) => () => { console.error(JSON.stringify({ event })); };

/**
 * The inbox facts (issue #266, #375, #533): messages_v2 on (the socket) and the unread count: a player's own messages and announcements (`player`), or the team's unread
 * threads (`staff`). Nothing while a gate holds the pages.
 */
export async function inboxSection(side: "player" | "staff", guard: SectionGuard = sectionUser): Promise<{ live: boolean; unread: number }> {
  const none = { live: false, unread: 0 };
  const user = await guard({ unlocked: true });
  const staff = side === "staff";
  if (!user || !(staff ? canUseInbox(user) : can(user, "player.self"))) return none;
  const live = await messagesV2Enabled(await db()).catch(() => false);
  // A failed count shows no badge. Issue #605: a guardian's count leaves out the player's group chats (they stay with the player). Issue #604: and it is the guardian's own (what they have read of the child's thread).
  const unread = await (staff ? staffUnread(await db(), { groups: live }) : playerUnread(await db(), user.id, { groups: live && !actsAsGuardian(user), guardianId: guardianOf(user) })).catch(() => { log("messages_unread_failed")(); return 0; });
  return { live, unread };
}

/**
 * The staff sidebar with its counts (staff only; a player's shell has its own nav): the approvals queue (admins, not closers: plan 0053) the open payment tasks (funds reviewers, issue #344) and what waits on Opportunities (issue #862). The Messages count comes
 * from the inbox section. A failed count shows no badge.
 */
export async function countedNavSection(fundsReviewer: boolean, guard: SectionGuard = sectionUser): Promise<SidebarGroupData[] | null> {
  const user = await guard({ unlocked: true });
  if (!user || usesPlayerShell(user.role)) return null;
  const [pendingApprovals, paymentTasks, waiting] = await Promise.all([
    canView(user) ? pendingApprovalCount(await db()).catch(() => { log("approvals_count_failed")(); return undefined; }) : undefined,
    fundsReviewer ? openTaskCount(await db()).catch(() => { log("payment_tasks_count_failed")(); return undefined; }) : undefined,
    can(user, "opportunities.manage") ? opportunityWork(await db()).then(work => work.requests + work.partners).catch(() => { log("opportunity_work_count_failed")(); return undefined; }) : undefined,
  ]);
  return buildNav({ ...user, fundsReviewer }, { pendingApprovals, paymentTasks, opportunityWork: waiting });
}

/** A player's wizard steps and journey tracker input (issue #143, #368): D1 contact copy first, GHL only without a copy. While a gate holds the pages: none (the layout shows the gate's own). */
export async function journeySection(live: boolean, guard: SectionGuard = sectionUser): Promise<{ steps?: WizardStep[]; tracker: JourneyInput | null }> {
  const user = await guard({ unlocked: true });
  if (!user || !can(user, "player.self")) return { tracker: null };
  const journey = await ownPlayerJourney().catch(() => undefined);
  return { steps: journey?.steps, tracker: frameJourney(null, journey, live) };
}

/** The identity's flags and position (issue #171), from the same per-request contact read, and the profile photo (issue #906); the player frame only. Empty on any failure. */
export async function identitySection(guard: SectionGuard = sectionUser): Promise<{ countries: { code: string; name: string }[]; position?: { code: string; name: string }; photo?: string }> {
  const user = await guard();
  if (!user || !usesPlayerShell(user.role)) return { countries: [] };
  const [countries, position, photo] = await Promise.all([ownPlayerCountries().catch(() => []), ownPlayerPosition().catch(() => undefined), db().then(database => readPlayerPhoto(database, user.id)).catch(() => null)]);
  return { countries, position, ...(photo ? { photo } : {}) };
}

/** Issue #181, #364: the contacts card (the closer before funds are confirmed, the onboarding email after); the player frame only. A failure only hides it. */
export async function contactsSection(guard: SectionGuard = sectionUser): Promise<OwnContacts | null> {
  const user = await guard();
  if (!user || !usesPlayerShell(user.role)) return null;
  return ownContacts(await db(), user).catch(() => { log("player_contacts_failed")(); return null; });
}

/** Issue #329: on staging, the moment GHL sync turns off while it is on (staff pages only), else undefined. A failed read shows no tag (it counts as off). */
export async function ghlSyncSection(guard: SectionGuard = sectionUser): Promise<string | undefined> {
  const user = await guard();
  if (!user || usesPlayerShell(user.role)) return undefined;
  const state = await readGhlSync(await db(), Date.now()).then(read => read.state).catch(() => ({ on: false as const }));
  return state.on ? state.until : undefined;
}
