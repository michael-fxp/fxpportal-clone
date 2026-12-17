import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GuardianBanner } from "@fxp/design-system";
import { GuardianEntry } from "../src/components/guardian-entry";
import { ACTIVE_CHILD_COOKIE, PLAYER_ONLY_SURFACES, actorIdOf, actsAsGuardian, cookieValue, guardianBannerLine, playerOnlySurface } from "../src/lib/portal-context";
import { activeChildRoute } from "../src/server/active-child";
import { deleteMessageRoute, groupReadRoute, playerConversationsRoute, playerGroupRoute } from "../src/server/group-messages";
import { deletionRequestRoute, exportRoute } from "../src/server/privacy";
import { resolvePortalContext, playerApiGate, writeClaim } from "../src/server/portal-context";
import type { PortalResolution } from "../src/server/portal-context";
import type { SessionUser } from "../src/server/account-auth";
import { openPortalDb } from "./portal-db";

/*
 * Issue #605 (epic #606): a linked guardian (`parent`, linked through `parent_links`) uses the Player Portal for their child. Who acts and for whom is one server boundary
 * (`resolvePortalContext`): a player acts as themselves; a guardian acts for the one linked child, or for the child the HttpOnly cookie names, checked against `parent_links` on every
 * request. These tests run the real boundary on a local D1 and check the answers a user sees: the context, the refusals (403 on the API, not found on a page), the cookie route,
 * and that every `/api/player/*` route goes through the boundary.
 */
Object.assign(globalThis, { React });
const ORIGIN = "http://localhost:3000";

const account = (id: string, name: string, role: string, status = "active", extra: Partial<SessionUser> = {}): SessionUser =>
  ({ id, name, email: `${id}@example.test`, role, status, emailVerified: 1, hubs: [], mustChangePassword: false, isPlayerApprover: false, ...extra });
const ALEX = account("player-alex", "Alex Player", "player"), BEA = account("player-bea", "Bea Player", "player"), CAL = account("player-cal", "Cal Player", "player");
const PAT = account("parent-pat", "Pat Parent", "parent"), OLA = account("parent-ola", "Ola Other", "parent"), NIL = account("parent-nil", "Nil Nobody", "parent");

/** Pat: Alex only. Ola: Alex and Bea. Nil: nobody. Cal: a player nobody links. */
async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  for (const who of [ALEX, BEA, CAL, PAT, OLA, NIL]) {
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,password_reset_required) VALUES (?,?,?,1,?,?,0,0)").bind(who.id, who.name, who.email, who.role, who.status).run();
  }
  const link = (parent: SessionUser, child: SessionUser) => database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?, ?)").bind(parent.id, child.id).run();
  const unlink = (parent: SessionUser, child: SessionUser) => database.prepare("DELETE FROM parent_links WHERE parent_account_id = ? AND player_account_id = ?").bind(parent.id, child.id).run();
  await link(PAT, ALEX); await link(OLA, ALEX); await link(OLA, BEA);
  const resolve = (user: SessionUser | null, cookie?: string) => resolvePortalContext(async () => database, user, cookie);
  return { ...opened, database, link, unlink, resolve };
}
const contextOf = (portal: PortalResolution) => { assert.equal(portal.kind, "context", JSON.stringify(portal)); return (portal as Extract<PortalResolution, { kind: "context" }>).context; };
const refusalOf = (portal: PortalResolution) => { assert.equal(portal.kind, "refused", JSON.stringify(portal)); return (portal as Extract<PortalResolution, { kind: "refused" }>).reason; };

