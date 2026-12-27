import assert from "node:assert/strict";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { ThemeProvider } from "@fxp/design-system";
import { PUT as savePayment } from "../src/app/api/settings/payment/route";
import { PUT as saveVideo } from "../src/app/api/settings/opportunity-video/route";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { SettingsView } from "../src/components/settings-view";
import { OPPORTUNITY_CHECKS, OPPORTUNITY_VIDEO_MISSING_ERROR, OPPORTUNITY_VIDEO_SETTING, OPPORTUNITY_VIDEO_URL_ERROR, opportunityVideoUrl } from "../src/lib/opportunity-guide";
import { MISMATCH_NOTICE } from "../src/lib/opportunities";
import { createAccountAuth } from "../src/server/account-auth";
import { managesOpportunityVideo, opportunityVideoRoute, readOpportunityVideo } from "../src/server/opportunity-video";
import { staticVideoFile } from "../src/server/opportunity-video-runtime";
import { hashPassword } from "../src/server/password";
import { TEST_SECRET, carryOverPasswords, openPortalDb } from "./portal-db";

/* Issue #825: the guidance above the opportunities, its optional video, and the admin-only link (real route handlers, real sessions, a local D1). */
// tsx compiles the design-system sources with the classic JSX runtime, which looks up a global React.
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", PUBLIC = "https://public.portal.test", LOCAL = "http://localhost:3000", PASSWORD = "opportunity-video-1", CONTEXT = Symbol.for("__cloudflare-context__");
const VIDEO = "https://media.example.test/request-an-opportunity.mp4";

/** The deployed static files as the ASSETS binding answers them: a route of the portal is a 404 here. */
const FILES: Record<string, string> = { "/media/opportunity.mp4": "video/mp4", "/media/not-a-video.mp4": "text/html" };
let asked: string[] = [];
const ASSETS = { fetch: async (url: string, init: RequestInit) => {
  asked.push(`${init.method} ${url}`);
  const type = FILES[new URL(url).pathname];
  return type ? new Response(null, { headers: { "content-type": type } }) : new Response(null, { status: 404 });
} };

async function withPortal(run: (database: D1Database) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, ASSETS, APP_URL: LOCAL, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { await run(database); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}
async function signedIn(database: D1Database, id: string, role: string, reviewer = false) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password,is_funds_reviewer) VALUES (?,?,?,?,'active',1,?,0,0,?)")
    .bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD), reviewer ? 1 : 0).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }) }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
const put = (path: string, cookie: string, body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}${path}`, { method: "PUT", headers: { host: "portal.test", origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const change = (cookie: string, body: unknown, origin?: string) => saveVideo(put("/api/settings/opportunity-video", cookie, body, origin));

test("AC6: a link is taken only when it names a video file over https or on the portal", () => {
  for (const url of [VIDEO, "https://media.example.test/a/Guide.WEBM?token=1#t=2", "/media/opportunity.mp4", `  ${VIDEO}  `]) assert.equal(opportunityVideoUrl(url), url.trim(), url);
  for (const url of [
    "", "   ", null, undefined, "not a link", "http://media.example.test/a.mp4", "https://media.example.test/page", "https://media.example.test/page.html?file=a.mp4", "https://media.example.test/page#a.mp4",
    "https://www.youtube.com/watch?v=abc", "https://youtu.be/a.mp4", "https://player.vimeo.com/video/1", "https://drive.google.com/file/d/1/view", "https://user:pass@media.example.test/a.mp4",
    "//media.example.test/a.mp4", "/\\media.example.test/a.mp4", "javascript:alert(1)//a.mp4", "data:video/mp4;base64,AA.mp4", "/media/guide.pdf", `https://media.example.test/${"a".repeat(500)}.mp4`,
  ]) assert.equal(opportunityVideoUrl(url), null, String(url));
});

