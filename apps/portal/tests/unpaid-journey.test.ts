import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { targetSentence } from "../src/lib/pathway";
import { matchOpportunities, opportunityCard } from "../src/lib/opportunities";
import type { Opportunity } from "../src/lib/opportunities";
import { PREPARATION_MESSAGE, SPRING_MESSAGE, regionCountdown, windowMessage } from "../src/lib/window-dates";
import { REGIONS, regionListText, regionMapping, regionOf } from "../src/lib/regions";
import type { WindowRow } from "../src/lib/window-dates";
import { ACCEPTED_EYEBROW, CV_CARD, CV_LOCKED, DraftCvPreview, LIKE_YOU_CARD, LikeYouList, MarketModal, PAY_LABEL, PathwaySteps, SECURE_LABEL, UnpaidGate, UnpaidHomeView, WAITING_INSIDE, gateView, welcomeTitle } from "../src/components/unpaid-home";
import { PREVIEW_AREAS, PREVIEW_CARD_TITLE, previewArea } from "../src/lib/portal-preview";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { homeRegions, marketLine, planProfile, spotHeldOf } from "../src/server/unpaid-home";
import type { UnpaidHome } from "../src/server/unpaid-home";
import { levelTier } from "../src/lib/registration";

/* Issue #179: the unpaid player's journey. The three tests the issue asks for: the opportunity matching filter, the countdown message by date, no club name or salary rendered. */
Object.assign(globalThis, { React });

const TODAY = "2026-11-23";
const row = (id: string, patch: Partial<Opportunity> = {}): Opportunity => ({ id, country: "SE", levelTier: "Semi Pro", position: "CM", kind: "trial", opportunityOn: "2026-11-01", passport: "any", archived: false, ...patch });

test("opportunity matching: not archived, last 90 days (issue #362; was 60), the player's position, tier and passport; newest first, at most 3", () => {
  const rows = [
    row("old", { opportunityOn: "2026-08-24" }), row("edge", { opportunityOn: "2026-08-25" }), row("future", { opportunityOn: "2026-11-24" }),
    row("archived", { archived: true }), row("other-position", { position: "ST" }), row("other-tier", { levelTier: "Mid-Level Pro" }),
    row("eu-only", { passport: "eu", opportunityOn: "2026-11-20" }), row("non-eu", { passport: "non_eu", opportunityOn: "2026-11-21" }),
    row("today", { opportunityOn: TODAY }), row("a", { opportunityOn: "2026-11-10" }),
  ];
  const ids = (player: Parameters<typeof matchOpportunities>[1]) => matchOpportunities(rows, player, TODAY).map(item => item.id);
  // A full name from GHL matches the code; newest first, three at most.
  assert.deepEqual(ids({ positions: ["Central Midfielder"], passport: "Non-EU", tier: "Semi Pro" }), ["today", "non-eu", "a"]);
  assert.deepEqual(ids({ positions: ["CM"], passport: "EU", tier: "Semi Pro" }), ["today", "eu-only", "a"]);
  // An unknown passport sees only "any" rows; the 90-day edge is in, day 91 is out.
  assert.deepEqual(matchOpportunities(rows.filter(item => item.id !== "today" && item.id !== "a"), { positions: ["CM"], passport: "", tier: "Semi Pro" }, TODAY).map(item => item.id), ["edge"]);
  // No tier or no position: nothing.
  assert.deepEqual(ids({ positions: ["CM"], passport: "EU", tier: null }), []);
  assert.deepEqual(ids({ positions: [], passport: "EU", tier: "Semi Pro" }), []);
  // Issue #764: a row's level is its minimum. A higher player sees the lower rows; a lower one sees none of them.
  assert.deepEqual(ids({ positions: ["CM"], passport: "Non-EU", tier: "Mid-Level Pro" }), ["today", "non-eu", "a"]);
  assert.deepEqual(ids({ positions: ["CM"], passport: "Non-EU", tier: "Entry Semi Pro" }), []);
});

