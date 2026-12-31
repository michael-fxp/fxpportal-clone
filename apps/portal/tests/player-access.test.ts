import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import test from "node:test";
import { buildNav } from "../src/lib/nav";
import { canOnboard, canUseCloserDashboard, effectiveHubs, validateHubs } from "../src/lib/hubs";
import { canDecide, canView, canViewApprovals, canViewReceipt } from "../src/lib/player-approvals";
import type { ApprovalViewer } from "../src/lib/player-approvals";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { GET as welcomeFile } from "../src/app/welcome/[file]/route";
import { POST as inviteUser } from "../src/app/api/users/route";
import { PATCH as patchUser } from "../src/app/api/users/[id]/route";
import { POST as resetPassword } from "../src/app/api/users/[id]/reset-password/route";
import { openPortalDb, carryOverPasswords } from "./portal-db";

/*
 * Role scoping for the player role (plan 0067, from the design of plan 0059): the real route handlers, a real session cookie from a local D1, no GHL call and no network.
 * The routes are found by scanning src/app/api, so a route added later is covered without anyone remembering to list it: unless it is one of the public ones below, a player must get 403.
 * A guard on global fetch fails the test if anything tries to leave the process.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "player-test-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const realFetch = globalThis.fetch, outbound: string[] = [];
test.before(() => { globalThis.fetch = (async (input: unknown) => { outbound.push(String(input)); throw new Error("Network is off in tests."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

/**
 * Routes that are open on purpose: sign-in itself, the health check, the GHL webhook and the player's own payment page (its one-time token is the credential). Everything else needs a session and a role.
 * Issue #478: /launch's three APIs are for signed-out players; their gate is the launch switch, same origin and the emailed code (tested in launch.test.ts).
 * Issue #164: the CV Generator's data and photo routes take no session; their credentials are the one-time token and the 5-minute signature, and only https://futxperform.com may call them (tested in cv-answers-api).
 */