test("a player acts as themselves; a guardian with one linked child acts for that child with no cookie, and the child is the player the routes see", async () => {
  const s = await seeded();
  try {
    const own = contextOf(await s.resolve(ALEX));
    assert.deepEqual([own.guardian, own.player.id, own.actor.id, actorIdOf(own.player), actsAsGuardian(own.player)], [false, ALEX.id, ALEX.id, ALEX.id, false]);

    const pat = contextOf(await s.resolve(PAT));
    assert.deepEqual([pat.guardian, pat.actor.id, pat.player.id, pat.player.role, pat.player.name], [true, PAT.id, ALEX.id, "player", "Alex Player"]);
    assert.deepEqual([actorIdOf(pat.player), actsAsGuardian(pat.player), pat.player.actorName], [PAT.id, true, "Pat Parent"], "the records of who did it name the guardian");
    assert.equal(guardianBannerLine(pat.player.name), "Acting as Guardian for Alex Player");
    assert.equal(contextOf(await s.resolve(PAT, ALEX.id)).player.id, ALEX.id, "a cookie that names the one linked child");
    // A cookie that names a child who is not Pat's is refused, even with exactly one linked child: Pat is never taken to another player.
    assert.equal(refusalOf(await s.resolve(PAT, CAL.id)), "unlinked");
    assert.equal(refusalOf(await s.resolve(PAT, BEA.id)), "unlinked");
    // Another role is not a portal player or guardian.
    for (const user of [account("admin-1", "Ada", "admin"), account("staff-1", "Sam", "staff"), account("partner-1", "Lee", "partner")]) assert.equal((await s.resolve(user)).kind, "other", user.role);
    assert.equal((await s.resolve(null)).kind, "signed_out");
    assert.equal((await s.resolve(account("gone", "Gone", "player", "disabled"))).kind, "signed_out");
  } finally { await s.proxy.dispose(); }
});

test("two or more linked children need the cookie; a stale or unlinked cookie is refused, never replaced; the link is read on every request", async () => {
  const s = await seeded();
  try {
    const picked = await s.resolve(OLA);
    assert.equal(refusalOf(picked), "choose", "no selection: the page sends the guardian to the picker");
    assert.deepEqual((picked as Extract<PortalResolution, { kind: "refused" }>).children.map(child => child.name), ["Alex Player", "Bea Player"], "the picker lists the linked children by name");
    assert.equal(contextOf(await s.resolve(OLA, BEA.id)).player.id, BEA.id);
    assert.equal(contextOf(await s.resolve(OLA, ALEX.id)).player.id, ALEX.id);
    assert.equal(refusalOf(await s.resolve(OLA, CAL.id)), "unlinked", "a player nobody linked");
    assert.equal(refusalOf(await s.resolve(OLA, "no-such-account")), "unlinked", "an id that does not exist");
    assert.equal(refusalOf(await s.resolve(OLA, PAT.id)), "unlinked", "an account that is not a player");

    // Staff unlink Bea: the very next request refuses the cookie that named her.
    await s.unlink(OLA, BEA);
    assert.equal(contextOf(await s.resolve(OLA, ALEX.id)).player.id, ALEX.id);
    assert.equal(refusalOf(await s.resolve(OLA, BEA.id)), "unlinked", "one child left: the cookie that named Bea is refused, never answered with Alex");
    assert.equal(contextOf(await s.resolve(OLA)).player.id, ALEX.id, "no cookie: the one linked child");
    await s.unlink(OLA, ALEX);
    assert.equal(refusalOf(await s.resolve(OLA, ALEX.id)), "no_child");
    assert.equal(refusalOf(await s.resolve(NIL)), "no_child", "no linked child: the empty state");
    // A disabled child is not served.
    await s.database.prepare("UPDATE account SET status = 'disabled' WHERE id = ?").bind(ALEX.id).run();
    assert.equal(refusalOf(await s.resolve(PAT)), "no_child");
    // A guardian session that may not act (password to change, not active) acts for nobody.
    assert.equal(refusalOf(await s.resolve({ ...PAT, mustChangePassword: true })), "inactive");
    assert.equal(refusalOf(await s.resolve({ ...PAT, status: "invited" })), "inactive");
  } finally { await s.proxy.dispose(); }
});