test("opportunities, issue #202: the ticked regions rank first (before the cut to 3), newest first in each group; a country with no region goes second", () => {
  const player = { positions: ["CM"], passport: "EU" as const, tier: "Semi Pro" as const };
  const rows = [
    row("us-1", { country: "US", opportunityOn: "2026-11-20" }), row("us-2", { country: "US", opportunityOn: "2026-11-19" }), row("us-3", { country: "US", opportunityOn: "2026-11-18" }),
    row("no-region", { country: "BR", opportunityOn: "2026-11-21" }), row("se-old", { country: "SE", opportunityOn: "2026-10-01" }), row("de-old", { country: "DE", opportunityOn: "2026-09-30" }),
  ];
  const ids = (regions: string[], mapping?: Parameters<typeof matchOpportunities>[4]) => matchOpportunities(rows, player, TODAY, regions, mapping).map(item => item.id);
  assert.deepEqual(ids(["target_nordics"]), ["se-old", "no-region", "us-1"]);
  assert.deepEqual(ids(["target_nordics", "target_central_eastern_europe"]), ["se-old", "de-old", "no-region"]);
  assert.deepEqual(ids(["target_western_europe"]), ["no-region", "us-1", "us-2"], "Germany is in Central and Eastern Europe");
  // An admin override (#201) moves a country into a ticked region.
  assert.deepEqual(ids(["target_asia"], regionMapping(new Map([["BR", "target_asia"]]))), ["no-region", "us-1", "us-2"]);
});

test("opportunities, issue #202: the filter still applies before ranking", () => {
  const player = { positions: ["CM"], passport: "Non-EU" as const, tier: "Semi Pro" as const };
  const rows = [
    row("us", { country: "US", opportunityOn: "2026-11-20" }), row("se-tier", { levelTier: "Mid-Level Pro" }), row("se-eu", { passport: "eu" }), row("se-st", { position: "ST" }),
    row("se-archived", { archived: true }), row("se-91", { opportunityOn: "2026-08-24" }), row("se", { opportunityOn: "2026-10-01" }),
  ];
  assert.deepEqual(matchOpportunities(rows, player, TODAY, ["target_nordics"]).map(item => item.id), ["se", "us"]);
});

test("opportunities, issue #202: no regions, or all 8 (a saved Open to anywhere, #243), keep newest first", () => {
  const player = { positions: ["CM"], passport: "EU" as const, tier: "Semi Pro" as const };
  const rows = [row("se", { opportunityOn: "2026-10-01" }), row("us-1", { country: "US", opportunityOn: "2026-11-20" }), row("us-2", { country: "US", opportunityOn: "2026-11-19" }),
    row("us-3", { country: "US", opportunityOn: "2026-11-18" })];
  for (const regions of [[], REGIONS.map(item => item.value)]) assert.deepEqual(matchOpportunities(rows, player, TODAY, regions).map(item => item.id), ["us-1", "us-2", "us-3"]);
});

