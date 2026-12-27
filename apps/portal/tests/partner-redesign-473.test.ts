import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { localTableRows } from "../src/hooks/use-local-table";
import { PARTNER_PLAYER_FIELDS, partnerLevelTone, partnerPassportTone, partnerPlayerSearchText } from "../src/lib/partner-portal";
import type { PartnerPlayer } from "../src/lib/partner-portal";
import { PARTNER_PASSPORT_TONE, submissionPositions, submissionSearchText } from "../src/lib/partner-opportunities";
import type { PartnerSubmission } from "../src/lib/partner-opportunities";
import { PartnerHome, PartnerPlayerDetail } from "../src/components/partner-home";
import { PartnerPlayerView } from "../src/components/partner-player";
import { PartnerOpportunities, PartnerSubmissionList } from "../src/components/partner-opportunities";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Issue #473: the Partner Portal redesign. My players is a search and one paged table (20 a page) whose Open shows the player in a modal; the direct player page has the
 * same layout; Opportunities is a search, New opportunity and one paged table (10 a page) with the decline reason under a declined row. Only `PartnerPlayer` fields.
 */
const ref = (n: number) => n.toString(16).padStart(32, "0");
const player = (n: number, extra: Partial<PartnerPlayer> = {}): PartnerPlayer =>
  ({ ref: ref(n), name: `Player ${String(n).padStart(2, "0")}`, position: "Striker", age: 20, passport: "EU", level: "Semi Pro", cv: false, video: false, ...extra });
const ana = player(1, { name: "Ana Striker", cv: true, video: true, level: "Entry Pro" });
const bo = player(2, { name: "Bo Keeper", position: "Goalkeeper", passport: "Non-EU", level: "Amateur" });
const submission = (n: number, extra: Partial<PartnerSubmission> = {}): PartnerSubmission => ({
  id: `s${n}`, createdAt: `2026-12-${String(n % 28 + 1).padStart(2, "0")}T10:00:00Z`, country: "PT", team: `Team ${n}`, positions: ["ST", "LW"], passport: "any", kind: "trial",
  levelTier: "Semi Pro", offer: "EUR 2,000", notes: null, status: "submitted", declineReason: null, ...extra,
});
const declined = submission(1, { team: "UD Sierra Alta", country: "ES", positions: ["GK"], passport: "non_eu", status: "declined", declineReason: "Outside the leagues we cover." });
const published = submission(2, { team: "CD Norte", passport: "eu", kind: "signing", levelTier: "Entry Pro", status: "published" });
const rowsOf = (html: string) => html.match(/<tbody>.*<\/tbody>/)?.[0].match(/<tr[ >]/g)?.length ?? 0;

test("My players: a search and one table with Player, Age, Passport, Level, CV, Video and Open; 20 rows a page in the compact footer", () => {
  const players = [ana, bo, ...Array.from({ length: 23 }, (_, index) => player(index + 3))];
  const html = renderToStaticMarkup(h(PartnerHome, { players }));
  assert.match(html, /type="search"[^>]*placeholder="Search players"|placeholder="Search players"[^>]*type="search"/);
  for (const header of ["Player", "Age", "Passport", "Level", "CV", "Video"]) assert.match(html, new RegExp(`<th( class="[^"]*")? scope="col">${header}</th>`));
  assert.match(html, /<th scope="col" class="ds-table-actions"><span class="sr-only">Actions<\/span><\/th>/);
  assert.equal(rowsOf(html), 20, "20 rows on page 1");
  assert.match(html, /ds-table-footer--compact/);
  assert.match(html, /Showing 1–20 of 25 players/);
  assert.match(html, /aria-label="Page 2"/);
  assert.match(html, /aria-label="Open Ana Striker"/, "Open names the player");
  assert.doesNotMatch(html, /Welcome|ds-home-greeting/, "no greeting any more");
  assert.ok(!html.includes("/cv/") && !html.includes("/card/"));
});