const PUBLIC = [/^auth\//, /^health\//, /^pay\//, /^launch\//, /^webhooks\/ghl\/contact-sync\//, /^cv-generator\//];
/** The cron entries (the nightly sync, plan 0083 PR C; the payment jobs, plan 0108): no session at all, their only credential is the shared secret in x-fxp-cron, so anyone without it (a player included) gets 401. Tested in player-sync-api and payment-flow-cron. */
// Issue #344 (PR B): the Airwallex webhook has no session either; its only credential is the signature (AIRWALLEX_WEBHOOK_SECRET), so anyone without it gets 401 (503 with no secret). Tested in airwallex-webhook.
// Issue #795: the GHL workflow that reports an application; its only credential is REFERRAL_WEBHOOK_SECRET (401 without it, 503 with none set). Tested in referral-795.
// Issue #702: the Shortlist grandfathering run on demand takes the same x-fxp-cron secret (tested in shortlist-form-702).
const MACHINE = [/^players\/sync\/cron\//, /^payment-flow\/cron\//, /^webhooks\/airwallex\//, /^webhooks\/ghl\/referral-application\//, /^shortlist\/grandfather\//];
/** The routes a player may use besides sign-in: their own account's sign-in history on the Settings page (it lists the signed-in account's rows only, for every role) their own guardian (plan 0073, tested in player-guardian-api), their own video (plan 0076, tested in player-video-api) and their own CV (plan 0075, tested in player-cv-api) and their own terms and payment screen (plan 0108, tested in payment-flow-api) and their own Steps 1 to 5 tasks (plan 0108, tested in payment-flow-review-fixes) and their own contacts card's WhatsApp tap log (issue #181, tested in player-contacts) and their own stored Acceptance Letter (issue #225) and their own extra clips for a club feedback card (issue #230, tested in market) and their own opportunity requests (issue #231, tested in opportunity-requests) and their own message thread with the FXP team (issue #266, tested in messages) and their own privacy data export and deletion request (issue #279) and their own settle date (issue #297, tested in shortlist), their own check-in (issue #265, tested in checkins). */
const OWN_ACCOUNT = [/^player\/check-in\//, /^player\/letter\//, /^player\/market\//, /^player\/opportunities\//, /^sign-in-sessions\//, /^player\/payment\//, /^player\/guardian\//, /^player\/video/, /^player\/cv\//, /^player\/tasks\//, /^player\/invoice-details\//, /^player\/contacts\//, /^player\/invoices\//, /^player\/membership\//, /^player\/messages\//, /^player\/privacy\//, /^player\/window\//, /^player\/settle-date\//, /^notifications\//,
  // Issue #375: the live-messages socket ticket is for players and staff alike; a player gets only their own rooms (their thread, their groups, their inbox): tested in group-messages.
  /^chat\/socket\//,
  // Issue #533: the live badge's count is the signed-in account's own (a player's unread messages only): tested in inbox-live-533.
  /^chat\/unread\//,
  // Issue #536: every signed-in role on the 10 PRD #535 pages (four are player pages) reports its page load's web-vitals; the row holds no user id: tested in web-vitals.
  /^web-vitals\//,
  // Issue #702: the player's own Shortlist form (their account's contact only; 404 with shortlist_v1 off): tested in shortlist-form-702.
  /^player\/shortlist\//,
  // Issue #906: the player's own profile photo (the account is the session's): tested in player-photo-906. Its address, player-photos/, is refused for another player like every other route.
  /^player\/photo\//,
  // Issue #761: the signed-in person closes the welcome video for their own account only; the request names no record: tested in welcome-video-761.
  /^player\/welcome-video\/close\//];
const METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const;

async function withBindings<T>(env: { DB: D1Database; PORTAL_FILES: R2Bucket }, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
function request(path: string, { method = "GET", body, cookie = "" }: { method?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = { host: "portal.test", origin: ORIGIN };
  if (cookie) headers.cookie = cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });

/** Every API route file under src/app/api: its path (with [params] filled in) and the HTTP methods it exports. */
async function apiRoutes() {
  const root = resolve("src/app/api"), found: { path: string; methods: (typeof METHODS)[number][]; handlers: Record<string, (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>>; key: string }[] = [];
  const walk = async (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) { await walk(full); continue; }
      if (name !== "route.ts") continue;
      const key = relative(root, dir).replaceAll("\\", "/") + "/";
      const handlers = await import(full) as Record<string, never>;
      const methods = METHODS.filter(method => typeof handlers[method] === "function");
      found.push({ key, path: "/api/" + key.replace(/\[[^\]]+\]/g, "s1").replace(/\/$/, ""), methods: [...methods], handlers });
    }
  };
  await walk(root);
  return found;
}

test("a player gets 403 from every API route that is not public, whatever the method; signed out gets 401 or 403; the scan finds the routes this plan added", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const player = await signedIn(database, "player-a", "player");
      const routes = (await apiRoutes()).filter(route => ![...PUBLIC, ...OWN_ACCOUNT, ...MACHINE].some(pattern => pattern.test(route.key)));
      const keys = routes.map(route => route.key);
      for (const added of ["approvals/[id]/payment-link/", "closers/players/[id]/payment-link/", "onboarding/", "approvals/", "users/[id]/invitation/", "players/", "players/[id]/", "videos/", "videos/editing/", "videos/[id]/review/", "videos/[id]/assign/", "videos/[id]/check/", "videos/[id]/start/", "videos/[id]/final/", "players/sync/"]) assert.ok(keys.includes(added), `${added} is scanned`);
      assert.ok(routes.length >= 25, `all the routes are scanned (${routes.length})`);
      for (const route of routes) {
        assert.ok(route.methods.length > 0, `${route.key} exports a method`);
        for (const method of route.methods) {
          const idParams = Object.fromEntries([...route.key.matchAll(/\[(\w+)\]/g)].map(match => [match[1], "s1"]));
          const body = method === "GET" ? undefined : { action: "resend", decision: "reject", reason: "no", version: 1 };
          const call = (cookie: string) => route.handlers[method](
            route.key === "onboarding/" && method === "POST"
              ? new Request(`${ORIGIN}${route.path}`, { method, headers: { host: "portal.test", origin: ORIGIN, cookie, "content-type": "multipart/form-data; boundary=x", "content-length": "5" }, body: "--x--" })
              : request(route.path, { method, cookie, body }),
            { params: Promise.resolve(idParams) });
          // Issue #307: a stored Welcome Pack version answers 404 to anyone but an admin, like the staging credentials. Issue #329: the GHL sync switch is 404 off staging (this run is local).
          const hidden = route.key === "onboarding/player-credentials/" || route.key === "welcome-pack/[id]/" || route.key === "settings/ghl-sync/";
          assert.equal((await call(player)).status, hidden ? 404 : 403, `player: ${method} ${route.path}`);
          assert.ok((hidden ? [404] : [401, 403]).includes((await call("")).status), `signed out: ${method} ${route.path}`);
        }
      }
      // The own-account route works for a player and shows only that account's rows.
      const history = await (await import("../src/app/api/sign-in-sessions/route")).GET(request("/api/sign-in-sessions", { cookie: player }));
      assert.equal(history.status, 200);
      assert.deepEqual(outbound, [], "nothing left the process");
    });
  } finally { await proxy.dispose(); }
});