test("countdown message by date: rules 1 to 5 in order, the All other leagues Summer row, about on estimates", () => {
  const rows: WindowRow[] = [
    { id: "se-w", country: "SE", window: "Winter", opensOn: "2027-01-01", closesOn: "2027-01-31", status: "confirmed" },
    { id: "se-sp", country: "SE", window: "Spring", opensOn: "2027-02-01", closesOn: "2027-03-31", status: "estimate" },
    { id: "se-su", country: "SE", window: "Summer", opensOn: "2027-07-01", closesOn: "2027-08-31", status: "estimate" },
    { id: "it-su", country: "IT", window: "Summer", opensOn: "2027-07-01", closesOn: "2027-09-01", status: "confirmed" },
    { id: "all", country: "ALL", window: "Summer", opensOn: "2027-07-01", closesOn: null, status: "default" },
  ];
  const at = (today: string, country: string | null = "SE") => windowMessage({ today, country, rows });
  // 1. Until the January window closes (from before it opens).
  assert.deepEqual(at(TODAY), { rule: 1, text: "69 days until the January window closes in Sweden.", date: { label: "Closes", on: "2027-01-31", about: false, window: "Winter" } });
  assert.equal(at("2027-01-31").text, "0 days until the January window closes in Sweden.");
  // 2. From 1 February until the summer opens: the spring message, with the spring close while it is open; without a spring row, the message alone.
  assert.deepEqual(at("2027-03-30"), { rule: 2, text: `${SPRING_MESSAGE} 1 day until the spring window closes in Sweden.`, date: { label: "Closes", on: "2027-03-31", about: true, window: "Spring" } });
  assert.deepEqual(at("2027-05-01"), { rule: 2, text: SPRING_MESSAGE, date: null });
  assert.deepEqual(at("2027-02-01", "IT"), { rule: 2, text: SPRING_MESSAGE, date: null });
  // 3. A window open now.
  assert.deepEqual(at("2027-08-01"), { rule: 3, text: "30 days until the summer window closes in Sweden.", date: { label: "Closes", on: "2027-08-31", about: true, window: "Summer" } });
  // A country missing from the table (or unknown) uses the Default Summer row: open, no countdown.
  assert.deepEqual(at("2027-08-01", "FR"), { rule: 3, text: "The summer window is open in France", date: null });
  assert.equal(at("2027-08-01", null).text, "The summer window is open in your target country");
  // 4. The next window 90 days away or more, or none: the preparation message.
  assert.deepEqual(at("2027-09-10"), { rule: 4, text: PREPARATION_MESSAGE, date: null });
  assert.equal(at("2026-04-02", "IT").rule, 4, "the summer of 2027 is 455 days away");
  // 5. The next window under 90 days away.
  const later = [...rows, { id: "se-w28", country: "SE", window: "Winter" as const, opensOn: "2027-12-01", closesOn: "2028-01-31", status: "estimate" as const }];
  assert.deepEqual(windowMessage({ today: "2026-06-15", country: "IT", rows: [{ id: "it-w", country: "IT", window: "Spring", opensOn: "2026-07-01", closesOn: "2026-07-31", status: "estimate" }] }),
    { rule: 5, text: "16 days until the spring window opens in Italy.", date: { label: "Opens", on: "2026-07-01", about: true, window: "Spring" } });
  assert.equal(windowMessage({ today: "2027-09-10", country: "SE", rows: later }).rule, 1, "rule 1 wins once the next Winter row is in the table");
});

test("#201 countdown by target regions : soonest across regions (A5), all ten, regions with no country, no regions saved, an admin override", () => {
  const rows: WindowRow[] = [
    { id: "se-su", country: "SE", window: "Summer", opensOn: "2027-04-01", closesOn: "2027-06-30", status: "confirmed" },
    { id: "ee-w", country: "EE", window: "Winter", opensOn: "2027-01-05", closesOn: "2027-02-15", status: "estimate" },
    { id: "de-w", country: "DE", window: "Winter", opensOn: "2027-01-01", closesOn: "2027-02-02", status: "confirmed" },
    { id: "fr-w", country: "FR", window: "Winter", opensOn: "2027-01-01", closesOn: "2027-02-02", status: "estimate" },
    { id: "br-w", country: "BR", window: "Winter", opensOn: "2027-01-01", closesOn: "2027-01-10", status: "confirmed" },
    { id: "all", country: "ALL", window: "Summer", opensOn: "2027-07-01", closesOn: null, status: "default" },
  ];
  const code = regionMapping(new Map());
  const at = (regions: string[], mapping = code, targetCountry: string | null = "SE") => regionCountdown({ today: TODAY, rows, regions, mapping, targetCountry });
  // Estonia's January close is the soonest in the Baltics.
  assert.equal(at(["target_nordics", "target_baltics"]).text, "84 days until the January window closes in Estonia.");
  // A5: the Nordics + Central and Eastern + Western Europe: the soonest is in another region; Germany and France tie on the date, Confirmed wins.
  assert.deepEqual(at(["target_nordics", "target_central_eastern_europe", "target_western_europe"]), { rule: 1, text: "71 days until the January window closes in Germany.", date: { label: "Closes", on: "2027-02-02", about: false, window: "Winter" } });
  assert.equal(at(["target_western_europe"]).text, "71 days until the January window closes in France.");
  // All ten: every country in a region; Brazil (in no region) is not a candidate.
  assert.equal(regionOf("BR"), null);
  assert.equal(at(REGIONS.map(item => item.value)).text, "71 days until the January window closes in Germany.");
  // Ticked regions with no Window Dates country: the All other leagues rows, and the message names the regions (issue #790).
  assert.deepEqual(at(["target_asia"]), windowMessage({ today: TODAY, country: null, rows }));
  const summer = regionCountdown({ today: "2027-08-01", rows, regions: ["target_central_america", "target_asia"], mapping: code, targetCountry: null });
  assert.equal(summer.text, "The summer window is open in Central America and Asia");
  // No regions saved (older plans): the target country, as before #201.
  assert.deepEqual(at([]), windowMessage({ today: TODAY, country: "SE", rows }));
  assert.equal(at([], code, null).text, PREPARATION_MESSAGE);
  // An admin override wins over the code map: Germany moved to no region, Brazil to North America.
  const edited = regionMapping(new Map([["DE", null], ["BR", "target_north_america"]]));
  assert.equal(at(["target_nordics", "target_central_eastern_europe", "target_western_europe"], edited).text, "71 days until the January window closes in France.");
  assert.equal(at(["target_north_america"], edited).text, "48 days until the January window closes in Brazil.");
});

