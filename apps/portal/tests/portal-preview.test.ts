import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { portalPreviewBodies } from "../src/components/portal-preview";
import { PAY_HREF, SECURE_LABEL } from "../src/components/unpaid-home";
import { PREVIEW_AREAS, PREVIEW_BANNER, PREVIEW_PAY_HREF, SAMPLE_FEEDBACK_LOCKED, SAMPLE_INVOICES_LOCKED, SAMPLE_REQUESTED_LOCKED, portalPreviews } from "../src/lib/portal-preview";
import type { PreviewAreaId, PreviewOffer } from "../src/lib/portal-preview";
import { SAMPLE_ID_PREFIX, previewSample } from "../src/lib/portal-preview-sample";
import { homeRedirect, paymentGateSteps } from "../src/lib/player-wizard";
import { membershipUpgradeRoute } from "../src/server/membership";
import { fitContext, playerRequestRoute } from "../src/server/opportunity-requests";
import { playerIsLive } from "../src/server/player-stage";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { unpaidHome } from "../src/server/unpaid-home";
import type { UnpaidHome } from "../src/server/unpaid-home";
import { openPortalDb } from "./portal-db";

/*
 * Issue #272: the portal preview for unpaid players (owner decision 25 Nov 2026; Senior Developer decisions 27 Nov). Five areas behind the payment gate, each the paid view in
 * the preview frame: own values from the unpaid Home, everything else from the fictional sample module, marked "Sample" or blurred; no form, no fetch, one gold button.
 */
Object.assign(globalThis, { React });

const NOW_MS = Date.parse("2026-11-27T09:00:00Z");
const HOME: UnpaidHome = {
  welcomeVideo: null, countdown: { rule: 1, text: "35 days until the January window closes in Sweden.", date: { label: "Closes", on: "2027-01-31", about: false, window: "Winter" } },
  cv: { name: "Sam Player", position: "Central Midfielder", nationality: "Canada", level: "Semi Pro" },
  opportunities: [{ id: "o1", country: "Sweden", level: "Semi Pro", position: "CM", kind: "Trial", month: "November 2026" }, { id: "o2", country: "Norway", level: "Semi Pro", position: "CM", kind: "Trial", month: "November 2026" }],
  results: [{ id: "real-result", label: "Real Result Label", country: "Iceland", level: "Entry Pro", outcome: "Signed", month: "September 2026" }],
  spotHeld: null, marketLine: "Your market: Scandinavia and Central Europe", daysToWindow: { days: 65, label: "Days until the January window closes" }, program: "One Window",
  own: { positionCode: "CM", nationalityCode: "CA", passport: { region: "Non-EU", countries: [{ code: "CA", name: "Canada" }] } },
};
const OFFER: PreviewOffer = { packageLabel: "One Window", windows: "January 2027", price: "€1,850" };
const previews = () => portalPreviews(HOME, OFFER, PREVIEW_PAY_HREF, { zone: "UTC", nowMs: NOW_MS });
const render = (area: PreviewAreaId) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, portalPreviewBodies(previews())[area]));
const AREAS = PREVIEW_AREAS.map(area => area.id);

/** The page without the inert paid view: the frame's own controls and the pay button. The view ends where the pay button starts. */
function outsideView(html: string) {
  const start = html.indexOf('class="ds-preview-frame__inert" inert=""'), end = html.indexOf('class="ds-primary-action"');
  assert.ok(start > 0 && end > start, "the inert view, then the pay button");
  return { outside: html.slice(0, start) + html.slice(end), inside: html.slice(start, end) };
}