test("AC4: only an admin changes the link; every other role, a signed-out visitor and another origin are refused and store nothing", async () => {
  await withPortal(async database => {
    assert.deepEqual(await readOpportunityVideo(database), { url: null, since: null, byName: null });
    assert.equal((await change("", { url: VIDEO })).status, 401);
    // `sessionUser` sees no session for a parent or a partner, so they are refused as signed out.
    for (const [role, status] of [["player", 403], ["closer", 403], ["staff", 403], ["parent", 401], ["partner", 401]] as const) assert.equal((await change(await signedIn(database, `x-${role}`, role), { url: VIDEO })).status, status, role);
    const admin = await signedIn(database, "ana", "admin");
    assert.equal((await change(admin, { url: VIDEO }, "https://evil.test")).status, 403);
    for (const body of [null, {}, { url: 1 }, { url: null }, { url: VIDEO, more: 1 }]) assert.equal((await change(admin, body)).status, 400);
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM portal_settings WHERE key = ?").bind(OPPORTUNITY_VIDEO_SETTING).first("n"), 0, "nothing was stored");

    const saved = await change(admin, { url: ` ${VIDEO} ` });
    assert.equal(saved.status, 200);
    const { video } = await saved.json() as { video: { url: string; byName: string } };
    assert.equal(video.url, VIDEO); assert.equal(video.byName, "ana");
    assert.equal((await readOpportunityVideo(database)).url, VIDEO);

    // AC6: a refused link says why and leaves the saved one.
    const refused = await change(admin, { url: "https://www.youtube.com/watch?v=abc" });
    assert.equal(refused.status, 400); assert.equal((await refused.json() as { error: string }).error, `${OPPORTUNITY_VIDEO_URL_ERROR} The saved link is unchanged.`);
    assert.equal((await readOpportunityVideo(database)).url, VIDEO);

    // The payment settings route, which funds reviewers use for the other video links, does not know this one.
    const reviewer = await signedIn(database, "rey", "admin", true);
    await savePayment(put("/api/settings/payment", reviewer, { opportunityVideoUrl: "", opportunity_video_url: "" }));
    assert.equal((await readOpportunityVideo(database)).url, VIDEO);

    assert.equal((await change(admin, { url: "" })).status, 200);
    assert.equal((await readOpportunityVideo(database)).url, null, "an empty link removes the video");
    assert.deepEqual((await database.prepare("SELECT action FROM audit_events WHERE action LIKE 'opportunity_video.%' ORDER BY rowid").all<{ action: string }>()).results.map(row => row.action), ["opportunity_video.set", "opportunity_video.removed"]);
  });
  const admin = { role: "admin" as const, status: "active" };
  assert.equal(managesOpportunityVideo(admin), true);
  assert.equal(managesOpportunityVideo({ ...admin, mustChangePassword: true }), false, "not before the default password is changed");
  assert.equal(managesOpportunityVideo({ ...admin, status: "disabled" }), false);
});

test("risk review 1: a portal path or address that is not a static video file, also one that redirects, is refused and leaves the working link", async () => {
  await withPortal(async database => {
    const admin = await signedIn(database, "ana", "admin"), saved = async () => (await readOpportunityVideo(database)).url;
    assert.equal((await change(admin, { url: "/media/opportunity.mp4" })).status, 200);
    asked = [];
    for (const url of ["/verify825-missing.webm", "/r/guide.mp4", "/media/../r/guide.mp4", "/media/not-a-video.mp4", `${ORIGIN}/r/guide.mp4`, `${ORIGIN.toUpperCase().replace("HTTPS", "https")}/missing.mp4`]) {
      const refused = await change(admin, { url });
      assert.equal(refused.status, 400, url); assert.equal((await refused.json() as { error: string }).error, `${OPPORTUNITY_VIDEO_MISSING_ERROR} The saved link is unchanged.`);
      assert.equal(await saved(), "/media/opportunity.mp4", url);
    }
    assert.deepEqual(asked.slice(1, 3), [`HEAD ${ORIGIN}/r/guide.mp4`, `HEAD ${ORIGIN}/r/guide.mp4`], "the address the browser would open is the one checked");
    assert.equal((await change(admin, { url: `${ORIGIN}/media/opportunity.mp4?v=2` })).status, 200);
    assert.equal(await saved(), "/media/opportunity.mp4?v=2", "a link with the portal's own address is stored as a path");
    // An outside link is not fetched by the server.
    asked = []; assert.equal((await change(admin, { url: VIDEO })).status, 200); assert.deepEqual(asked, []);
  });
});