test("no club name and no salary rendered: an opportunity card shows only country, level, position, trial or signing, and month", () => {
  // A stored row with extra fields (a club, a salary) never reaches the card: the card is built from the five fields only.
  // Issue #489: a log row may now hold a salary (live players' cards only); the unpaid Home's card and modal still never show it.
  const stored = { ...row("o1", { kind: "signing", opportunityOn: "2026-11-05" }), club: "Secret FC", salary: "€9,999 a month" } as Opportunity;
  const card = opportunityCard(stored);
  assert.deepEqual(card, { id: "o1", country: "Sweden", level: "Semi Pro", position: "Central Midfielder", kind: "Signing", month: "November 2026" });
  const html = renderToStaticMarkup(createElement(UnpaidHomeView, { home: {
    welcomeVideo: null, countdown: windowMessage({ today: TODAY, country: null, rows: [] }),
    cv: { name: "Sam Player", position: "Central Midfielder", nationality: "Canada", level: "Semi Pro" }, opportunities: [card], market: { count: 1, regionsText: "Scandinavia", cards: [card] },
    likeYou: [], pathway: null, spotHeld: null, marketLine: null, daysToWindow: null, program: null,
  } }));
  // Issue #362: the cards show in the Opportunities card's modal, blurred.
  const modal = renderToStaticMarkup(createElement(MarketModal, { market: { count: 1, regionsText: "Scandinavia", cards: [card] }, onClose: () => undefined }));
  for (const markup of [html, modal]) for (const forbidden of ["Secret FC", "9,999", "€", /salary/i, /\bclub name\b/i, /your opportunities/i]) assert.ok(typeof forbidden === "string" ? !markup.includes(forbidden) : !forbidden.test(markup), String(forbidden));
  assert.ok(html.includes("1 opportunity in Scandinavia in the last 90 days"));
  assert.ok(modal.includes("Signing · Central Midfielder") && modal.includes("Sweden · Semi Pro · November 2026") && modal.includes("Complete onboarding to request"));
  assert.ok(html.includes(SECURE_LABEL), "the payment is the main button");
  // Screen 01: the CV tile says what it unlocks; its tap shows the blurred draft with the player's name.
  assert.ok(html.includes(CV_LOCKED) && CV_LOCKED === "Goes live to clubs once your CV and video are approved");
  assert.ok(renderToStaticMarkup(createElement(DraftCvPreview, { cv: { name: "Sam Player", position: "Central Midfielder", nationality: "Canada", level: "Semi Pro" } })).includes("Sam Player"));
});

