/**
 * Issue #605 (epic #606): a linked guardian (`role = 'parent'`, linked through `parent_links`) uses the Player Portal for their child. Pure parts of that context, shared by the
 * server boundary (`server/portal-context.ts`), the shell and the tests. Nothing here reads a session, a cookie or D1.
 *
 * The one rule behind it: code that reads or writes a player's data takes the player's id (`player.id`) as the target. Code that records who did it takes the id of the
 * account that acted (`actorIdOf`): the guardian's own `parent` account when a guardian acts, else the player's.
 */
import { roleCan } from "./permissions";

/** The HttpOnly cookie that holds the child a guardian is acting for. It is never trusted: every request checks it against `parent_links` (`resolvePortalContext`). */
export const ACTIVE_CHILD_COOKIE = "fxp_active_child";
/**
 * The header every non-GET request of a guardian's page carries (`installActiveChildHeader`): the child that was on screen when the page loaded. The cookie is shared by every tab,
 * so a switch in another tab changes it under an open page; the server refuses a write whose header does not name the child the cookie now picks (`resolvePortalContext`).
 */
export const ACTIVE_CHILD_HEADER = "x-fxp-child";
/** A month: the choice is a convenience, and a stale one is refused by the link check, never honoured. */
export const ACTIVE_CHILD_MAX_AGE = 60 * 60 * 24 * 30;

/** A linked child, as the picker and the switcher show them. */
export type GuardianChild = { id: string; name: string };

/** The account that acts: the guardian when one acts for the player, else the player. A plain `{ id }` (a player's own session) acts as itself. */
export const actorIdOf = (user: { id: string; actorId?: string }): string => user.actorId ?? user.id;
/** The acting account's name, for a record that shows who wrote it (a 1:1 message). A plain `{ name }` acts as itself. */
export const actorNameOf = (user: { name?: string | null; actorName?: string | null }): string | null => user.actorName ?? user.name ?? null;

/** True when `user` is a player seen through a guardian: its `actorId` is another account. */
export const actsAsGuardian = (user: { id: string; actorId?: string }): boolean => !!user.actorId && user.actorId !== user.id;
/** Issue #604: the guardian's own account id when `user` is a player seen through a guardian, else undefined: whose read state a guardian's unread count and mark-read use. */
export const guardianOf = (user: { id: string; actorId?: string }): string | undefined => (actsAsGuardian(user) ? user.actorId : undefined);

/**
 * The surfaces that stay with the player (PRD #605, decision 2): a guardian is refused with 403 at the API and the UI does not show them. Each names the paths it covers, so one
 * check (`playerOnlySurface`, run by the API boundary) refuses them all, and a new path under a prefix is covered without anything else changing.
 * - `groupChats`: player-to-player group chats (messages_v2) and the mixed conversation list that holds them.
 * - `privacy`: the player's data export and the account deletion (privacy erasure) request.
 * The player's login (password and sign-in sessions) has no entry: those routes act on the signed-in account, which for a guardian is the guardian's own `parent` account.
 */
export const PLAYER_ONLY_SURFACES = {
  groupChats: { label: "Group chats", pages: ["/player/messages/groups"], apis: ["/api/player/messages/groups", "/api/player/messages/conversations"], noticeKinds: ["group_message", "group_added"] },
  privacy: { label: "Your data and account deletion", pages: [], apis: ["/api/player/privacy"], noticeKinds: [] },
} as const satisfies Record<string, { label: string; pages: readonly string[]; apis: readonly string[]; /** Bell notice kinds that point into the surface: a guardian's bell leaves them out. */ noticeKinds: readonly string[] }>;
export type PlayerOnlySurface = keyof typeof PLAYER_ONLY_SURFACES;

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** The player-only surface a pathname belongs to (page or API), or null. */
export function playerOnlySurface(pathname: string): PlayerOnlySurface | null {
  for (const [key, surface] of Object.entries(PLAYER_ONLY_SURFACES) as [PlayerOnlySurface, { pages: readonly string[]; apis: readonly string[] }][]) {
    if ([...surface.pages, ...surface.apis].some(prefix => under(pathname, prefix))) return key;
  }
  return null;
}

/** The notice kinds a guardian's bell leaves out: every kind that points into a player-only surface. */
export const PLAYER_ONLY_NOTICE_KINDS: readonly string[] = Object.values(PLAYER_ONLY_SURFACES).flatMap(surface => [...surface.noticeKinds]);

/** True when the role is a guardian's (`parent`): the one place that reads it, so the permission table stays the only role check (issue #274). */
export const isGuardianRole = (role: string | null | undefined): boolean => !!role && roleCan(role, "parent.self");

/** The banner's words. The child's name is the account name. */
export const guardianBannerLine = (childName: string) => `Acting as Guardian for ${childName}`;

/** The activity log's name for a guardian's action: "<Parent Name> (Guardian)". */
export const guardianActorLabel = (name: string | null | undefined, email?: string | null) => `${name?.trim() || email?.trim() || "Parent"} (Guardian)`;

/** The words of the guardian's entry page (/parent): the child picker and the empty state. */
export const GUARDIAN_ENTRY_COPY = {
  greeting: "Welcome",
  pickLine: "Choose the child you want to open the portal for. You can switch child at any time from the banner at the top.",
  pickLabel: "Your children",
  noChild: "No player is linked to your login yet. Contact the FUTXPERFORM team.",
  signOut: "Sign out",
  failed: "That child could not be opened. Try again.",
} as const;

/** The words of a refused guardian request. */
export const PORTAL_REFUSALS = {
  choose: "Choose the child you are acting for first.",
  no_child: "No child is linked to your account.",
  unlinked: "That child is not linked to your account.",
  inactive: "Your account cannot act for a child right now.",
  player_only: "This is only available to the player.",
  switched: "You switched to another player. Reload the page.",
} as const;
export type PortalRefusal = Exclude<keyof typeof PORTAL_REFUSALS, "player_only">;
/** The HTTP status of a refused guardian request: a switch is a conflict (409), every other refusal is 403. */
export const portalRefusalStatus = (reason: keyof typeof PORTAL_REFUSALS): number => (reason === "switched" ? 409 : 403);

/** True for a method that changes data: the requests that must name the child they are for (`ACTIVE_CHILD_HEADER`). */
export const isWriteMethod = (method: string): boolean => !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());

/** The cookie value of `name` in a Cookie header, or undefined. */
export function cookieValue(header: string | null | undefined, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) {
      const raw = part.slice(at + 1).trim();
      try { return decodeURIComponent(raw); } catch { return undefined; }
    }
  }
  return undefined;
}

/** The Set-Cookie line that remembers the child. HttpOnly, SameSite=Lax, Secure on https. */
export function activeChildCookie(childId: string, secure: boolean): string {
  return `${ACTIVE_CHILD_COOKIE}=${encodeURIComponent(childId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ACTIVE_CHILD_MAX_AGE}${secure ? "; Secure" : ""}`;
}
