import type { HubKey, Role } from "./hubs";

/**
 * Staff permissions (issue #274): the one place that says who may open each staff page and use each staff action.
 * Keeps the roles on main (admin, staff with hubs, closer, player, parent) and the reviewer settings (Player Approver, funds review, VAT review). No per-user ticks.
 * Pages call `can()` before they render (a refusal goes to /forbidden or the not-found page) and APIs before they read a body (a refusal is 403).
 * `can()` checks the role, the staff hubs and the reviewer settings only. Whether the session is active and past the default password stays with the caller, as before.
 * A guard test (`permissions-guard.test.ts`) fails when a new inline role check (`role === "admin"` and the like) appears in app/, server/ or the nav outside this module.
 */
export type PermissionUser = {
  role: string;
  /** The staff member's hubs (`effectiveHubs`). Only staff hubs count: an admin's rule lists the admin role itself. */
  hubs?: readonly string[] | null;
  /** The Player Approver setting (plan 0023), on the session user. */
  isPlayerApprover?: boolean | null;
  /** The funds reviewer setting (plan 0108), read from D1 by the caller. */
  fundsReviewer?: boolean | null;
  /** The VAT reviewer setting (issue #176), read from D1 by the caller. */
  vatReviewer?: boolean | null;
  /** The funds approver setting (issue #344), read from D1 by the caller: only on a funds reviewer (`isFundsApprover`). */
  fundsApprover?: boolean | null;
};

type Setting = "isPlayerApprover" | "fundsReviewer" | "vatReviewer" | "fundsApprover";
/** `roles` may always do it; `staffHubs` lets staff holding any one of those hubs do it too; `setting` must also be on. */
export type Rule = { roles: readonly Role[]; staffHubs?: readonly HubKey[]; setting?: Setting; label: string };

const ADMIN = ["admin"] as const satisfies readonly Role[];

