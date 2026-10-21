/** Roles and hubs shared by the server, the API and the forms. Keep HUBS in step with migrations/0003_roles_hub_access.sql. */
export const ROLES = ["admin", "staff"] as const;
export type Role = typeof ROLES[number];
export const roleLabels: Record<Role, string> = { admin: "Admin", staff: "Staff" };

export const HUBS = [
  { key: "closers", label: "Closers", description: "Register players, track sales and follow admin approvals." },
  { key: "creatives", label: "Creatives", description: "Creative production workspace." },
  { key: "player_management", label: "Player Management", description: "Manage players, partners, opportunities, CVs, videos, shortlists and message automations." },
  { key: "recruitment", label: "Recruitment", description: "Recruitment and candidate operations." },
  { key: "highlight_editors", label: "Highlight Editors", description: "Editing assignments, player highlights and delivery workflows." },
  { key: "affiliates", label: "Affiliates", description: "Affiliate operations, players, reporting and shared resources." },
  { key: "administration", label: "Administration", description: "Users, access and operational controls." },
] as const;
export type HubKey = typeof HUBS[number]["key"];
export const HUB_KEYS: readonly HubKey[] = HUBS.map(hub => hub.key);
export const hubOptions = HUBS.map(hub => ({ value: hub.key, label: hub.label }));
export const hubLabel = (key: string) => HUBS.find(hub => hub.key === key)?.label ?? key;

const isHub = (value: string): value is HubKey => (HUB_KEYS as readonly string[]).includes(value);

/** Admins always have every hub. Staff get exactly their stored hubs, in the standard order. */
export function effectiveHubs(role: string, stored: readonly string[]): HubKey[] {
  return role === "admin" ? [...HUB_KEYS] : HUB_KEYS.filter(key => stored.includes(key));
}

/**
 * Validates a requested hub list. Admins ignore it. Staff default to every hub when none is
 * supplied, must pick at least one, and may only pick known hubs.
 */
export function validateHubs(role: string, requested?: readonly string[]): HubKey[] {
  if (role === "admin" || requested === undefined) return [...HUB_KEYS];
  const unknown = requested.find(key => !isHub(key));
  if (unknown !== undefined) throw new Error(`Unknown hub: ${unknown}.`);
  const chosen = effectiveHubs("staff", requested);
  if (!chosen.length) throw new Error("Select at least one hub for staff.");
  return chosen;
}