test("#194 closer profile: profile_json read null-safe (older plans, bad JSON), passports split, positions kept; level tiers shared with the closer form", () => {
  assert.deepEqual(planProfile(null), { passports: [], positions: [], dateOfBirth: "" });
  assert.deepEqual(planProfile("not json"), { passports: [], positions: [], dateOfBirth: "" });
  // Issue #658: a nationality an older plan stored is left alone and not read.
  assert.deepEqual(planProfile(JSON.stringify({ dateOfBirth: "2004-01-02", nationality: " Irish ", passports: "Ireland, Canada", positions: ["CM", "", 7] })),
    { passports: ["Ireland", "Canada"], positions: ["CM"], dateOfBirth: "2004-01-02" });
  assert.equal(levelTier("  semi   PRO "), "Semi Pro");
  assert.equal(levelTier("Top flight"), null);
});

/* Issue #234: the accepted screen matches the pack. */
const NOW_MS = Date.parse("2026-11-23T10:00:00Z");
const opportunity = (id: string) => opportunityCard(row(id, { opportunityOn: "2026-11-05" }));
const result = (id: string, videoUrl: string | null = null) => ({ id, label: `Player ${id}`, outcome: "Signed", country: "Sweden", level: "Semi Pro", month: "October 2026", route: "North America to Scandinavia", videoUrl });
const PATHWAY = { label: "Two Window Pathway", windows: "January 2027 and window 2", target: targetSentence("Entry Pro"),
  steps: [{ label: "Window 1 · January 2027", level: "SEMI PRO", why: "" }, { label: "Window 2", level: "ENTRY PRO", why: "The why line.", target: targetSentence("Entry Pro") }] };
const fullHome = (patch: Partial<UnpaidHome> = {}): UnpaidHome => ({
  welcomeVideo: { url: "https://player.example.test/jay", closed: false }, countdown: { rule: 1, text: "69 days until the January window closes in Sweden.", date: { label: "Closes", on: "2027-01-31", about: false, window: "Winter" } },
  cv: { name: "Sam Player", position: "Central Midfielder", nationality: "Canada", level: "Semi Pro" }, opportunities: [opportunity("o1"), opportunity("o2")],
  market: { count: 23, regionsText: "Central Europe and Scandinavia", cards: [opportunity("o1"), opportunity("o2")] }, likeYou: [result("r1", "https://www.youtube-nocookie.com/embed/abc123def"), result("r2")], pathway: PATHWAY,
  spotHeld: { deadlineMs: NOW_MS + 2 * 86_400_000, expiresText: "25/11/2026", timed: false, nowMs: NOW_MS }, marketLine: "Your market: Scandinavia and Central Europe",
  daysToWindow: { days: 69, label: "Days until the January window closes" }, program: "Two Window", ...patch,
});
// Issue #761: the welcome video card holds a router (its Close button refreshes the Home).
const render = (home: UnpaidHome) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(UnpaidHomeView, { home })));

