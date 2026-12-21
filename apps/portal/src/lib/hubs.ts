import { roleCan } from "./permissions";

/** Roles and hubs shared by the server, the API and the forms. Keep HUBS in step with migrations/0003_roles_hub_access.sql. */
/** `parent` (plan 0109): a guardian's own login, linked to their children through `parent_links`; it uses the Player Portal for a linked child (issue #605, `server/portal-context.ts`). No hubs. */
/** `partner` (issue #268, migration 0079): a placement partner's own login at /partner, linked through `partners.account_id`. No hubs; invited from /partners only. */
export const ROLES = ["admin", "staff", "closer", "player", "parent", "partner"] as const;
export type Role = typeof ROLES[number];
export const roleLabels: Record<Role, string> = { admin: "Admin", staff: "Staff", closer: "Closer", player: "Player", parent: "Parent", partner: "Partner" };
/** Roles that may open Onboarding and submit a player (plan 0026). Closers have no hubs; everyone else is refused by the onboarding API. */
export const ONBOARDING_ROLES: readonly Role[] = ["admin", "closer"];
export const canOnboard = (role: string) => roleCan(role, "onboarding.submit");
/** Roles that may open the Closer Dashboard (plan 0031). Staff cannot, even with the Closers hub, so that hub is not offered to them. */
export const CLOSER_DASHBOARD_ROLES: readonly Role[] = ["admin", "closer"];
export const canUseCloserDashboard = (role: string) => roleCan(role, "closers.dashboard");

/** `badge` (issue #698): the short name on a staff member's sidebar profile card, one per hub they hold. */
export const HUBS = [
  { key: "closers", label: "Closers", badge: "Closer", description: "Register players, track sales and follow admin approvals." },
  { key: "creatives", label: "CV & Profiles", badge: "CV & Profiles", description: "Player CVs and market profiles." },
  { key: "recruitment", label: "Opportunities", badge: "Opportunities", description: "The Opportunities log, the Opportunity Bank and check-ins." },
  { key: "highlight_editors", label: "Highlight Editors", badge: "Editor", description: "Editing assignments, player highlights and delivery workflows." },
  { key: "administration", label: "Administration", badge: "Admin", description: "Users, access and operational controls." },
] as const;
export type HubKey = typeof HUBS[number]["key"];
export const HUB_KEYS: readonly HubKey[] = HUBS.map(hub => hub.key);
/** Hubs an admin can give to staff. Closers is left out: its dashboard is for the admin and Closer roles (plan 0031). */
export const STAFF_HUBS = HUBS.filter(hub => hub.key !== "closers");
export const STAFF_HUB_KEYS: readonly HubKey[] = STAFF_HUBS.map(hub => hub.key);
/** Hubs a new staff member starts with when none are chosen. Highlight Editors is opt-in (plan 0076): an admin ticks it per person. */
export const DEFAULT_STAFF_HUB_KEYS: readonly HubKey[] = STAFF_HUB_KEYS.filter(key => key !== "highlight_editors");
export const hubOptions = STAFF_HUBS.map(hub => ({ value: hub.key, label: hub.label }));
/** Every hub as options, for the locked Hub access fields of admins (all hubs) and closers (Closers). */
export const allHubOptions = HUBS.map(hub => ({ value: hub.key, label: hub.label }));
export const hubLabel = (key: string) => HUBS.find(hub => hub.key === key)?.label ?? key;

/** Issue #698: the badges of the sidebar profile card, after the role. Staff only, one short name per hub they hold, in `HUBS` order. Admins keep Approver, closers and players get none. */
export function hubBadges(role: string, stored: readonly string[] = []): string[] {
  if (role !== "staff") return [];
  const held = effectiveHubs(role, stored);
  return HUBS.filter(hub => held.includes(hub.key)).map(hub => hub.badge);
}

const isStaffHub = (value: string): value is HubKey => (STAFF_HUB_KEYS as readonly string[]).includes(value);

/** Admins always have every hub. Staff get exactly their stored hubs among those staff can hold, in the standard order. A closer's only hub is Closers, from the role: it is never stored and cannot be changed (plan 0032). */
export function effectiveHubs(role: string, stored: readonly string[]): HubKey[] {
  if (role === "closer") return ["closers"];
  if (role === "player" || role === "parent" || role === "partner") return [];
  return role === "admin" ? [...HUB_KEYS] : STAFF_HUB_KEYS.filter(key => stored.includes(key));
}

/**
 * Validates a requested hub list. Admins ignore it. Closers get none. Staff default to every hub except Highlight Editors when none is
 * supplied, must pick at least one, and may only pick known hubs.
 */
export function validateHubs(role: string, requested?: readonly string[]): HubKey[] {
  if (role === "closer" || role === "player" || role === "parent" || role === "partner") return [];
  if (role === "admin") return [...HUB_KEYS];
  if (requested === undefined) return [...DEFAULT_STAFF_HUB_KEYS];
  const unknown = requested.find(key => !isStaffHub(key));
  if (unknown !== undefined) throw new Error(`Unknown workspace: ${unknown}.`);
  const chosen = effectiveHubs("staff", requested);
  if (!chosen.length) throw new Error("Select at least one workspace for staff.");
  return chosen;
}

/** Roles an admin can choose when inviting or editing a person. A player account is made by approving a registration (plan 0059), never by hand, and has no hubs. */
export const MANAGED_ROLES = ["admin", "staff", "closer"] as const;