test("own values first: name, position, nationality, level, regions, days to the window, the matched count, the program and the offer price", () => {
  const view = previews();
  assert.equal(view.home.name, "SAM");
  assert.deepEqual(view.home.window, HOME.daysToWindow);
  assert.equal(view.home.opportunities, 2, "the unpaid Home's matched count");
  assert.deepEqual(view.me.position, { code: "CM", name: "Central Midfielder" });
  assert.deepEqual(view.me.nationality, { name: "Canada", code: "CA" });
  assert.deepEqual(view.me.target, { level: "Semi Pro", regions: ["Scandinavia and Central Europe"] });
  assert.deepEqual(view.me.passport, HOME.own!.passport);
  assert.equal(view.membership.name, "Sam Player");
  assert.deepEqual(view.membership.program, { label: "One Window", window1: "January 2027", window2: null });
  assert.equal(view.membership.investment.label, "€1,850", "the real offer price");
  assert.ok(view.membership.upgrade, "a One Window offer shows the upgrade (sample)");
  assert.equal(portalPreviews(HOME, { ...OFFER, packageLabel: "Two Window" }, PREVIEW_PAY_HREF, { zone: "UTC", nowMs: NOW_MS }).membership.upgrade, null);
  // Each opportunity card names the player's own position; the rest of the card is sample.
  assert.ok(view.opportunities.fits.every(card => card.detail.startsWith("Central Midfielder · ")));
  // The unpaid Home's real results are not used in the preview: the network result is the sample's.
  assert.equal(view.home.result?.id, "sample-result-1");
});

test("each area renders its paid view inside the frame: the banner, the switcher with the current area, Back to Home and the pay button", () => {
  for (const area of AREAS) {
    const html = render(area);
    assert.ok(html.includes(PREVIEW_BANNER), `${area}: the banner`);
    assert.ok(html.includes('class="ds-preview-frame__inert" inert=""'), `${area}: the paid view is inert`);
    assert.equal(html.match(/class="ds-preview-frame__area"/g)?.length, 5, `${area}: the 5 areas`);
    assert.match(html, new RegExp(`href="/player/home\\?preview=${area}" aria-current="page"`), `${area}: the current area`);
    assert.ok(html.includes('href="/player/home"') && html.includes("Back to Home"), `${area}: the way back`);
  }
  // The reused views, by their own markup.
  assert.ok(render("home").includes('class="ds-home"') && render("home").includes("ds-status-card"));
  assert.ok(render("market").includes('class="ds-market"'));
  assert.ok(render("opportunities").includes('class="ds-opportunities"'));
  assert.ok(render("me").includes("How clubs see you"));
  assert.ok(render("membership").includes("membership-page") && render("membership").includes("ds-member-card"));
});

test("sample blocks carry the Sample tag or sit blurred: Market feedback, the Requested list and the invoices are blurred", () => {
  const tags = (html: string) => html.match(/class="ds-sample-badge">Sample</g)?.length ?? 0;
  assert.equal(tags(render("home")), 3, "status, one thing today and the network result");
  assert.equal(tags(render("market")), 2, "the stage with its timeline, and the markets");
  assert.equal(tags(render("opportunities")), 1, "the list of roles");
  assert.equal(tags(render("membership")), 1, "the upgrade");
  assert.equal(tags(render("me")), 0, "the card is the player's own values");
  const blurred = (html: string, message: string, inside: string) => {
    const at = html.indexOf('class="ds-blurred-preview__blur" aria-hidden="true" inert=""');
    assert.ok(at > 0 && html.indexOf(inside, at) > at && html.includes(message), message);
  };
  blurred(render("market"), SAMPLE_FEEDBACK_LOCKED, "The coach liked your pressing");
  blurred(render("opportunities"), SAMPLE_REQUESTED_LOCKED, "Norway · Second tier");
  blurred(render("membership"), SAMPLE_INVOICES_LOCKED, "Invoice FXP-SAMPLE-001");
  // The sample feedback text only appears inside the blur.
  const market = render("market");
  assert.ok(market.indexOf("The coach liked") > market.indexOf("ds-blurred-preview__blur"));
});