test("a guardian's write names the child its page showed: a missing header, another tab's switch and an unlinked cookie are refused and never retarget the write", async () => {
  const s = await seeded();
  try {
    const write = (user: SessionUser, cookie: string | undefined, claimedChild: string | undefined) => resolvePortalContext(async () => s.database, user, cookie, { claimedChild });
    // The page shows Alex, the cookie says Alex: the write lands on Alex.
    assert.equal(contextOf(await write(OLA, ALEX.id, ALEX.id)).player.id, ALEX.id);
    assert.equal(contextOf(await write(PAT, undefined, ALEX.id)).player.id, ALEX.id, "one linked child, no cookie");
    // Tab 1 shows Alex, the guardian switched to Bea in tab 2 (the cookie is shared): tab 1's write is refused, and so is a write that names nobody.
    assert.equal(refusalOf(await write(OLA, BEA.id, ALEX.id)), "switched");
    assert.equal(refusalOf(await write(OLA, ALEX.id, undefined)), "switched");
    assert.equal(refusalOf(await write(PAT, undefined, undefined)), "switched");
    assert.equal(refusalOf(await write(PAT, undefined, BEA.id)), "switched", "a child the guardian does not act for");
    // Staff unlink Alex while the cookie still names him: refused, not answered with Bea.
    await s.unlink(OLA, ALEX);
    assert.equal(refusalOf(await write(OLA, ALEX.id, ALEX.id)), "unlinked");
    assert.equal(refusalOf(await write(OLA, ALEX.id, BEA.id)), "unlinked");
    // A player's own session needs no header, and a read needs none either.
    assert.equal(contextOf(await write(ALEX, undefined, undefined)).player.id, ALEX.id);
    assert.equal(contextOf(await s.resolve(PAT)).player.id, ALEX.id);

    // The API answer: 409 with the reload message for a switch; 403 for the other refusals.
    const switched = playerApiGate(await write(OLA, BEA.id, ALEX.id), "/api/player/check-in");
    assert.ok(switched instanceof Response);
    assert.deepEqual([(switched as Response).status, ((await (switched as Response).json()) as { error: string }).error], [409, "You switched to another player. Reload the page."]);
    assert.equal((playerApiGate(await write(OLA, ALEX.id, ALEX.id), "/api/player/check-in") as Response).status, 403);

    // The header of a real request: only a write is checked.
    const request = (method: string, headers: Record<string, string> = {}) => new Request(`${ORIGIN}/api/player/check-in`, { method, headers });
    assert.equal(writeClaim(request("GET")), undefined);
    assert.equal(writeClaim(request("HEAD")), undefined);
    assert.deepEqual(writeClaim(request("POST")), { claimedChild: undefined });
    assert.deepEqual(writeClaim(request("PUT", { "x-fxp-child": ` ${BEA.id} ` })), { claimedChild: BEA.id });
    assert.deepEqual(writeClaim(request("DELETE", { "x-fxp-child": "" })), { claimedChild: undefined });
  } finally { await s.proxy.dispose(); }
});