test("My players: chips and badges carry words; Passport EU blue, Non-EU amber; Level Entry Pro gold, Semi Pro and High Semi Pro green", () => {
  const html = renderToStaticMarkup(h(PartnerHome, { players: [ana, bo] }));
  assert.match(html, /CV ready/); assert.match(html, /Video ready/); assert.match(html, /CV not available/); assert.match(html, /Video not ready/);
  assert.deepEqual([partnerPassportTone("EU"), partnerPassportTone("Non-EU"), partnerPassportTone("")], ["info", "warning", "neutral"]);
  assert.deepEqual([partnerLevelTone("Entry Pro"), partnerLevelTone("High Semi Pro"), partnerLevelTone("Semi Pro"), partnerLevelTone("Amateur")], ["gold", "success", "success", "neutral"]);
  assert.match(html, /<small>Goalkeeper<\/small>/, "the position under the name");
});

test("My players search: name, position, passport and level, never the ref; the empty states differ for no players and no match", () => {
  const players = [ana, bo];
  const find = (search: string) => localTableRows(players, { text: partnerPlayerSearchText, search }).map(item => item.name);
  assert.deepEqual(find("keeper"), ["Bo Keeper"]);
  assert.deepEqual(find("non-eu"), ["Bo Keeper"]);
  assert.deepEqual(find("entry pro"), ["Ana Striker"]);
  assert.deepEqual(find("ana"), ["Ana Striker"]);
  assert.deepEqual(find(ref(1)), [], "the ref is not searchable");
  assert.match(renderToStaticMarkup(h(PartnerHome, { players: [] })), /No players are assigned to you yet/);
});

test("the player detail: 4 facts on one strip, the CV and the video side by side, empty states when missing; no Download CV (Brief §13.3)", () => {
  const full = renderToStaticMarkup(h(PartnerPlayerDetail, { player: ana }));
  assert.match(full, /<dl class="ds-fact-strip" aria-label="Player facts">/);
  for (const label of ["Position", "Age", "Passport", "Level"]) assert.match(full, new RegExp(`<dt>${label}</dt>`));
  assert.match(full, /class="partner-player__media"/);
  assert.match(full, new RegExp(`<video class="ds-club-highlight__video" src="/api/partner/players/${ana.ref}/video"`));
  assert.doesNotMatch(full, /ds-empty-panel/);
  const empty = renderToStaticMarkup(h(PartnerPlayerDetail, { player: bo }));
  assert.match(empty, /<p class="ds-empty-panel__title">CV unavailable<\/p><p class="ds-empty-panel__text">The CV of this player is not available yet.<\/p>/);
  assert.match(empty, /<p class="ds-empty-panel__title">Video not ready<\/p><p class="ds-empty-panel__text">The highlight video of this player is not ready yet.<\/p>/);
  assert.doesNotMatch(empty, /<video/);
  assert.doesNotMatch(full, /Download|download=|\?download/, "the partner CV stays view-only (plan 0113)");
});

test("the direct player page uses the same layout, with the back link and no Download CV", () => {
  const html = renderToStaticMarkup(h(PartnerPlayerView, { player: ana }));
  assert.match(html, /href="\/partner"/); assert.match(html, /ds-fact-strip/); assert.match(html, /partner-player__media/); assert.doesNotMatch(html, /Download/);
});

test("Opportunities: a search and New opportunity above one table with Team, Country, Positions, Type & Tier, Passport, Submitted and Status; 10 a page", () => {
  const submissions = [declined, published, ...Array.from({ length: 13 }, (_, index) => submission(index + 3))];
  const html = renderToStaticMarkup(h(AppRouterContext.Provider, { value: {} as never }, h(PartnerOpportunities, { countries: [], submissions })));
  assert.match(html, /placeholder="Search opportunities"/);
  assert.match(html, /<button[^>]*>.*?New opportunity<\/button>/);
  for (const header of ["Team", "Country", "Positions", "Type &amp; Tier", "Passport", "Submitted"]) assert.match(html, new RegExp(`<th( class="[^"]*")? scope="col">${header}</th>`));
  assert.match(html, /<th class="partner-cell--end" scope="col">Status<\/th>/);
  assert.match(html, /Showing 1–10 of 15 opportunities/);
  assert.match(html, /ds-table-footer--compact/);
  assert.doesNotMatch(html, /<form/, "the form is in the modal, not on the page");
  assert.doesNotMatch(html, /EUR 2,000/, "the offer is not a column");
});