test("no paid action: no form, no enabled control outside the frame's links and Secure my spot, no fetch; every link stays off paid pages and APIs", () => {
  const calls: unknown[] = [], real = globalThis.fetch;
  globalThis.fetch = (async (...args: unknown[]) => { calls.push(args); throw new Error("no fetch in the preview"); }) as typeof fetch;
  try {
    for (const area of AREAS) {
      const html = render(area), { outside, inside } = outsideView(html);
      assert.ok(!/<form[\s>]/.test(html), `${area}: no form`);
      assert.ok(!/<(button|input|select|textarea)[\s>]/.test(outside), `${area}: no control outside the inert view`);
      const links = [...outside.matchAll(/<a [^>]*href="([^"]*)"/g)].map(match => match[1]);
      assert.deepEqual(links, ["/player/home", ...PREVIEW_AREAS.map(item => item.href), PAY_HREF], `${area}: the back link, the switcher and the pay button`);
      // Inside the view (inert): no link to an API, the agreement or a paid page.
      for (const [, href] of inside.matchAll(/<a [^>]*href="([^"]*)"/g)) assert.ok(href === PAY_HREF, `${area}: ${href} points at the payment step`);
      assert.ok(!/Send request|meet the requirements|Interested/.test(inside), `${area}: no request step`);
    }
  } finally { globalThis.fetch = real; }
  assert.equal(calls.length, 0);
  assert.equal(PREVIEW_PAY_HREF, PAY_HREF, "the preview's payment link is the unpaid Home's");
});

test("one gold primary per screen: Secure my spot; the paid views' own actions show locked or secondary", () => {
  for (const area of AREAS) {
    const html = render(area);
    const gold = [...html.matchAll(/<(a|button)\b[^>]*class="[^"]*\b(btn-primary|ds-opportunity-action)\b[^"]*"[^>]*>/g)].map(match => match[0]).filter(tag => !/\sdisabled=""/.test(tag));
    assert.equal(gold.length, 1, `${area}: one solid-gold button`);
    assert.ok(gold[0]!.includes(`href="${PAY_HREF}"`), `${area}: it is the pay button`);
    assert.ok(html.slice(html.indexOf(gold[0]!)).includes(SECURE_LABEL));
  }
  assert.match(render("membership"), /class="btn btn-secondary" disabled=""[^>]*>.*Request the upgrade/, "the upgrade is a locked secondary button");
  assert.match(render("opportunities"), /class="ds-opportunity-action" disabled="">.*Request this opportunity/, "Request is locked");
  assert.match(render("me"), /disabled="" aria-describedby="club-card-cv-reason">.*Download CV/, "Download CV is locked");
});

test("the sample module is fictional: every id is sample-, none looks like a real row, no D1 and no server import beyond types", () => {
  const sample = previewSample(PAY_HREF);
  const ids = [sample.home.result!.id, ...sample.market.markets.map(row => row.id), ...sample.market.feedback.map(row => row.id),
    ...sample.opportunities.all.map(row => row.id), ...sample.opportunities.requested.map(row => row.id), ...sample.membership.invoices.map(row => row.paymentId)];
  assert.ok(ids.length >= 12);
  for (const id of ids) {
    assert.ok(id.startsWith(SAMPLE_ID_PREFIX), id);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(id) && !/^seed-/.test(id), `${id} is not a row id`);
  }
  for (const href of [sample.home.oneThing.action.href, ...sample.market.feedback.flatMap(row => row.action?.href ?? []), ...sample.membership.invoices.map(row => row.href)]) assert.equal(href, PAY_HREF);
  for (const file of ["../src/lib/portal-preview-sample.ts", "../src/lib/portal-preview.ts", "../src/components/portal-preview.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.ok(!/\.prepare\(|\bdb\(\)|D1Database|fetch\(/.test(source), `${file}: no read`);
    for (const line of source.split("\n").filter(item => item.includes('from "@/server/'))) assert.match(line, /^import type /, `${file}: types only from the server`);
  }
});

