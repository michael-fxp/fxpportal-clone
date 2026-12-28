import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ToastProvider } from "@fxp/design-system";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { OpportunitiesPage } from "../src/components/opportunities-page";
import { OpportunityRequestsAdminCard } from "../src/components/opportunity-requests-admin-card";
import { StrikeWarning, actionsFor } from "../src/components/opportunity-request-actions";
import { RequestPreviewBody } from "../src/components/opportunity-request-preview";
import { requestColumns } from "../src/components/player-requests-panel";
import { buildNav } from "../src/lib/nav";
import { opportunityTab, requestFit, waitingLate, waitingText } from "../src/lib/opportunity-request-queue";
import type { QueueRow, RequestPreview, RequestQueuePage } from "../src/server/opportunity-request-queue";
import type { AdminPlayerRequests, AdminRequest } from "../src/server/opportunity-requests";

/*
 * Issue #862: what staff see on the Player requests tab: the tabs and their counts, the table's cells, the preview, the Not a fit warning and the notes on the player's page.
 * Clicks, focus and the dialogs are checked in a real browser with the verify skill. All people are made up.
 */
Object.assign(globalThis, { React });
const NOW = "2026-11-25T10:00:00.000Z", nowMs = Date.parse(NOW), HOUR = 3_600_000;
const request = (values: Partial<AdminRequest> = {}): AdminRequest => ({
  id: "r1", accountId: "p1", opportunityId: "o1", title: "Sweden · Division 2", detail: "ST · Trial", playerName: "Fia Fit", contactId: "c-1", status: "requested", createdAt: new Date(nowMs - 60 * HOUR).toISOString(), statusAt: new Date(nowMs - 60 * HOUR).toISOString(),
  stage: "requested", stageLabel: "Requested", deadlineAt: null, matched: false, source: "player", guardianName: null, opportunityState: "open", ...values,
});
const role = { levelTier: "Semi Pro", passport: "any", ageMin: 18, ageMax: 23 } as const;
const fit = requestFit(role, { positions: ["ST"], passport: "Non-EU", tier: "Amateur", age: 21 });
const row = (values: Partial<QueueRow> = {}): QueueRow => ({ ...request(values), fit, passportNeed: "any", mismatches: 0, paused: false, unpaid: false, locked: [], ...values });
const cell = (key: string, value: QueueRow) => renderToStaticMarkup(createElement("div", null, requestColumns(NOW).find(column => column.key === key)!.render(value)));
const inApp = (view: React.ReactElement, query = "") => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(PathnameContext.Provider, { value: "/opportunities" },
  createElement(SearchParamsContext.Provider, { value: new URLSearchParams(query) as never }, createElement(ToastProvider, null, view)))));

test("AC1, AC21, AC26: the address decides the tab, and a link sent before the tabs still finds the request", () => {
  const tab = (query: string) => opportunityTab(new URLSearchParams(query));
  assert.deepEqual([tab(""), tab("tab=log"), tab("tab=requests"), tab("tab=partners"), tab("tab=nonsense")], ["log", "log", "requests", "partners", "log"]);
  assert.deepEqual([tab("request=r1"), tab("tab=requests&request=r1"), tab("tab=partners&request=r1")], ["requests", "requests", "partners"]);
});

test("AC1: three tabs with their live counts, and only the chosen one is drawn", () => {
  const queue: RequestQueuePage = { rows: [row()], total: 1, page: 1, pages: 1, size: 25, countries: ["SE"], now: NOW };
  const page = (query: string) => inApp(createElement(OpportunitiesPage, { initial: [], counts: {}, work: { requests: 7, partners: 3 }, queue, fromPartners: [] }), query);
  const log = page(""), requests = page("tab=requests");
  assert.match(log, /<h1>Opportunities<\/h1>/);
  assert.match(log, /aria-label="Opportunities log, 0 open"/); assert.match(log, /aria-label="Player requests, 7 unanswered"/); assert.match(log, /aria-label="From partners, 3 to decide"/);
  assert.match(log, /Add opportunity/); assert.doesNotMatch(log, /Fia Fit/);
  assert.match(requests, /Fia Fit/); assert.doesNotMatch(requests, /Add opportunity/);
  assert.match(requests, />Review</); assert.match(requests, /aria-label="More actions for Fia Fit, Sweden · Division 2"/);
  assert.match(page("tab=partners"), /No opportunities from partners yet\./);
});

test("AC8: the sidebar item is Opportunities, with the unanswered requests and the undecided partner submissions, for Admins and Recruitment staff only", () => {
  const item = (user: Record<string, unknown>, counts: Record<string, number>) => buildNav(user as unknown as Parameters<typeof buildNav>[0], counts).flatMap(group => group.items).find(entry => entry.href === "/opportunities");
  for (const user of [{ id: "a", role: "admin", status: "active", hubs: [] }, { id: "s", role: "staff", status: "active", hubs: ["recruitment"] }]) {
    assert.deepEqual([item(user, { opportunityWork: 5 })?.label, item(user, { opportunityWork: 5 })?.badge], ["Opportunities", 5]);
    assert.ok(!item(user, { opportunityWork: 0 })?.badge, "none waits: no badge");
  }
  assert.equal(item({ id: "c", role: "staff", status: "active", hubs: ["creatives"] }, { opportunityWork: 5 }), undefined);
});

