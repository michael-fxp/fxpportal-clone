import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { matchOpportunities, opportunityCard } from "../src/lib/opportunities";
import type { Opportunity } from "../src/lib/opportunities";
import { PREPARATION_MESSAGE, SPRING_MESSAGE, regionCountdown, windowMessage } from "../src/lib/window-dates";
import { REGIONS, regionMapping, regionOf } from "../src/lib/regions";
import type { WindowRow } from "../src/lib/window-dates";
import { UnpaidHomeView } from "../src/components/unpaid-home";
import { planProfile } from "../src/server/unpaid-home";
import { levelTier } from "../src/lib/registration";

/* Issue #179: the unpaid player's journey. The three tests the issue asks for: the opportunity matching filter, the countdown message by date, no club name or salary rendered. */
Object.assign(globalThis, { React });

const TODAY = "2026-11-23";
const row = (id: string, patch: Partial<Opportunity> = {}): Opportunity => ({ id, country: "SE", levelTier: "Semi pro", position: "CM", kind: "trial", opportunityOn: "2026-11-01", passport: "any", archived: false, ...patch });

test("opportunity matching: not archived, last 60 days, the player's position, tier and passport; newest first, at most 3", () => {
  const rows = [
    row("old", { opportunityOn: "2026-09-23" }), row("edge", { opportunityOn: "2026-09-24" }), row("future", { opportunityOn: "2026-11-24" }),
    row("archived", { archived: true }), row("other-position", { position: "ST" }), row("other-tier", { levelTier: "Mid pro" }),
    row("eu-only", { passport: "eu", opportunityOn: "2026-11-20" }), row("non-eu", { passport: "non_eu", opportunityOn: "2026-11-21" }),
    row("today", { opportunityOn: TODAY }), row("a", { opportunityOn: "2026-11-10" }),
  ];
  const ids = (player: Parameters<typeof matchOpportunities>[1]) => matchOpportunities(rows, player, TODAY).map(item => item.id);
  // A full name from GHL matches the code; newest first, three at most.
  assert.deepEqual(ids({ positions: ["Central Midfielder"], passport: "Non-EU", tier: "Semi pro" }), ["today", "non-eu", "a"]);
  assert.deepEqual(ids({ positions: ["CM"], passport: "EU", tier: "Semi pro" }), ["today", "eu-only", "a"]);
  // An unknown passport sees only "any" rows; the 60-day edge is in, day 61 is out.
  assert.deepEqual(matchOpportunities(rows.filter(item => item.id !== "today" && item.id !== "a"), { positions: ["CM"], passport: "", tier: "Semi pro" }, TODAY).map(item => item.id), ["edge"]);
  // No tier or no position: nothing.
  assert.deepEqual(ids({ positions: ["CM"], passport: "EU", tier: null }), []);
  assert.deepEqual(ids({ positions: [], passport: "EU", tier: "Semi pro" }), []);
  assert.deepEqual(ids({ positions: ["ST", "CM"], passport: "Non-EU", tier: "Mid pro" }), ["other-tier"]);
});

test("opportunities, issue #202: the ticked regions rank first (before the cut to 3), newest first in each group; a country with no region goes second", () => {
  const player = { positions: ["CM"], passport: "EU" as const, tier: "Semi pro" as const };
  const rows = [
    row("us-1", { country: "US", opportunityOn: "2026-11-20" }), row("us-2", { country: "US", opportunityOn: "2026-11-19" }), row("us-3", { country: "US", opportunityOn: "2026-11-18" }),
    row("no-region", { country: "BR", opportunityOn: "2026-11-21" }), row("se-old", { country: "SE", opportunityOn: "2026-10-01" }), row("de-old", { country: "DE", opportunityOn: "2026-09-30" }),
  ];
  const ids = (regions: string[], mapping?: Parameters<typeof matchOpportunities>[4]) => matchOpportunities(rows, player, TODAY, regions, mapping).map(item => item.id);
  assert.deepEqual(ids(["scandinavia"]), ["se-old", "no-region", "us-1"]);
  assert.deepEqual(ids(["scandinavia", "central_europe"]), ["se-old", "de-old", "no-region"]);
  assert.deepEqual(ids(["western_europe"]), ["no-region", "us-1", "us-2"], "Germany is in Central Europe, not Western Europe (#243)");
  // An admin override (#201) moves a country into a ticked region.
  assert.deepEqual(ids(["asia"], regionMapping(new Map([["BR", "asia"]]))), ["no-region", "us-1", "us-2"]);
});