test("no other player's data: building the unpaid Home and the five previews reads only the unpaid Home's tables", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    await run(seedSettingsSql("2026-11-20T00:00:00Z"));
    await run(seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: "2026-11-20T00:00:00Z", offerExpiresOn: "2026-11-30" }));
    const statements: string[] = [];
    const spy = new Proxy(database, { get: (target, key) => key === "prepare" ? (sql: string) => { statements.push(sql); return target.prepare(sql); } : Reflect.get(target, key).bind?.(target) ?? Reflect.get(target, key) });
    const home = await unpaidHome({ database: spy, zone: "UTC", now: () => NOW_MS }, { id: "seed-pay-awaiting_payment", name: "Pay awaiting" }, { positions: ["CM"], passports: [], passportRegion: "" });
    const before = statements.length;
    portalPreviewBodies(portalPreviews(home, OFFER, PREVIEW_PAY_HREF, { zone: "UTC", nowMs: NOW_MS }));
    assert.equal(statements.length, before, "the previews read nothing");
    const tables = new Set(statements.flatMap(sql => [...sql.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]+)/gi)].map(match => match[1]!.toLowerCase())));
    // Issue #362: plan_pathway is the player's own plan's pathway (Your pathway card), read by the plan's id.
    // Issue #761: welcome_video_closures is read by the signed-in account's own id (the welcome video card).
    // Issue #635: the tier reads the player's own contact copy (the GHL level, before the plan's), found by this account's link or submission.
    const allowed = ["onboarding_submissions", "payment_plans", "player_goals", "plan_pathway", "portal_settings", "window_dates", "opportunities", "results", "country_regions", "country_target_regions", "player_contacts", "player_account_contacts", "welcome_video_closures"];
    for (const table of tables) assert.ok(allowed.includes(table), `unexpected read: ${table}`);
    assert.ok(!tables.has("account") && !tables.has("opportunity_requests") && !tables.has("club_feedback"));
  } finally { await proxy.dispose(); }
});

test("paid APIs keep refusing an unpaid player: the opportunity request and the membership upgrade", async () => {
  const { proxy, database } = await openPortalDb();
  const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
  try {
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    await run(seedSettingsSql("2026-11-20T00:00:00Z"));
    await run(seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: "2026-11-20T00:00:00Z", offerExpiresOn: "2026-11-30" }));
    const user = { id: "seed-pay-awaiting_payment", role: "player", status: "active" }, origin = "http://localhost:3000";
    const headers = { origin, host: "localhost:3000", "content-type": "application/json" };
    const requested = await quietly(() => playerRequestRoute(new Request(`${origin}/api/player/opportunities/requests`, { method: "POST", headers, body: JSON.stringify({ opportunityId: "sample-opportunity-1", confirmed: true }) }),
      { database, zone: "UTC", now: () => NOW_MS }, user, () => playerIsLive(database, user.id, paymentGateSteps()), () => fitContext(database, user.id, { positions: [], passports: [] }, "UTC", NOW_MS)));
    assert.equal(requested.status, 403, "not live: refused");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM opportunity_requests").first<{ n: number }>())?.n, 0);
    const upgrade = await quietly(() => membershipUpgradeRoute(new Request(`${origin}/api/player/membership/upgrade`, { method: "POST", headers }), { database, now: () => NOW_MS }, user));
    assert.ok(upgrade.status >= 400 && upgrade.status < 500, `refused (${upgrade.status})`);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM membership_upgrade_requests WHERE submission_id = ?").bind(seedSubmissionId("awaiting_payment")).first<{ n: number }>())?.n, 0);
  } finally { await proxy.dispose(); }
});

test("a paid or live player with ?preview= gets the normal page: only the payment gate builds previews, and Home ignores the parameter", () => {
  assert.equal(homeRedirect({ step: null, tab: null }), null);
  const layout = readFileSync(new URL("../src/app/(app)/layout.tsx", import.meta.url), "utf8");
  // The previews exist only with the unpaid Home (`home`), which needs the payment gate's screen; otherwise the page (`children`) renders as before.
  assert.match(layout, /const previews = home && screen && deps \? portalPreviewBodies\(portalPreviews\(home, screen, PREVIEW_PAY_HREF, /);
  assert.match(layout, /<UnpaidGate home=\{<UnpaidHomeView home=\{home\} name=\{user\.name\} \/>\} payment=\{payment\} previews=\{previews\} \/>/);
  const page = readFileSync(new URL("../src/app/(app)/player/home/page.tsx", import.meta.url), "utf8");
  assert.ok(!page.includes("preview"), "the paid Home does not read ?preview=");
});