test("Opportunities: a declined row has its reason on a line under it; the other rows have none; statuses and passport chips carry words", () => {
  const html = renderToStaticMarkup(h(PartnerSubmissionList, { submissions: [declined, published, submission(3)] }));
  assert.equal(html.match(/class="ds-table-subrow"/g)?.length, 1);
  assert.match(html, /<tr data-has-subrow="true"><td class="partner-cell--strong">UD Sierra Alta<\/td>.*?<\/tr><tr class="ds-table-subrow"><td colSpan="7"><div class="ds-table-subrow__body">Reason: Outside the leagues we cover.<\/div>/);
  for (const words of ["Declined", "Published", "Under review", "Non EU ok", "EU only", "Any passport", "Direct signing", "Entry Pro", "Spain", "Goalkeeper", "2026-12-02"]) assert.ok(html.includes(words), words);
  assert.deepEqual(PARTNER_PASSPORT_TONE, { eu: "info", non_eu: "warning", any: "neutral" });
  assert.equal(submissionPositions(["ST", "LW"]), "Striker, Left Winger");
  assert.match(renderToStaticMarkup(h(PartnerSubmissionList, { submissions: [] })), /You have not sent an opportunity yet/);
  assert.match(renderToStaticMarkup(h(PartnerSubmissionList, { submissions: [published], search: "zz" })), /No opportunities match your search/);
});

test("Opportunities search: team, country, positions, type, tier, passport, status and decline reason; the sub-row follows its row", () => {
  const rows = [declined, published, submission(3)];
  const find = (search: string) => localTableRows(rows, { text: submissionSearchText, search }).map(row => row.team);
  assert.deepEqual(find("sierra"), ["UD Sierra Alta"]);
  assert.deepEqual(find("spain"), ["UD Sierra Alta"]);
  assert.deepEqual(find("goalkeeper"), ["UD Sierra Alta"]);
  assert.deepEqual(find("leagues we cover"), ["UD Sierra Alta"]);
  assert.deepEqual(find("declined"), ["UD Sierra Alta"]);
  assert.deepEqual(find("direct signing"), ["CD Norte"]);
  assert.deepEqual(find("eu only"), ["CD Norte"]);
  assert.deepEqual(find("under review"), ["Team 3"]);
  const html = renderToStaticMarkup(h(PartnerSubmissionList, { submissions: rows, search: "sierra" }));
  assert.match(html, /Reason: Outside the leagues we cover\./);
  assert.match(html, /Showing 1–1 of 1 opportunity/);
});

test("the New opportunity modal: 2 + 3 column rows, a 3-column position grid capped at 4 with its counter, Cancel and Send; the API contract is unchanged", () => {
  const source = readFileSync(new URL("../src/components/partner-opportunities.tsx", import.meta.url), "utf8");
  assert.match(source, /<ChipToggleGroup label=\{COPY\.positions\} options=\{POSITION_CHIPS\} value=\{draft\.positions\} max=\{OPPORTUNITY_POSITIONS_MAX\} layout="grid"/);
  assert.match(source, /partner-form-row--2/); assert.match(source, /partner-form-row--3/);
  assert.match(source, /COPY\.positionsPicked\(draft\.positions\.length\)/);
  assert.match(source, /labelAside=\{<ToneChip tone="neutral">\{COPY\.staffOnly\}<\/ToneChip>\}/);
  assert.match(source, /fetch\("\/api\/partner\/opportunities", \{ method: "POST"/);
  assert.match(source, /icon="paper-plane"/);
});

test("partner HTML keeps to the allow-list: no /cv/ or /card/ link, no contact field names", () => {
  const html = [renderToStaticMarkup(h(PartnerHome, { players: [ana, bo] })), renderToStaticMarkup(h(PartnerPlayerView, { player: ana })), renderToStaticMarkup(h(PartnerPlayerDetail, { player: bo }))].join("");
  assert.ok(!html.includes("/cv/") && !html.includes("/card/"));
  assert.deepEqual(Object.keys(ana).sort(), [...PARTNER_PLAYER_FIELDS].sort());
  for (const word of ["email", "phone", "whatsapp", "contactid", "guardian"]) assert.ok(!html.toLowerCase().includes(word), word);
});