test("#234 block order, screen 01 Accepted: the spot held strip, the welcome, the message from Jay, Waiting for you inside (#362: the CV tile inside it), the market line; Secure my spot is the main button", () => {
  const html = render(fullHome());
  const at = (needle: string) => { const index = html.indexOf(needle); assert.ok(index >= 0, needle); return index; };
  const order = [at("unpaid-home__strip"), at("unpaid-home__lead"), at("home-welcome-video"), at("ds-lock-grid"), at("unpaid-home__cv"), at("unpaid-home__market-line"), at("ds-primary-action")];
  assert.ok(!html.includes("unpaid-home__lists") && !html.includes("Your CV draft"), "issue #362: no separate CV draft card and no lists card");
  assert.deepEqual([...order].sort((a, b) => a - b), order, "blocks in the screen's order");
  assert.ok(at("Spot held") < at("A message from Jay"));
  assert.ok(html.includes(ACCEPTED_EYEBROW) && html.includes(WAITING_INSIDE) && html.includes(`>${welcomeTitle(null)}</h1>`));
  assert.equal(welcomeTitle("  Sam   Player "), "Welcome, Sam");
  // Screen 01: the strip's line, the red dot and the live red flip countdown (HH:MM:SS, a days pair while a day or more is left), from the server clock.
  const strip = html.slice(at("unpaid-home__strip"), at("unpaid-home__lead"));
  assert.ok(strip.includes("Spot held until the end of 25/11/2026") && strip.includes("ds-status-dot--urgent"));
  assert.ok(strip.includes("ds-deadline-countdown--flip") && strip.includes("ds-deadline-countdown--urgent") && strip.includes(">2 days, 0 hours and 0 minutes</span>"), "the live countdown starts from the server clock");
  assert.deepEqual([...strip.matchAll(/class="ds-flip__digit">(\d)</g)].map(match => match[1]).join(""), "02000000", "DD:HH:MM:SS");
  assert.ok(html.includes('src="https://player.example.test/jay"'));
  assert.ok(html.includes("Your market: Scandinavia and Central Europe"));
  assert.ok(html.slice(at("ds-primary-action")).includes("69 days until the January window closes in Sweden. · Closes"), "the window line sits under the button");
  const button = html.slice(at("ds-primary-action"));
  assert.ok(button.includes('href="/player/home?step=onboarding"') && button.includes(SECURE_LABEL));
  assert.ok(!html.includes(PAY_LABEL), "the other payment screens keep their label; the unpaid Home says Secure my spot");
  // A timed offer names its exact time, in the zone's city (issue #362).
  assert.ok(render(fullHome({ spotHeld: { deadlineMs: NOW_MS + 60_000, expiresText: "23/11/2026, 18:00 London time", timed: true, nowMs: NOW_MS } })).includes("Spot held until 23/11/2026, 18:00 London time<"));
});