/** Every action, with who may do it. Keep in step with the table in the issue #274 pull request. */
export const PERMISSIONS = {
  // Dashboard and players
  "team.home": { roles: ["admin", "staff"], label: "Team dashboard and Workspaces" },
  "assets.view": { roles: ADMIN, staffHubs: ["creatives"], label: "Assets (placeholder)" },
  "requests.view": { roles: ADMIN, label: "Requests (placeholder)" },
  "dashboard.admin": { roles: ADMIN, label: "Admin dashboard (counts and work queues)" },
  "players.list": { roles: ADMIN, label: "Players list, import from GHL, field check, sync, refresh, edit, workflow, partners on a player" },
  "players.detail": { roles: ADMIN, staffHubs: ["recruitment", "creatives"], label: "Open a player's page (staff see only the cards their hubs allow)" },
  "players.stage": { roles: ADMIN, staffHubs: ["recruitment"], label: "Set a player's stage" },
  "players.windows": { roles: ADMIN, label: "Double Window dates on a player (first window end, program end) and the player's preferred next window" },
  "players.nextWindow": { roles: ADMIN, label: "Next window of a completed player: placed or not, and the player's own price (issue #794)" },
  "referrals.manage": { roles: ADMIN, label: "Referrals page (who referred whom, issue #797) and referral rewards: confirm or remove one, record a paid upgrade, cash paid and credit or a free window used (issue #796)" },
  "players.market": { roles: ADMIN, staffHubs: ["creatives"], label: "Market feedback on a player" },
  "opportunities.manage": { roles: ADMIN, staffHubs: ["recruitment"], label: "Opportunities log, Opportunity Bank (pay included), opportunity requests, their staff notes and responses, request pause" },
  "checkins.manage": { roles: ADMIN, staffHubs: ["recruitment"], label: "Check-ins: the list, final notice, Mark complete from the list, holds and the player page card" },
  "cv.review": { roles: ADMIN, staffHubs: ["creatives"], label: "CV Review: queue, review page, files, redaction, partner copy" },
  // Issue #675: the ?cv= link holds the player's email, phone, date of birth and references in the URL, so Creatives staff (who open CV Review) never get it.
  "cv.generatorLink": { roles: ADMIN, label: "CV Review: the ?cv= CV Generator link with the submitted answers in the URL (Copy link and Open)" },
  // Issue #819: it opens the assignment of an editor, so Creatives staff (who open CV Review) do not get it.
  "cv.playerApproval": { roles: ADMIN, label: "CV Review: record that the player approved a CV the team attached or approved" },
  // Onboarding, closers and approvals
  "onboarding.submit": { roles: ["admin", "closer"], label: "Onboard Player (submit a registration)" },
  "closers.dashboard": { roles: ["admin", "closer"], label: "Closer Dashboard, My Players, Approvals queue (closers see their own)" },
  "registrations.all": { roles: ADMIN, label: "See every registration, not only your own (closers keep their own-player scope)" },
  "registrations.own": { roles: ["closer"], label: "Manage the payment link and schedule of a player you onboarded" },
  "plans.change": { roles: ["admin", "closer"], label: "Change a plan before payment: program, payment option and amounts, with a new letter (closers: only plans they onboarded; issue #337)" },
  "approvals.decide": { roles: ADMIN, setting: "isPlayerApprover", label: "Approve, reject or request changes (Player Approver)" },
  "approvals.sendPaymentLink": { roles: ADMIN, label: "Send a payment link from Approvals" },
  "approvals.goalsReview": { roles: ADMIN, label: "Mark goals and struggles as reviewed" },
  "approvals.loginLink": { roles: ADMIN, label: "Send a login link to a player or parent" },
  "funds.review": { roles: ADMIN, setting: "fundsReviewer", label: "Record and verify funds, approve a custom price, payment settings, monthly report, grant VAT reviewer" },
  "funds.approve": { roles: ADMIN, setting: "fundsApprover", label: "Funds approver (Jaden): the tolerance and auto convert settings, override a short payment, refund or keep as credit, adjust the amount due, grant funds approver (issue #344)" },
  "vat.review": { roles: ADMIN, setting: "vatReviewer", label: "Decide VAT on an offer" },
  "vat.queue": { roles: ADMIN, label: "See the VAT queue" },
  // Money and journey tables
  "priceBook.manage": { roles: ADMIN, label: "Price Book (every program and price)" },
  "windowDates.manage": { roles: ADMIN, label: "Window Dates" },
  "results.manage": { roles: ADMIN, label: "Results" },
  "lineLibrary.manage": { roles: ADMIN, label: "Line library" },
  "welcomePack.manage": { roles: ADMIN, label: "Welcome Pack: upload a version, preview and download it, resend it to a player or parent" },
  // Videos
  "videos.manage": { roles: ADMIN, label: "Videos board, assign, check and review highlights" },
  "videos.edit": { roles: ADMIN, staffHubs: ["highlight_editors"], label: "Editing board (assigned highlights only)" },
  // Team
  "messages.inbox": { roles: ["admin", "staff"], label: "Messages inbox and replies" },
  "messages.announce": { roles: ADMIN, label: "Announcements" },
  // Issue #375: create, rename and archive group chats and add or remove their players (behind the messages_v2 switch). Everyone with messages.inbox reads, posts and moderates in every group.
  "messages.groups": { roles: ADMIN, label: "Group chats: create, rename, archive, add and remove players" },
  "notifications.view": { roles: ["admin", "player", "closer"], staffHubs: ["highlight_editors", "recruitment"], label: "Notifications bell and page, own notices only (Recruitment staff: new partner opportunities, player requests and answers, issues #268 and #862; closers: offer flags on their plans, issue #466)" },
  "partners.manage": { roles: ADMIN, label: "Partners" },
  "users.manage": { roles: ADMIN, label: "Users: invite, role, hubs, reviewer settings, sessions, passwords" },
  "activity.view": { roles: ADMIN, label: "Activity log" },
  "flags.manage": { roles: ADMIN, label: "Admin flags: the Flags list and Resolve (issue #592)" },
  "apiDocs.view": { roles: ADMIN, label: "API docs (OpenAPI spec at /docs)" },
  "privacy.requests": { roles: ADMIN, label: "Privacy requests (anonymise)" },
  "manual.view": { roles: ADMIN, label: "User Manual" },
  "search.admin": { roles: ADMIN, label: "Search index seed and status" },
  "staging.credentials": { roles: ADMIN, label: "Staging player credentials" },
  "cvAi.manage": { roles: ADMIN, label: "AI reading of CVs switch in Settings (issue #817)" },
  "opportunityVideo.manage": { roles: ADMIN, label: "Opportunity video link in Settings (issue #825)" },
  "ghlSync.manage": { roles: ADMIN, label: "GHL sync switch in Settings (staging only): let staging write to GHL for 60 minutes" },
  // Players', parents' and partners' own pages
  "player.self": { roles: ["player"], label: "A player's own portal pages and APIs" },
  "parent.self": { roles: ["parent"], label: "A parent's own view of their children" },
  "partner.self": { roles: ["partner"], label: "A placement partner's own pages and APIs (/partner)" },
} as const satisfies Record<string, Rule>;

export type Action = keyof typeof PERMISSIONS;
export const ACTIONS = Object.keys(PERMISSIONS) as Action[];

/** Whether this user may do this action. A missing user may do nothing. */
export function can(user: PermissionUser | null | undefined, action: Action): boolean {
  if (!user) return false;
  const rule: Rule = PERMISSIONS[action];
  const byRole = (rule.roles as readonly string[]).includes(user.role);
  const byHub = user.role === "staff" && !!rule.staffHubs?.some(hub => user.hubs?.includes(hub));
  if (!byRole && !byHub) return false;
  return !rule.setting || !!user[rule.setting];
}

/** Whether a role (with no hubs or settings) may do an action, for code that holds only a role string. */
export const roleCan = (role: string, action: Action) => can({ role }, action);

/**
 * Issue #724: a Highlight Editor is staff with the Highlight Editors workspace: the people round robin picks, and the only accounts that hold a GHL user. It reads the account
 * being shown or edited, not who may act.
 */
export const isHighlightEditor = (user: PermissionUser) => user.role === "staff" && !!user.hubs?.includes("highlight_editors");

/**
 * Editor Portal (portal 0.147.1): staff whose only hub is Highlight Editors. They get the two-item editor sidebar (Editor's Task Board and Messages) and land on the board.
 * Admins and staff with any other hub keep the full staff sidebar.
 */
export function isEditorOnly(user: PermissionUser | null | undefined): boolean {
  if (!user || user.role !== "staff" || !user.hubs?.length) return false;
  return user.hubs.every(hub => hub === "highlight_editors");
}
