import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deadlineText, playerDeadlineText, timedDeadlineText, zoneLabel } from "../src/lib/letter-fields";
import { OPPORTUNITY_DAYS, opportunitiesLine, regionOpportunities } from "../src/lib/opportunities";
import type { Opportunity } from "../src/lib/opportunities";
import { LIKE_YOU_MAX, pickPlayersLikeYou, resultCard, resultSchema, routeText } from "../src/lib/results";
import { videoEmbedUrl } from "../src/lib/video-link";
import type { Result } from "../src/lib/results";
import { pathwaySection, windowSteps } from "../src/lib/letter-sections";
import { pathwaySnapshot } from "../src/lib/pathway";
import type { PlanPathwayRow } from "../src/lib/pathway";
import { regionMapping } from "../src/lib/regions";
import { homePathway, unpaidHome } from "../src/server/unpaid-home";
import { paymentScreen } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { listResults, resultRoute, resultsRoute } from "../src/server/journey-admin";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { PaymentScreenView } from "../src/components/payment-screen";
import { LikeYouList, UnpaidHomeView } from "../src/components/unpaid-home";
import { openPortalDb } from "./portal-db";

/*
 * Issue #362 (R2 Spot held): readable countdowns ("7d 15h 26m", design system tests), the zone as "New York time", and real "What is waiting for you" cards: the Opportunities
 * count over 90 days in the target regions, Players like you (route first, then level; 2 or 3, else hidden) with videos, and the letter's pathway. Local D1, a fixed clock, no network.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z"), TODAY = "2026-11-18";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));

test("the zone reads as its city and 'time': New York time, Buenos Aires time; the staff copy keeps the zone name", () => {
  assert.equal(zoneLabel("America/New_York"), "New York time");
  assert.equal(zoneLabel("America/Argentina/Buenos_Aires"), "Buenos Aires time");
  assert.equal(zoneLabel("Europe/London"), "London time");
  assert.equal(zoneLabel("UTC"), "UTC time");
  const ms = Date.parse("2026-11-26T04:59:00Z");
  assert.equal(deadlineText(ms, "America/New_York", "zone"), "Wednesday, November 25, 2026, 23:59 New York time");
  const plan = { offer_deadline_at: "2026-11-26T04:59:00.000Z", offer_zone: "America/New_York" };
  assert.equal(playerDeadlineText(plan, iso => iso.split("-").reverse().join("/")), "25/11/2026, 23:59 New York time");
  assert.equal(timedDeadlineText(plan), "Wednesday, November 25, 2026, 23:59 America/New_York", "the staff review keeps the zone name");
  assert.equal(playerDeadlineText({ offer_deadline_at: null, offer_zone: "America/New_York" }), null, "a date-only plan has no time");
});

const opportunity = (id: string, patch: Partial<Opportunity> = {}): Opportunity => ({ id, country: "SE", levelTier: "Semi Pro", position: "CM", kind: "trial", opportunityOn: "2026-11-01", passport: "any", archived: false, ...patch });

test("the Opportunities card counts every live row of the last 90 days in the target regions, whatever the profile; no regions: every row", () => {
  assert.equal(OPPORTUNITY_DAYS, 90);
  const rows = [
    opportunity("se"), opportunity("de", { country: "DE", position: "ST", levelTier: "Mid-Level Pro" }), opportunity("us", { country: "US" }), opportunity("edge", { opportunityOn: "2026-08-20" }),
    opportunity("old", { opportunityOn: "2026-08-19" }), opportunity("future", { opportunityOn: "2026-11-19" }), opportunity("archived", { archived: true }), opportunity("br", { country: "BR" }),
  ];
  const ids = (regions: string[], mapping = regionMapping(new Map())) => regionOpportunities(rows, regions, TODAY, mapping).map(row => row.id);
  assert.deepEqual(ids(["target_nordics", "target_central_eastern_europe"]), ["de", "se", "edge"], "newest first, the 90-day edge in, day 91, the future and archived out");
  assert.deepEqual(ids([]).sort(), ["br", "de", "edge", "se", "us"]);
  assert.deepEqual(ids(["target_north_america"], regionMapping(new Map([["BR", "target_north_america"]]))), ["br", "us"], "an admin override counts");
  assert.equal(opportunitiesLine(23, "Central Europe and Scandinavia"), "23 opportunities in Central Europe and Scandinavia in the last 90 days");
  assert.equal(opportunitiesLine(1, "Asia"), "1 opportunity in Asia in the last 90 days");
  assert.equal(opportunitiesLine(4, null), "4 opportunities in the last 90 days");
});

const result = (id: string, patch: Partial<Result> = {}): Result => ({
  id, label: id.toUpperCase(), country: "SE", levelTier: "Entry Pro", outcome: "signed", month: "2026-10", permissionConfirmed: true, permissionConfirmedAt: "2026-10-01T00:00:00Z",
  permissionConfirmedBy: "admin", archived: false, videoUrl: null, routeFrom: null, routeTo: null, levelTag: null, ...patch,
});

test("Players like you: the same route first (route and level before route only), then the same level; strongest first; 2 or 3; fewer than 2: none", () => {
  const player = { from: "target_north_america" as const, to: ["target_nordics", "target_central_eastern_europe"] as const, tier: "Semi Pro" as const };
  const route = { routeFrom: "target_north_america" as const, routeTo: "target_nordics" as const };
  const rows = [
    result("level", { levelTag: "Semi Pro", outcome: "signed_paid" }), result("route", { ...route, outcome: "trial" }), result("both", { ...route, levelTag: "Semi Pro", outcome: "trial" }),
    result("route-de", { routeFrom: "target_north_america", routeTo: "target_central_eastern_europe" }), result("other-route", { routeFrom: "target_australia_new_zealand", routeTo: "target_nordics", levelTag: "Mid-Level Pro" }),
    result("hidden", { ...route, levelTag: "Semi Pro", permissionConfirmed: false }), result("archived", { ...route, archived: true }),
  ];
  assert.deepEqual(pickPlayersLikeYou(rows, player).map(row => row.id), ["both", "route-de", "route"], "route matches, the one with the level first, then strongest");
  assert.equal(pickPlayersLikeYou(rows, player).length, LIKE_YOU_MAX);
  assert.deepEqual(pickPlayersLikeYou([rows[0]!, rows[1]!, rows[4]!], player).map(row => row.id), ["route", "level"], "the route before the level, even when weaker");
  assert.deepEqual(pickPlayersLikeYou([rows[0]!, rows[4]!, rows[5]!, rows[6]!], player), [], "1 match (unpermitted and archived rows never count): hidden");
  assert.deepEqual(pickPlayersLikeYou([result("a"), result("b"), result("c")], player), [], "untagged results are never players like you");
  assert.deepEqual(pickPlayersLikeYou(rows, { from: null, to: [], tier: null }), [], "nothing known about the player: hidden");
});

test("a result's video plays from its embed address; only https; the card carries the route and nothing else new", () => {
  assert.equal(videoEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbedUrl("https://youtu.be/dQw4w9WgXcQ"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbedUrl("https://youtube.com/shorts/dQw4w9WgXcQ"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(videoEmbedUrl("https://vimeo.com/123456"), "https://player.vimeo.com/video/123456");
  assert.equal(videoEmbedUrl("https://cdn.example.test/clip.mp4"), "https://cdn.example.test/clip.mp4");
  for (const bad of ["http://youtu.be/x", "javascript:alert(1)", "", null]) assert.equal(videoEmbedUrl(bad), null, String(bad));
  assert.equal(routeText("target_north_america", "target_nordics"), "North America to Nordics");
  assert.equal(routeText("target_north_america", null), null);
  assert.deepEqual(resultCard(result("r", { routeFrom: "target_australia_new_zealand", routeTo: "target_western_europe", videoUrl: "https://youtu.be/dQw4w9WgXcQ", permissionConfirmedBy: "secret-admin" })), {
    id: "r", label: "R", country: "Sweden", level: "Entry Pro", outcome: "Signed", month: "October 2026", route: "Australia and New Zealand to Western Europe", videoUrl: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
  });
});

test("admin Results: the video link, route and level tag are optional; https only; both route regions or neither; an older body without them still parses", () => {
  const base = { label: "A.B.", country: "se", levelTier: "Entry Pro", outcome: "signed", month: "2026-10", permissionConfirmed: true };
  const old = resultSchema.safeParse(base);
  assert.ok(old.success);
  assert.deepEqual([old.data.videoUrl, old.data.routeFrom, old.data.routeTo, old.data.levelTag], [null, null, null, null]);
  const tagged = resultSchema.safeParse({ ...base, videoUrl: " https://youtu.be/dQw4w9WgXcQ ", routeFrom: "target_north_america", routeTo: "target_nordics", levelTag: "Semi Pro" });
  assert.ok(tagged.success);
  assert.deepEqual([tagged.data.videoUrl, tagged.data.routeFrom, tagged.data.routeTo, tagged.data.levelTag], ["https://youtu.be/dQw4w9WgXcQ", "target_north_america", "target_nordics", "Semi Pro"]);
  const blank = resultSchema.safeParse({ ...base, videoUrl: "", routeFrom: "", routeTo: "", levelTag: "" });
  assert.ok(blank.success && blank.data.videoUrl === null && blank.data.levelTag === null);
  const error = (patch: Record<string, unknown>) => { const parsed = resultSchema.safeParse({ ...base, ...patch }); return parsed.success ? "" : parsed.error.issues[0]!.message; };
  assert.equal(error({ videoUrl: "http://youtu.be/x" }), "Enter a video link that starts with https://.");
  assert.equal(error({ routeFrom: "mars", routeTo: "target_asia" }), "Choose the from region.");
  assert.equal(error({ routeFrom: "target_asia" }), "Choose both route regions, or neither.");
  assert.equal(error({ levelTag: "Top flight" }).length > 0, true);
});

test("Your pathway shows the plan's Window 1 and Window 2 steps; the letter adds TARGET to the window 2 level (issue #816)", () => {
  const row: PlanPathwayRow = { commitment: "undecided", proven_spender: 0, window1: "2027-01", window1_level: "Semi Pro", window1_why: "game_time", window2_level: "Entry Pro",
    window2_why: "half_season", letter_version: "full", one_window_minor: 250000, two_window_minor: 400000 };
  const plan = { playing_level: "Amateur", windows: "Early 2027 (Jan to Mar) and window 2", package: "two_window", offer_expires_on: "2026-11-30" };
  const home = homePathway(row, plan)!;
  const letter = pathwaySection(pathwaySnapshot(row, plan.playing_level, plan.offer_expires_on), "Ana", [], [])!;
  assert.deepEqual([home.steps[0], { ...home.steps[1], level: "TARGET: ENTRY PRO" }], letter.steps.slice(1), "the steps of the letter's section 3, without Now");
  assert.deepEqual(home.steps.map(step => [step.label, step.level]), [["Window 1 · Early 2027 (Jan to Mar)", "SEMI PRO"], ["Window 2", "ENTRY PRO"]]);
  assert.deepEqual(windowSteps(pathwaySnapshot(row, "", "")), home.steps);
  assert.equal(home.label, "Two Window Pathway");
  assert.equal(home.windows, plan.windows, "the letter's Window(s) line");
  assert.equal(homePathway(null, plan), null, "a plan without a pathway: none");
});

test("issue #816: the card of an Amateur with window 1 Amateur keeps its words; the letter's new ones are not on it", () => {
  const row: PlanPathwayRow = { commitment: "undecided", proven_spender: 0, window1: "2027-01", window1_level: "Amateur", window1_why: "mens_minutes", window2_level: "Entry Semi Pro",
    window2_why: "half_season", letter_version: "full", one_window_minor: 160000, two_window_minor: 250000 };
  assert.deepEqual(homePathway(row, { playing_level: "Amateur", windows: "", package: "two_window", offer_expires_on: "2026-11-30" })!.steps, [
    { label: "Window 1 · Early 2027 (Jan to Mar)", level: "AMATEUR", why: "Clubs higher up sign players with men's minutes and stats. This window gets you them." },
    { label: "Window 2", level: "ENTRY SEMI PRO", why: "Half a season of men's minutes and new footage is enough to take to clubs in the next window.",
      target: "Your next target: Entry Semi Pro. This is what we'll be working towards with you." },
  ]);
});

async function world() {
  const opened = await openPortalDb(), { database } = opened, id = seedSubmissionId("awaiting_payment");
  await run(database, seedSettingsSql("2026-11-01T00:00:00.000Z"));
  await run(database, seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25" }));
  const flow: FlowDeps = { database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const player = { id: "seed-pay-awaiting_payment", role: "player", status: "active" };
  const sql = (text: string, ...binds: unknown[]) => database.prepare(text).bind(...binds).run();
  return { ...opened, id, flow, player, sql };
}

test("Spot held and the payment screen for a New York player: 'New York time', never the zone name; screen 01's strip counts down in red flip tiles, the payment screen with units", async () => {
  const w = await world();
  try {
    // 23:59 on 25 November in New York, a timed offer.
    await w.sql("UPDATE payment_plans SET offer_expires_on = '2026-11-25', offer_deadline_at = '2026-11-26T04:59:00.000Z', offer_zone = 'America/New_York', offer_expires_time = '23:59' WHERE submission_id = ?", w.id);
    const screen = (await paymentScreen(w.flow, w.player))!;
    assert.equal(screen.expiresText, "25/11/2026, 23:59 New York time");
    const pay = renderToStaticMarkup(createElement(PaymentScreenView, { screen, embedded: true }));
    const home = await unpaidHome({ database: w.database, zone: "UTC", now: () => NOW }, { id: w.player.id, name: "Pay awaiting" }, { positions: ["CM"], passports: [], passportRegion: "" }, screen);
    const spot = renderToStaticMarkup(createElement(UnpaidHomeView, { home }));
    assert.ok(spot.includes("Spot held until 25/11/2026, 23:59 New York time<"));
    for (const [name, html] of [["payment screen", pay], ["Spot held", spot]] as const) assert.ok(!html.includes("America/New_York"), `${name}: no raw zone name`);
    assert.ok(!pay.includes("ds-flip"), "payment screen: no colon-split tiles");
    assert.ok(spot.includes("ds-deadline-countdown--flip") && spot.includes(">8 days, 2 hours and 59 minutes</span>"), "Spot held: 8 days, 2 hours and 59 minutes left, read out");
    assert.equal([...spot.matchAll(/class="ds-flip__digit">(\d)</g)].map(match => match[1]).join(""), "08025900", "the flip tiles: DD:HH:MM:SS");
    assert.ok(!/None yet/.test(spot));
  } finally { await w.proxy.dispose(); }
});

test("admin Results keep older rows unchanged; the tags save, and an edit without them keeps them; the unpaid Home shows Players like you only with 2 matches", async () => {
  const w = await world();
  try {
    const admin = { id: "lore", role: "admin", status: "active" };
    await w.sql("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('lore','Lore','lore@example.test','admin','active',1)");
    // An older row (inserted as before #362): every new column is NULL.
    await w.sql(`INSERT INTO results(id, label, country, level_tier, outcome, result_month, permission_confirmed, created_at, updated_at) VALUES ('old', 'O.L.', 'SE', 'Entry Pro', 'signed', '2026-09', 1, ?, ?)`, "2026-10-01T00:00:00Z", "2026-10-01T00:00:00Z");
    const before = (await listResults(w.database)).find(row => row.id === "old")!;
    assert.deepEqual([before.videoUrl, before.routeFrom, before.routeTo, before.levelTag], [null, null, null, null]);
    let next = 0;
    const deps = { database: w.database, now: () => NOW, newId: () => `r${++next}` };
    const send = (method: string, path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method, body: JSON.stringify(body), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } });
    const tagged = { label: "J.D.", country: "SE", levelTier: "Entry Pro", outcome: "signed", month: "2026-10", permissionConfirmed: true, videoUrl: "https://youtu.be/dQw4w9WgXcQ", routeFrom: "target_north_america", routeTo: "target_nordics", levelTag: "Semi Pro" };
    assert.equal((await resultsRoute(send("POST", "/api/results", tagged), deps, admin)).status, 201);
    assert.equal((await resultsRoute(send("POST", "/api/results", { ...tagged, videoUrl: "http://example.test/clip" }), deps, admin)).status, 400, "https only");
    // Edit without the tags (an older client): they are kept.
    const untagged = Object.fromEntries(Object.entries(tagged).filter(([key]) => !["videoUrl", "routeFrom", "routeTo", "levelTag"].includes(key)));
    assert.equal((await resultRoute(send("PATCH", "/api/results/r1", { ...untagged, label: "J.D.2" }), deps, admin, "r1")).status, 200);
    const saved = (await listResults(w.database)).find(row => row.id === "r1")!;
    assert.deepEqual([saved.label, saved.videoUrl, saved.routeFrom, saved.routeTo, saved.levelTag], ["J.D.2", "https://youtu.be/dQw4w9WgXcQ", "target_north_america", "target_nordics", "Semi Pro"]);
    // The player: from the US, the Nordics, Semi Pro. One match: the card is hidden.
    await w.sql("UPDATE payment_plans SET country = 'US', target_country = 'SE', playing_level = 'Semi Pro' WHERE submission_id = ?", w.id);
    await w.sql("DELETE FROM player_goals WHERE submission_id = ?", w.id);
    const home = () => unpaidHome({ database: w.database, zone: "UTC", now: () => NOW }, { id: w.player.id, name: "Pay awaiting" }, { positions: ["CM"], passports: [], passportRegion: "" });
    assert.deepEqual((await home()).likeYou, []);
    assert.ok(!renderToStaticMarkup(createElement(UnpaidHomeView, { home: await home() })).includes("Players like you"));
    // A second match (same level only): both show, the route first, with Watch on the one with a video.
    assert.equal((await resultsRoute(send("POST", "/api/results", { ...untagged, label: "K.L.", levelTag: "Semi Pro" }), deps, admin)).status, 201);
    const shown = await home();
    assert.deepEqual(shown.likeYou.map(card => [card.label, card.route, card.videoUrl]), [["J.D.2", "North America to Nordics", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"], ["K.L.", null, null]]);
    const html = renderToStaticMarkup(createElement(UnpaidHomeView, { home: shown }));
    assert.ok(html.includes("Players like you"));
    assert.ok(renderToStaticMarkup(createElement(LikeYouList, { cards: shown.likeYou, onPlay: () => undefined })).includes(">Watch</button>"), "Watch, in the tile's modal");
    // The older row is unchanged.
    assert.deepEqual((await listResults(w.database)).find(row => row.id === "old"), before);
  } finally { await w.proxy.dispose(); }
});