test("AC18, AC19, AC23: the row says Unpaid, Guardian, Matched and the opportunity's state", () => {
  const player = cell("player", row({ unpaid: true, guardianName: "Gwen Guardian", source: "guardian", locked: ["Membership completed"] }));
  assert.match(player, />Unpaid</); assert.match(player, /title="Sent by Gwen Guardian"[^>]*>Guardian</); assert.match(player, />Locked</);
  assert.doesNotMatch(cell("player", row()), /Unpaid|Guardian|Locked/);
  for (const stage of ["requested", "sent_to_club", "club_responded", "interested", "not_interested", "no_response", "not_a_fit", "closed"] as const) assert.match(cell("opportunity", row({ stage, matched: true })), /ds-tone-chip[^>]*gold[^>]*>Matched</, stage);
  assert.match(cell("opportunity", row({ opportunityState: "archived" })), />Archived</); assert.match(cell("opportunity", row({ opportunityState: "closed" })), />Closed</);
  assert.doesNotMatch(cell("opportunity", row()), /Matched|Archived|Closed/);
});

test("AC2: the stage cell uses the filter's short names, with the reply deadline under it, so the row's actions stay in view", () => {
  const html = cell("stage", row({ stage: "club_responded", stageLabel: "Matched, waiting for the player", deadlineAt: NOW }));
  assert.match(html, />Club responded</); assert.match(html, /answer by 25 Nov, 10:00 UTC/); assert.doesNotMatch(html, /waiting for the player/);
  assert.doesNotMatch(cell("stage", row()), /answer by/);
});

test("AC24: an unanswered request is highlighted from 48 hours, not before; an answered one shows its date", () => {
  const waiting = (hours: number) => cell("waiting", row({ createdAt: new Date(nowMs - hours * HOUR).toISOString() }));
  assert.match(waiting(48), /danger[^>]*>Waiting 2 d</); assert.match(waiting(75), /danger[^>]*>Waiting 3 d 3 h</);
  assert.doesNotMatch(waiting(47.9), /danger/); assert.match(waiting(47.9), /Waiting 1 d 23 h/);
  assert.match(cell("waiting", row({ status: "sent_to_club", stage: "sent_to_club", statusAt: "2026-11-02T09:00:00.000Z" })), /<time dateTime="2026-11-02T09:00:00\.000Z">2 Nov/);
  assert.deepEqual([waitingText(NOW, nowMs), waitingLate(NOW, nowMs)], ["under 1 h", false]);
});

test("the fit is judged fact by fact, and an unknown fact is not a mismatch", () => {
  assert.deepEqual([fit.levelState, fit.passportState, fit.ageState, fit.ageRange], ["off", "ok", "ok", "18 to 23"]);
  const unknown = requestFit({ ...role, passport: "eu" }, { positions: [], passport: "", tier: null, age: null });
  assert.deepEqual([unknown.levelState, unknown.passportState, unknown.ageState], ["unknown", "unknown", "unknown"]);
  assert.equal(requestFit({ ...role, passport: "eu" }, { positions: [], passport: "Non-EU", tier: "Semi Pro", age: 30 }).passportState, "off");
  assert.match(cell("fit", row({ mismatches: 2 })), /Amateur, below minimum/);
});

test("issue #844: a range is drawn in the Fit cell and the preview's Level vs minimum, with the verdict of its upper end", () => {
  const ranged = (from: "Amateur", to: "Entry Semi Pro" | "Semi Pro") => requestFit(role, { positions: [], passport: "", tier: to, age: null }, { from, to });
  assert.match(cell("fit", row({ fit: ranged("Amateur", "Semi Pro") })), /success[^>]*title="Minimum level: Semi Pro"[^>]*>Amateur to Semi Pro</);
  assert.match(cell("fit", row({ fit: ranged("Amateur", "Entry Semi Pro") })), /danger[^>]*>Amateur to Entry Semi Pro, below minimum</);
  const html = body(preview({ fit: ranged("Amateur", "Semi Pro") }));
  assert.match(html, /Level vs minimum[\s\S]*?Amateur to Semi Pro[\s\S]*?At or above[\s\S]*?Minimum: Semi Pro/);
});

test("AC13: a closed request offers no action; the others offer every status but their own", () => {
  assert.deepEqual(actionsFor(request({ status: "closed", stage: "closed" })), []);
  assert.deepEqual(actionsFor(request()), ["sent_to_club", "not_a_fit", "closed"]);
  assert.deepEqual(actionsFor(request({ status: "sent_to_club", stage: "sent_to_club" })), ["club_responded", "not_a_fit", "closed"]);
  assert.deepEqual(actionsFor(request({ status: "sent_to_club", stage: "interested" })), ["not_a_fit", "closed"]);
});