test("the handlers refuse a guardian themselves, not only the API boundary: group chats, the data export and the deletion request answer 403; the player is served", async () => {
  const s = await seeded();
  try {
    const guardian = contextOf(await s.resolve(PAT)).player, player = contextOf(await s.resolve(ALEX)).player;
    const headers = { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" };
    const call = (method: string, path: string) => new Request(`${ORIGIN}${path}`, { method, headers, body: method === "GET" ? undefined : "{}" });
    const deps = { database: s.database, enabled: true };
    const groups = [
      (user: SessionUser) => playerConversationsRoute(call("GET", "/api/player/messages/conversations"), deps, user),
      (user: SessionUser) => playerGroupRoute(call("GET", "/api/player/messages/groups/g1"), deps, user, "g1"),
      (user: SessionUser) => playerGroupRoute(call("POST", "/api/player/messages/groups/g1"), deps, user, "g1"),
      (user: SessionUser) => groupReadRoute(call("POST", "/api/player/messages/groups/g1/read"), deps, user, "g1", "player"),
      (user: SessionUser) => deleteMessageRoute(call("DELETE", "/api/player/messages/groups/g1/messages/m1"), deps, user, "g1", "m1", "player"),
    ];
    for (const handler of groups) {
      const refused = await handler(guardian);
      assert.deepEqual([refused.status, ((await refused.json()) as { error: string }).error], [403, "This is only available to the player."]);
      assert.notEqual((await handler(player)).status, 403, "the player is not refused");
    }
    const privacy = [
      (user: SessionUser) => exportRoute(call("GET", "/api/player/privacy/export"), { database: s.database }, user),
      (user: SessionUser) => deletionRequestRoute(call("POST", "/api/player/privacy/deletion"), { database: s.database }, user),
    ];
    for (const handler of privacy) {
      const refused = await handler(guardian);
      assert.deepEqual([refused.status, ((await refused.json()) as { error: string }).error], [403, "This is only available to the player."]);
      assert.equal((await handler(player)).status, 200, "the player is served");
    }
    assert.equal(await s.database.prepare("SELECT COUNT(*) n FROM deletion_requests WHERE account_id = ?").bind(ALEX.id).first<number>("n"), 1, "only the player's own request exists");
  } finally { await s.proxy.dispose(); }
});

test("the API gate: a guardian is served the child, refused with 403 without a usable child or on a player-only surface; a player and staff pass as before", async () => {
  const s = await seeded();
  try {
    const pat = await s.resolve(PAT), ola = await s.resolve(OLA), nil = await s.resolve(NIL), unlinked = await s.resolve(OLA, CAL.id), alex = await s.resolve(ALEX);
    const user = (gated: ReturnType<typeof playerApiGate>) => { assert.ok(gated && !(gated instanceof Response), "a user"); return gated as Exclude<typeof gated, Response | null>; };
    assert.equal(user(playerApiGate(pat, "/api/player/check-in")).id, ALEX.id);
    assert.equal(user(playerApiGate(alex, "/api/player/messages/groups/g1")).id, ALEX.id, "a player reaches their group chats");
    assert.equal(user(playerApiGate(alex, "/api/player/privacy/export")).id, ALEX.id, "and their data export");
    for (const portal of [ola, nil, unlinked]) {
      const refused = playerApiGate(portal, "/api/player/check-in");
      assert.ok(refused instanceof Response);
      assert.equal((refused as Response).status, 403);
    }
    assert.equal(((await (playerApiGate(ola, "/api/player/check-in") as Response).json()) as { error: string }).error, "Choose the child you are acting for first.");
    assert.equal(((await (playerApiGate(unlinked, "/api/player/check-in") as Response).json()) as { error: string }).error, "That child is not linked to your account.");
    for (const path of ["/api/player/messages/groups/g1", "/api/player/messages/groups/g1/read", "/api/player/messages/groups/g1/messages/m1", "/api/player/messages/conversations", "/api/player/privacy/export", "/api/player/privacy/deletion"]) {
      const refused = playerApiGate(pat, path);
      assert.ok(refused instanceof Response, path);
      assert.deepEqual([(refused as Response).status, ((await (refused as Response).json()) as { error: string }).error], [403, "This is only available to the player."], path);
    }
    // Not a player and not signed in: the route's own checks answer them (401 / 403), as before.
    assert.equal(playerApiGate({ kind: "signed_out" }, "/api/player/check-in"), null);
    assert.equal((playerApiGate({ kind: "other", user: account("admin-1", "Ada", "admin") }, "/api/player/check-in") as { role: string }).role, "admin");
  } finally { await s.proxy.dispose(); }
});

test("POST /api/parent/active-child: a linked child sets the HttpOnly cookie; an unlinked or unknown child, a cross-site call, a player and no session set nothing", async () => {
  const s = await seeded();
  try {
    const call = (user: Parameters<typeof activeChildRoute>[2], body: unknown, headers: Record<string, string> = { origin: ORIGIN }) =>
      activeChildRoute(new Request(`${ORIGIN}/api/parent/active-child`, { method: "POST", headers: { host: "localhost:3000", "content-type": "application/json", ...headers }, body: JSON.stringify(body) }), { database: s.database }, user);
    const ok = await call(OLA, { childId: BEA.id });
    assert.equal(ok.status, 200);
    const cookie = ok.headers.get("set-cookie")!;
    assert.match(cookie, new RegExp(`^${ACTIVE_CHILD_COOKIE}=${BEA.id};`));
    for (const flag of ["HttpOnly", "SameSite=Lax", "Path=/", "Max-Age="]) assert.ok(cookie.includes(flag), flag);
    assert.ok(!cookie.includes("Secure"), "http in a local run");
    // The cookie it sets is what the boundary reads on the next request.
    assert.equal(contextOf(await s.resolve(OLA, cookieValue(`other=1; ${cookie.split(";")[0]}`, ACTIVE_CHILD_COOKIE))).player.id, BEA.id);
    assert.match((await call(OLA, { childId: ALEX.id }, { origin: "https://portal.test", "x-forwarded-proto": "https" })).headers.get("set-cookie") ?? "", /^$/, "a cross-site call sets nothing");

    for (const [who, body, status] of [[OLA, { childId: CAL.id }, 404], [OLA, { childId: "no-such" }, 404], [PAT, { childId: BEA.id }, 404], [OLA, {}, 404], [OLA, { childId: 7 }, 404], [ALEX, { childId: BEA.id }, 403], [null, { childId: BEA.id }, 401]] as const) {
      const answer = await call(who, body);
      assert.equal(answer.status, status, JSON.stringify([who?.id, body]));
      assert.equal(answer.headers.get("set-cookie"), null, "no cookie");
    }
    assert.equal((await call(OLA, { childId: ALEX.id }, { origin: "https://evil.example" })).status, 403);
    assert.equal((await call({ ...OLA, status: "invited" } as never, { childId: ALEX.id })).status, 401);
  } finally { await s.proxy.dispose(); }
});

test("the player-only registry: every surface names its paths, a path is covered by its prefix, and every player route and group page goes through the boundary", () => {
  assert.deepEqual(Object.keys(PLAYER_ONLY_SURFACES).sort(), ["groupChats", "privacy"]);
  for (const [path, surface] of [
    ["/api/player/messages/groups/abc", "groupChats"], ["/api/player/messages/groups", "groupChats"], ["/api/player/messages/conversations", "groupChats"], ["/player/messages/groups/abc", "groupChats"],
    ["/api/player/privacy/deletion", "privacy"], ["/api/player/privacy/export", "privacy"],
  ] as const) assert.equal(playerOnlySurface(path), surface, path);
  for (const path of ["/api/player/messages", "/api/player/messages/read", "/player/messages/team", "/player/messages", "/api/player/check-in", "/api/player/messages/groups-nearby", "/player/home", "/settings"]) assert.equal(playerOnlySurface(path), null, path);

  // Every route under /api/player enters through the boundary (`playerApi`, or a gate that wraps `playerApiGate`), never a session of its own; a route under a player-only prefix is refused for a guardian by that gate.
  const files = (dir: string): string[] => readdirSync(dir).flatMap(name => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
  const routes = files("src/app/api/player").filter(path => path.endsWith("route.ts"));
  assert.ok(routes.length >= 40, `${routes.length} routes`);
  for (const route of routes) {
    const source = readFileSync(route, "utf8");
    assert.doesNotMatch(source, /getSession|sessionUser\(|session\(/, `${route} reads no session of its own`);
    if (route.endsWith("payment/upgrade/route.ts")) continue; // refuses every caller (issue #359): no session at all.
    assert.match(source, /playerApi\(|withOwnVideo\(|cvUser\(|playerApiGate\(/, `${route} goes through the portal boundary`);
  }
  // The pages under a player-only prefix pass their surface, so a guardian gets the not-found page.
  for (const page of files("src/app/(app)/player/messages/groups").filter(path => path.endsWith("page.tsx"))) assert.match(readFileSync(page, "utf8"), /playerForPage\(\{ surface: "groupChats" \}\)/, page);
});

test("the guardian's entry and banner: a picker for two or more children, the empty state with Sign out, and the banner with a switcher only for two or more", () => {
  const picker = renderToStaticMarkup(createElement(GuardianEntry, { parentName: "Ola Other", items: [{ id: ALEX.id, name: "Alex Player" }, { id: BEA.id, name: "Bea Player" }] }));
  assert.match(picker, /Choose the child you want to open the portal for/);
  assert.ok(picker.includes("Alex Player") && picker.includes("Bea Player"));
  assert.match(picker, /Sign out/);
  const empty = renderToStaticMarkup(createElement(GuardianEntry, { parentName: "Nil Nobody", items: [] }));
  assert.match(empty, /No player is linked to your login yet\. Contact the FUTXPERFORM team\./);
  assert.match(empty, /Sign out/);
  assert.doesNotMatch(empty, /Choose the child/);

  const one = renderToStaticMarkup(createElement(GuardianBanner, { line: guardianBannerLine("Alex Player"), choices: [{ id: ALEX.id, name: "Alex Player" }], activeId: ALEX.id, onSwitch: () => undefined }));
  assert.match(one, /Acting as Guardian for Alex Player/);
  assert.doesNotMatch(one, /Switch child/, "one child: no switcher");
  const two = renderToStaticMarkup(createElement(GuardianBanner, { line: guardianBannerLine("Alex Player"), choices: [{ id: ALEX.id, name: "Alex Player" }, { id: BEA.id, name: "Bea Player" }], activeId: ALEX.id, onSwitch: () => undefined }));
  assert.match(two, /Acting as Guardian for Alex Player/);
  assert.match(two, /Switch child/, "two children: the switcher");
});
