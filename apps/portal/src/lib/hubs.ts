/** Roles and hubs shared by the server, the API and the forms. Keep HUBS in step with migrations/0003_roles_hub_access.sql. */
export const ROLES = ["admin", "staff", "closer"] as const;
export type Role = typeof ROLES[number];
export const roleLabels: Record<Role, string> = { admin: "Admin", staff: "Staff", closer: "Closer" };
/** Roles that may open Onboarding and submit a player (plan 0026). Closers have no hubs; everyone else is refused by the onboarding API. */
export const ONBOARDING_ROLES: readonly Role[] = ["admin", "closer"];
export const canOnboard = (role: string) => (ONBOARDING_ROLES as readonly string[]).includes(role);

export const HUBS = [
  { key: "closers", label: "Closers", description: "Register players, track sales and follow admin approvals." },
  { key: "creatives", label: "Creatives", description: "Creative production workspace." },
  { key: "recruitment", label: "Recruitment", description: "Recruitment and candidate operations." },
  { key: "highlight_editors", label: "Highlight Editors", description: "Editing assignments, player highlights and delivery workflows." },
  { key: "administration", label: "Administration", description: "Users, access and operational controls." },
] as const;
export type HubKey = typeof HUBS[number]["key"];
export const HUB_KEYS: readonly HubKey[] = HUBS.map(hub => hub.key);
export const hubOptions = HUBS.map(hub => ({ value: hub.key, label: hub.label }));
export const hubLabel = (key: string) => HUBS.find(hub => hub.key === key)?.label ?? key;

const isHub = (value: string): value is HubKey => (HUB_KEYS as readonly string[]).includes(value);

/** Admins always have every hub. Staff get exactly their stored hubs, in the standard order. Closers never have hubs. */
export function effectiveHubs(role: string, stored: readonly string[]): HubKey[] {
  if (role === "closer") return [];
  return role === "admin" ? [...HUB_KEYS] : HUB_KEYS.filter(key => stored.includes(key));
}

/**
 * Validates a requested hub list. Admins ignore it. Closers get none. Staff default to every hub when none is
 * supplied, must pick at least one, and may only pick known hubs.
 */
export function validateHubs(role: string, requested?: readonly string[]): HubKey[] {
  if (role === "closer") return [];
  if (role === "admin" || requested === undefined) return [...HUB_KEYS];
  const unknown = requested.find(key => !isHub(key));
  if (unknown !== undefined) throw new Error(`Unknown hub: ${unknown}.`);
  const chosen = effectiveHubs("staff", requested);
  if (!chosen.length) throw new Error("Select at least one hub for staff.");
  return chosen;
}