test("AC4: the Not a fit warning counts the strikes and turns red on the third", () => {
  const warning = (mismatches: number, paused = false) => renderToStaticMarkup(createElement(StrikeWarning, { mismatches, paused }));
  assert.match(warning(0), /Strike 1 of 3/); assert.match(warning(1), /Strike 2 of 3/);
  assert.match(warning(2), /Strike 3 of 3: requests will pause/); assert.match(warning(2), /error/); assert.doesNotMatch(warning(1), /error|will pause/);
  assert.match(warning(3, true), /already paused/);
});

const preview = (values: Partial<RequestPreview> = {}, asked: Partial<AdminRequest> = {}): RequestPreview => ({
  request: request(asked), role: { id: "o1", country: "SE", levelTier: "Semi Pro", positions: ["ST"], kind: "trial", opportunityOn: "2026-12-01", passport: "any", division: "Division 2", ageMin: 18, ageMax: 23, timing: null, salary: null, perks: null, requirements: null,
    status: "open", archived: false } as unknown as RequestPreview["role"],
  fit, positions: ["ST"], mismatches: 1, pause: { paused: false, reason: null, automatic: false, pausedAt: null }, unpaid: false, locks: [], cvHref: "/cv/c-1", videoHref: "https://youtu.be/abc", transfermarktHref: null, now: NOW,
  history: [{ id: "d1", at: NOW, title: "Set to Not a fit", by: "Rae Recruit", note: "Too slow for this club", status: "not_a_fit" }, { id: "created", at: NOW, title: "Requested", by: "Gwen Guardian (guardian)", note: null, status: null }], ...values,
});
const body = (value: RequestPreview) => renderToStaticMarkup(createElement(RequestPreviewBody, { preview: value }));

test("AC3, AC14, AC19, AC20: the preview shows the fit, the links and the history with its internal note", () => {
  const html = body(preview({}, { guardianName: "Gwen Guardian", source: "guardian" }));
  for (const text of ["Level vs minimum", "Below minimum", "Minimum: Semi Pro", "Passport fit", "Age range", "1 of 3", "Too slow for this club", "Rae Recruit", "Sent by guardian: Gwen Guardian", "Gwen Guardian (guardian)"]) assert.ok(html.includes(text), text);
  assert.match(html, /href="\/cv\/c-1" target="_blank" rel="noopener noreferrer"/); assert.match(html, /href="https:\/\/youtu\.be\/abc"/); assert.doesNotMatch(html, /api\/cv-review/);
  assert.match(html, /href="\/players\/c-1\?open=requests#opportunity-requests"/);
  assert.match(body(preview({ cvHref: null, videoHref: null })), /No CV to show\..*No video link\./);
});

test("AC3, AC10 to AC12, AC18: the banners say what blocks the request before the click", () => {
  const html = body(preview({ locks: [{ reason: "membership_completed", line: "Requests locked: membership completed" }], pause: { paused: true, reason: "Three mismatches", automatic: true, pausedAt: NOW } }));
  assert.match(html, /Requests locked: membership completed/); assert.match(html, /Requests paused automatically/); assert.match(html, /Three mismatches/);
  assert.match(body(preview({}, { opportunityState: "archived" })), /This opportunity is archived.*cannot be sent to the club/);
  assert.match(body(preview({}, { opportunityState: "closed" })), /This opportunity is closed.*can still send/);
  assert.match(body(preview({ unpaid: true })), /Balance not paid in full/);
  assert.doesNotMatch(body(preview({}, { status: "closed", stage: "closed", opportunityState: "archived" })), /cannot be sent to the club/, "a closed request has nothing left to send");
});

test("AC4, AC14: the player's page has the same actions, the marks and the notes under the request they belong to", () => {
  const data = { requests: [request({ status: "not_a_fit", stage: "not_a_fit", stageLabel: "Not a fit", matched: true }), request({ id: "r2", status: "closed", stage: "closed", stageLabel: "Closed", title: "Norway" })], pause: { paused: false, reason: null, automatic: false, pausedAt: null },
    mismatches: 1, notes: [{ id: "d1", requestId: "r1", at: NOW, from: "requested", status: "not_a_fit", note: "Too slow for this club", by: "Rae Recruit" }], locked: null, lockReason: null, lockReasons: [],
    record: { guarantee: { status: "active", changedAt: null, reason: null }, presentations: [], declines: [], matchable: [] } } as unknown as AdminPlayerRequests;
  const html = inApp(createElement(OpportunityRequestsAdminCard, { contactId: "c-1", data })), [first, second] = html.split("Norway");
  assert.match(first, />Matched</); assert.match(first, /Send to club/); assert.match(first, />Close request</); assert.match(html, /id="opportunity-requests"/); assert.match(first, /Not a fit: internal note/); assert.match(first, /Too slow for this club/); assert.match(first, /Rae Recruit/);
  assert.doesNotMatch(second.split("</ul>")[0], /Send to club|internal note|<button/, "a closed request is read-only");
});