const tiles = (html: string) => [...html.matchAll(/<button type="button" class="ds-lock-tile[^"]*" aria-label="([^",.]+)/g)].map(match => match[1]);

test("#362 Waiting for you inside (screen 01: four tiles, 2 by 2): CV & Highlights Reel, Opportunities, Players like you and Your pathway, in order, each real; no None yet", () => {
  const html = render(fullHome());
  assert.deepEqual(tiles(html), ["CV &amp; Highlights Reel", "Opportunities", "Players like you", "Your pathway"]);
  assert.ok(!/None yet/.test(html));
  const tile = (name: string) => html.match(new RegExp(`<button type="button" class="ds-lock-tile[^"]*" aria-label="${name}[^]*?</button>`))?.[0] ?? "";
  // CV: locked; its tap opens the payment prompt with the blurred draft (DraftCvPreview).
  assert.ok(tile("CV &amp; Highlights Reel").includes(", locked.") && CV_CARD.about.length > 0);
  // Opportunities: the market's count over 90 days; locked, a tap opens the blurred cards.
  assert.ok(tile("Opportunities").includes(", locked.") && tile("Opportunities").includes("23 opportunities in Central Europe and Scandinavia in the last 90 days"));
  // Players like you: open (no lock); its modal lists the route on each result, Watch only with a video.
  assert.ok(!tile("Players like you").includes(", locked.") && tile("Players like you").includes(LIKE_YOU_CARD.line));
  const likeYou = renderToStaticMarkup(createElement(LikeYouList, { cards: fullHome().likeYou, onPlay: () => undefined }));
  assert.ok(likeYou.includes("Player r1 · Signed") && likeYou.includes("North America to Scandinavia · Sweden · Semi Pro · October 2026"));
  assert.equal([...likeYou.matchAll(/>Watch<\/button>/g)].length, 1, "only the result with a video has Watch");
  // Your pathway: open; the windows line on the tile, the letter's steps in its modal.
  assert.ok(!tile("Your pathway").includes(", locked.") && tile("Your pathway").includes("Two Window Pathway · January 2027 and window 2. Your next target: Entry Pro. This is what we"));
  const pathway = renderToStaticMarkup(createElement(PathwaySteps, { pathway: PATHWAY }));
  assert.ok(pathway.includes("Window 1 · January 2027") && pathway.includes("SEMI PRO") && pathway.includes("Window 2") && pathway.includes("Your next target: Entry Pro. This is what we"));
  // Issue #789: without an ideal level, window 2 shows its why line and no target sentence, on the tile and in the modal.
  const none = { ...PATHWAY, target: "", steps: [PATHWAY.steps[0], { label: "Window 2", level: "", why: "The why line." }] };
  const bare = renderToStaticMarkup(createElement(PathwaySteps, { pathway: none })) + render(fullHome({ pathway: none }));
  assert.ok(bare.includes("Window 2") && bare.includes("The why line.") && !bare.includes("next target"));
});

test("#362 a card with nothing real to show is hidden: no opportunities, under 2 players like you, no pathway and no program", () => {
  const html = render(fullHome({ market: { count: 0, regionsText: "Scandinavia", cards: [] }, likeYou: [], pathway: null, program: null }));
  assert.deepEqual(tiles(html), ["CV &amp; Highlights Reel"]);
  assert.ok(!/None yet|opportunities in|Players like you/.test(html));
  // No pathway row (an older plan) but a program: the program's name.
  assert.ok(render(fullHome({ pathway: null, program: "One Window" })).includes("One Window Pathway"));
});

test("#362 the Opportunities card's modal: the count line, blurred cards each with Complete onboarding to request, and Secure my spot", () => {
  const html = renderToStaticMarkup(createElement(MarketModal, { market: fullHome().market, onClose: () => undefined }));
  assert.ok(html.includes("23 opportunities in Central Europe and Scandinavia in the last 90 days"));
  assert.equal([...html.matchAll(/ds-blurred-preview__blur/g)].length, 2);
  assert.equal([...html.matchAll(/Complete onboarding to request/g)].length, 3, "on each of the 2 cards, and in the description");
  assert.ok(html.includes('href="/player/home?step=onboarding"') && html.includes(SECURE_LABEL));
});

test("#234 market line: saved regions in saved order, at most 3 then and N more; else the target country's region; neither: no line", () => {
  assert.equal(regionListText(["target_central_eastern_europe", "target_nordics"]), "Central and Eastern Europe and Nordics");
  assert.equal(regionListText(["target_asia"]), "Asia");
  assert.equal(regionListText(["target_asia", "target_baltics", "target_western_europe"]), "Asia, Baltics and Western Europe");
  assert.equal(regionListText(REGIONS.map(item => item.value)), "Western Europe, Southern Europe, Central and Eastern Europe and 7 more");
  assert.equal(regionListText(["nowhere", "target_asia", "target_asia"]), "Asia", "unknown keys and repeats dropped");
  assert.equal(regionListText([]), null);
  assert.deepEqual(homeRegions(["target_australia_new_zealand", "target_asia"], "target_nordics"), ["target_australia_new_zealand", "target_asia"], "saved regions win");
  assert.deepEqual(homeRegions([], "target_nordics"), ["target_nordics"], "no saved regions: the target country's region");
  assert.deepEqual(homeRegions([], null), []);
  assert.equal(marketLine(homeRegions([], regionOf("SE"))), "Your market: Nordics");
  assert.equal(marketLine(homeRegions([], null)), null);
  assert.ok(!render(fullHome({ marketLine: null })).includes("unpaid-home__market-line"), "no market line without regions");
  assert.ok(!render(fullHome({ marketLine: null })).includes("Your market"));
});

test("#234 days to the window: the whole days when the countdown has a date, the countdown text only without one", () => {
  const html = render(fullHome({ daysToWindow: null, countdown: { rule: 4, text: PREPARATION_MESSAGE, date: null } }));
  assert.ok(html.includes(PREPARATION_MESSAGE) && !html.includes("ds-stat-tile"));
});

test("#234 spot held: from the payment screen's offer; none once the offer has expired (the payment step shows Offer expired)", () => {
  const offer = { deadlineMs: NOW_MS + 1000, expiresText: "23/11/2026", expired: false, timed: false, packageLabel: "One Window" };
  assert.deepEqual(spotHeldOf(offer, NOW_MS), { deadlineMs: NOW_MS + 1000, expiresText: "23/11/2026", timed: false, nowMs: NOW_MS });
  assert.equal(spotHeldOf({ ...offer, expired: true }, NOW_MS), null);
  assert.equal(spotHeldOf(null, NOW_MS), null);
  const html = render(fullHome({ spotHeld: null }));
  assert.ok(!html.includes("Spot held") && !html.includes("unpaid-home__strip") && !html.includes("ds-countdown-strip"));
  assert.ok(html.indexOf("A message from Jay") >= 0 && html.includes(SECURE_LABEL));
  // Issue #761: no video link, no card and no placeholder.
  const none = render(fullHome({ welcomeVideo: null }));
  assert.ok(!none.includes("A message from Jay") && !none.includes("will appear here soon") && !none.includes("home-welcome-video"));
});

test("#272 the Preview your portal links: after Waiting for you inside and the market line, before Secure my spot; the 5 areas in order, each opening /player/home?preview=<area>", () => {
  const html = render(fullHome());
  const at = (needle: string) => { const index = html.indexOf(needle); assert.ok(index >= 0, needle); return index; };
  assert.ok(at("ds-lock-grid") < at("unpaid-home__market-line") && at("unpaid-home__market-line") < at("unpaid-home__preview") && at("unpaid-home__preview") < at("ds-primary-action"));
  const card = html.slice(at("unpaid-home__preview"), at("ds-primary-action"));
  assert.ok(card.includes(PREVIEW_CARD_TITLE));
  assert.deepEqual([...card.matchAll(/href="([^"]+)"/g)].map(match => match[1]), ["home", "market", "opportunities", "me", "membership"].map(area => `/player/home?preview=${area}`));
  assert.deepEqual(PREVIEW_AREAS.map(area => area.label), ["Home", "Market", "Opportunities", "Me", "Membership"]);
  assert.ok(!/btn-primary/.test(card), "the preview links are secondary: Secure my spot stays the one gold button");
});

test("#272 the gate picks the body by the address: ?step=onboarding wins, then a known ?preview= area; an unknown area shows the unpaid Home", () => {
  const params = (query: string) => new URLSearchParams(query);
  assert.deepEqual(gateView(params("")), { body: "unpaid" });
  assert.deepEqual(gateView(params("preview=home")), { body: "preview", area: "home" }, "the Home preview is not the unpaid Home");
  assert.deepEqual(gateView(params("preview=market")), { body: "preview", area: "market" });
  assert.deepEqual(gateView(params("preview=membership")), { body: "preview", area: "membership" });
  assert.deepEqual(gateView(params("preview=cv")), { body: "unpaid" }, "unknown area");
  assert.deepEqual(gateView(params("preview=MARKET")), { body: "unpaid" });
  assert.deepEqual(gateView(params("step=onboarding&preview=market")), { body: "payment" });
  assert.equal(previewArea(null), null);
  const gate = (query: string) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { replace: () => undefined } as never },
    createElement(PathnameContext.Provider, { value: "/player/home" }, createElement(SearchParamsContext.Provider, { value: new URLSearchParams(query) as never },
      createElement(UnpaidGate, { home: "HOME", payment: "PAY", previews: { home: "HOME-PREVIEW", market: "MARKET-PREVIEW", me: "ME-PREVIEW" } })))));
  assert.equal(gate(""), "HOME");
  assert.equal(gate("preview=market"), "MARKET-PREVIEW");
  assert.equal(gate("preview=me"), "ME-PREVIEW");
  assert.equal(gate("preview=nope"), "HOME");
  assert.equal(gate("preview=home"), "HOME-PREVIEW");
  assert.equal(gate("preview=opportunities"), "HOME", "a known area with no body built falls back to the unpaid Home");
  assert.equal(gate("preview=market&step=onboarding"), "PAY");
});