test("the page rules refuse a player: no Approvals, Onboarding, Players, Closer Dashboard or receipts, no decision; the role has no hubs and sees only My profile and Settings (plan 0073; issue #143: Home has no item)", () => {
  const player: ApprovalViewer = { id: "p", email: "p@example.test", name: "P", role: "player", status: "active", mustChangePassword: false, hubs: [], isPlayerApprover: false };
  assert.equal(canView(player), false); assert.equal(canViewApprovals(player), false); assert.equal(canDecide({ ...player, isPlayerApprover: true }), false); assert.equal(canViewReceipt(player), false);
  assert.equal(canOnboard("player"), false); assert.equal(canUseCloserDashboard("player"), false);
  assert.deepEqual(effectiveHubs("player", ["closers", "recruitment"]), []);
  assert.deepEqual(validateHubs("player", ["recruitment"]), []);
  assert.deepEqual(buildNav({ role: "player", hubs: [] }).flatMap(group => group.items.map(item => item.label)), ["My profile", "Settings"]);
  assert.deepEqual(buildNav({ role: "player", hubs: [] }).flatMap(group => group.items.map(item => item.href)), ["/player/profile", "/settings"]);
});

test("the player role is never assigned by hand: invite and role change refuse it, a player's default password is not reset", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const admin = await signedIn(database, "admin-a", "admin");
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('staff-a','Sam','staff-a@example.test','staff','active',1,0)").run();
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES ('pl','Pia','pia@example.test','player','invited',0,NULL,1)").run();
      assert.equal((await inviteUser(request("/api/users", { method: "POST", cookie: admin, body: { email: "x@example.test", name: "X", role: "player" } }))).status, 400);
      assert.equal((await patchUser(request("/api/users/staff-a", { method: "PATCH", cookie: admin, body: { role: "player" } }), params("staff-a"))).status, 400);
      assert.equal((await database.prepare("SELECT role FROM account WHERE id='staff-a'").first<{ role: string }>())?.role, "staff");
      assert.equal((await resetPassword(request("/api/users/pl/reset-password", { method: "POST", cookie: admin }), params("pl"))).status, 409);
      assert.equal((await database.prepare("SELECT password_hash FROM account WHERE id='pl'").first<{ password_hash: string | null }>())?.password_hash, null);
      assert.equal((await resetPassword(request("/api/users/staff-a/reset-password", { method: "POST", cookie: admin }), params("staff-a"))).status, 200, "staff are unchanged");
    });
  } finally { await proxy.dispose(); }
});