test("opportunities, issue #202: the filter still applies before ranking", () => {
  const player = { positions: ["CM"], passport: "Non-EU" as const, tier: "Semi pro" as const };
  const rows = [
    row("us", { country: "US", opportunityOn: "2026-11-20" }), row("se-tier", { levelTier: "Mid pro" }), row("se-eu", { passport: "eu" }), row("se-st", { position: "ST" }),
    row("se-archived", { archived: true }), row("se-61", { opportunityOn: "2026-09-23" }), row("se", { opportunityOn: "2026-10-01" }),
  ];
  assert.deepEqual(matchOpportunities(rows, player, TODAY, ["scandinavia"]).map(item => item.id), ["se", "us"]);
});

test("opportunities, issue #202: no regions, or all 8 (a saved Open to anywhere, #243), keep newest first", () => {
  const player = { positions: ["CM"], passport: "EU" as const, tier: "Semi pro" as const };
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

test("#201 countdown by target regions (#243: the 8): soonest across regions (A5), all 8, regions with no country, no regions saved, an admin override", () => {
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
  // One region: Estonia's January close is the soonest in Scandinavia (the Baltics stay in Scandinavia).
  assert.equal(at(["scandinavia"]).text, "84 days until the January window closes in Estonia.");
  // A5: Scandinavia + Central and Western Europe: the soonest is in another region; Germany and France tie on the date, Confirmed wins.
  assert.deepEqual(at(["scandinavia", "central_europe", "western_europe"]), { rule: 1, text: "71 days until the January window closes in Germany.", date: { label: "Closes", on: "2027-02-02", about: false, window: "Winter" } });
  assert.equal(at(["western_europe"]).text, "71 days until the January window closes in France.");
  // All 8 (a saved Open to anywhere): every country in a region; Brazil (in no region) is not a candidate.
  assert.equal(regionOf("BR"), null);
  assert.equal(at(REGIONS.map(item => item.value)).text, "71 days until the January window closes in Germany.");
  // Ticked regions with no Window Dates country: the All other leagues rows, as with no country.
  assert.deepEqual(at(["asia"]), windowMessage({ today: TODAY, country: null, rows }));
  // No regions saved (older plans): the target country, as before #201.
  assert.deepEqual(at([]), windowMessage({ today: TODAY, country: "SE", rows }));
  assert.equal(at([], code, null).text, PREPARATION_MESSAGE);
  // An admin override wins over the code map: Germany moved to no region, Brazil to North America.
  const edited = regionMapping(new Map([["DE", null], ["BR", "north_america"]]));
  assert.equal(at(["scandinavia", "central_europe", "western_europe"], edited).text, "71 days until the January window closes in France.");
  assert.equal(at(["north_america"], edited).text, "48 days until the January window closes in Brazil.");
});

test("no club name and no salary rendered: an opportunity card shows only country, level, position, trial or signing, and month", () => {
  // A stored row with extra fields (a club, a salary) never reaches the card: the card is built from the five fields only.
  const stored = { ...row("o1", { kind: "signing", opportunityOn: "2026-11-05" }), club: "Secret FC", salary: "€9,999 a month" } as Opportunity;
  const card = opportunityCard(stored);
  assert.deepEqual(card, { id: "o1", country: "Sweden", level: "Semi pro", position: "Central Midfielder", kind: "Signing", month: "November 2026" });
  const html = renderToStaticMarkup(createElement(UnpaidHomeView, { home: {
    videoUrl: null, countdown: windowMessage({ today: TODAY, country: null, rows: [] }),
    cv: { name: "Sam Player", position: "Central Midfielder", nationality: "Canada", level: "Semi pro" }, opportunities: [card], results: [],
  } }));
  for (const forbidden of ["Secret FC", "9,999", "€", /salary/i, /\bclub name\b/i, /your opportunities/i]) assert.ok(typeof forbidden === "string" ? !html.includes(forbidden) : !forbidden.test(html), String(forbidden));
  assert.ok(html.includes("Recent opportunities shared with FXP players."));
  assert.ok(html.includes("Signing · Central Midfielder") && html.includes("Sweden · Semi pro · November 2026"));
  assert.ok(html.includes("Complete your payment"), "the payment is the main button");
  assert.ok(html.includes("Sam Player") && html.includes("Goes live to clubs when your payment lands"));
});

test("#194 closer profile: profile_json read null-safe (older plans, bad JSON), passports split, positions kept; level tiers shared with the closer form", () => {
  assert.deepEqual(planProfile(null), { nationality: "", passports: [], positions: [], dateOfBirth: "" });
  assert.deepEqual(planProfile("not json"), { nationality: "", passports: [], positions: [], dateOfBirth: "" });
  assert.deepEqual(planProfile(JSON.stringify({ dateOfBirth: "2004-01-02", nationality: " Irish ", passports: "Ireland, Canada", positions: ["CM", "", 7] })),
    { nationality: "Irish", passports: ["Ireland", "Canada"], positions: ["CM"], dateOfBirth: "2004-01-02" });
  assert.equal(levelTier("  semi   PRO "), "Semi pro");
  assert.equal(levelTier("Top flight"), null);
});