test("risk review 2: behind the production proxy the portal's public address counts as the portal, and without the binding no path is taken", async () => {
  const user = { id: "ana", role: "admin" as const, status: "active" }, seen: string[] = [];
  const answer = await opportunityVideoRoute(put("/api/settings/opportunity-video", "", { url: `${PUBLIC}/r/guide.mp4` }), {
    database: async () => { throw new Error("nothing is stored"); }, staticVideo: async path => { seen.push(path); return false; }, portalAddress: () => PUBLIC }, user);
  assert.equal(answer.status, 400); assert.deepEqual(seen, ["/r/guide.mp4"]);
  await withPortal(async () => {
    assert.equal(await staticVideoFile("/media/opportunity.mp4", ORIGIN), true);
    const context = (globalThis as unknown as Record<symbol, { env: Record<string, unknown> }>)[CONTEXT];
    delete context.env.ASSETS; assert.equal(await staticVideoFile("/media/opportunity.mp4", ORIGIN), false);
  });
});

test("AC2: a stored link the page cannot play is no video", async () => {
  await withPortal(async database => {
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (?,'https://media.example.test/page','2026-12-27T00:00:00Z','x')").bind(OPPORTUNITY_VIDEO_SETTING).run();
    assert.equal((await readOpportunityVideo(database)).url, null);
  });
});

const card = { id: "o1", title: "Sweden", detail: "Striker", chips: [], facts: [], salary: null, fits: true, strong: false, matched: false, request: null, levelBlock: null };
const page = (props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never },
  createElement(PlayerOpportunitiesView, { data: { fits: [card], all: [card], requested: [], pause: { paused: false, reason: null }, lock: { locked: false }, settle: null } as never, ...props })));

test("AC1, AC2, AC3, AC5: the guidance is above the opportunities with every check; the video shows only with a link; the request button is open either way", () => {
  assert.deepEqual(OPPORTUNITY_CHECKS.map(check => check.label), ["Level", "Position", "Country", "Passport or visa", "Dates"]);
  for (const videoUrl of [null, VIDEO]) {
    const html = page({ videoUrl }), guide = html.indexOf("ds-opportunity-guide");
    assert.ok(guide > 0 && guide < html.indexOf("ds-opportunity-list"), "above the list");
    for (const { label, text } of OPPORTUNITY_CHECKS) assert.ok(html.includes(`<dt>${label}</dt><dd>${text}</dd>`), label);
    assert.equal(html.split(MISMATCH_NOTICE).length, 2, "the mismatch line shows once");
    assert.match(MISMATCH_NOTICE, /Repeated mismatches pause your requests/);
    assert.equal(html.includes(`aria-label="Play video: How to request an opportunity"`), videoUrl !== null);
    assert.ok(!html.includes("<video") && !html.includes("media.example.test"), "risk review 2: nothing for the browser to load before Play");
    assert.match(html, /<button type="button" class="ds-opportunity-action">(?:(?!<\/button>).)*Request this opportunity/, "not disabled, watched or not");
  }
  assert.ok(page({ initialTab: "all" }).includes("ds-opportunity-guide"));
  const requested = page({ initialTab: "requested", videoUrl: VIDEO });
  assert.ok(!requested.includes("ds-opportunity-guide") && !requested.includes("<video"), "nothing to request on this tab");
  assert.ok(requested.includes(MISMATCH_NOTICE));
});

test("risk review 2: the locked preview has no video, even if it were given one", () => {
  const html = page({ videoUrl: VIDEO, preview: { requestedLocked: "Locked" } });
  assert.ok(html.includes("ds-opportunity-guide")); assert.ok(!html.includes("<video") && !html.includes("Play video") && !html.includes("media.example.test"));
});

test("Settings shows the card to an admin only, with whether a link is set", () => {
  const view = (opportunityVideo: { url: string | null; since: string | null; byName: string | null } | null) => renderToStaticMarkup(createElement(ThemeProvider, { initialPreference: "dark" },
    createElement(SettingsView, { sound: null, payment: null, approver: false, packs: null, ghlSync: null, opportunityVideo, initialOpen: ["opportunity-video"] })));
  const none = view({ url: null, since: null, byName: null });
  assert.match(none, /Opportunity video/); assert.match(none, /NOT SET/); assert.doesNotMatch(none, /<video/);
  assert.match(view({ url: VIDEO, since: "2026-12-27T09:00:00Z", byName: "Ana" }), /<video[\s\S]*Changed .* by Ana\./);
  assert.doesNotMatch(view(null), /Opportunity video/);
});