test("the Welcome PDF route is public like /pay and /accept-invite: a signed-in player, a signed-in admin and nobody all get the same answer, and a receipt in the same bucket stays unreachable", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const id = "0123456789abcdef0123456789abcdef";
      await files.put(`welcome/${id}.pdf`, new TextEncoder().encode("%PDF-1.7"), { httpMetadata: { contentType: "application/pdf" } });
      await files.put("submissions/s1/abc.png", new Uint8Array([1]), { httpMetadata: { contentType: "image/png" } });
      const player = await signedIn(database, "player-a", "player"), admin = await signedIn(database, "admin-a", "admin");
      const ask = (file: string, cookie: string) => welcomeFile(request(`/welcome/${file}`, { cookie }), { params: Promise.resolve({ file }) });
      for (const cookie of [player, admin, ""]) { assert.equal((await ask(`${id}.pdf`, cookie)).status, 200); assert.equal((await ask("abc.png", cookie)).status, 404); }
    });
  } finally { await proxy.dispose(); }
});

test("CV Review (plan 0075) is for admins and, since issue #274, Creatives staff: anyone else is redirected to /forbidden before anything is read; the sidebar item follows", () => {
  const rule = 'await staffPage("cv.review");';
  for (const [file, read] of [["src/app/(app)/cv-review/page.tsx", "listCvQueue("], ["src/app/(app)/cv-review/[id]/page.tsx", "loadReview("]] as const) {
    const page = readFileSync(resolve(file), "utf8");
    assert.ok(page.includes(rule), file); assert.ok(page.indexOf(rule, page.indexOf("export default")) < page.indexOf(read, page.indexOf("export default")), `${file}: the check runs first`);
    if (page.includes("generateMetadata")) assert.match(page, /generateMetadata[^\n]*\n  if \(!can\(await sectionUser\(\), "cv\.review"\)\) return \{\};/, `${file}: the title reads nothing for anyone refused`);
  }
  const labels = (role: string, hubs: string[]) => buildNav({ role, hubs }).flatMap(group => group.items.map(item => item.label));
  assert.ok(labels("admin", []).includes("CV Review"));
  assert.ok(labels("staff", ["creatives"]).includes("CV Review"), "issue #274: Creatives staff");
  assert.ok(!labels("staff", ["recruitment", "highlight_editors", "administration"]).includes("CV Review"), "staff without Creatives");
  for (const role of ["closer", "player"]) assert.ok(!labels(role, ["recruitment", "creatives"]).includes("CV Review"), role);
});

test("Player Detail (plan 0068): admins, and since issue #274 Recruitment or Creatives staff (their cards only); anyone else is redirected to /forbidden before anything is loaded", () => {
  const list = readFileSync(resolve("src/app/(app)/players/page.tsx"), "utf8"), detail = readFileSync(resolve("src/app/(app)/players/[id]/page.tsx"), "utf8");
  assert.ok(list.includes('await staffPage("players.list");'), "the list page stays admin-only");
  const rule = 'await staffPage("players.detail");';
  assert.ok(detail.includes(rule), "the detail page uses players.detail");
  const page = detail.indexOf("export default");
  assert.ok(detail.indexOf(rule, page) < detail.indexOf("loadDetail(", page), "the check runs before GHL or D1 is read");
  assert.match(detail, /generateMetadata[^\n]*\n  if \(!can\(await sectionUser\(\), "players\.detail"\)\) return \{\};/, "the title reads nothing for anyone refused");
  assert.match(detail, /if \(!detail\) notFound\(\);/, "an unknown ID is the not-found page");
  assert.ok(detail.indexOf("if (!full) return") < detail.indexOf("<PlayerDetail "), "staff never get the full Player Detail");
});
