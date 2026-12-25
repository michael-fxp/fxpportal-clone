import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { openWindows, windowEndsOn } from "../src/lib/pathway";
import {
  DATE_FORMAT_ERROR, DATE_ORDER_ERROR, NO_ANSWER, NOT_SURE, WINDOW_QUESTION, adminWindowBlock, alertState, datesInput, isDoubleWindow, plannedWindow2, prefillProgramEnd, preferredLabel,
  programOf, validDate, windowAlert, windowDays, windowOptions,
} from "../src/lib/player-windows";
import type { WindowAlert, WindowRow } from "../src/lib/player-windows";
import { describeRow } from "../src/lib/activity-log";
import { DoubleWindowAlert } from "../src/components/double-window-alert";
import { WindowsAdminCard } from "../src/components/windows-admin-card";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/* Issue #141: the Double Window alert's pure rules and its markup. */

test("Early ends on 31 March and Mid on 30 September; the options are the next two open windows and Not sure yet", () => {
  assert.equal(windowEndsOn("2027-01"), "2027-03-31");
  assert.equal(windowEndsOn("2027-07"), "2027-09-30");
  assert.equal(windowEndsOn("2027-03"), "");
  const values = (today: string) => windowOptions(today).map(option => option.value);
  assert.deepEqual(values("2027-03-31"), ["2027-01", "2027-07", NOT_SURE], "31 March: Early of that year is still an option");
  assert.deepEqual(values("2027-04-01"), ["2027-07", "2028-01", NOT_SURE], "1 April: it is not");
  assert.deepEqual(values("2027-09-30"), ["2027-07", "2028-01", NOT_SURE], "30 September: Mid is still an option");
  assert.deepEqual(values("2027-10-01"), ["2028-01", "2028-07", NOT_SURE], "1 October: it is not");
  assert.deepEqual(windowOptions("2027-04-01").map(option => option.label), ["Mid 2027 (Jun to Sep)", "Early 2028 (Jan to Mar)", "Not sure yet"]);
  assert.deepEqual(openWindows("2026-12-15", 1).map(option => option.label), ["Early 2027 (Jan to Mar)"]);
});

test("the player's finished first window is never offered as the next one, although it stays open until 31 March", () => {
  const values = (window1: string | null, first: string, today: string) => windowAlert("sub-1", row({ firstWindowEndsOn: first, programEndsOn: "2028-06-30" }), null, today, window1)!.options.map(option => option.value);
  assert.deepEqual(values("2027-01", "2027-01-31", "2027-02-01"), ["2027-07", "2028-01", NOT_SURE], "the plan's first window is Early 2027");
  assert.deepEqual(values(null, "2027-01-31", "2027-02-01"), ["2027-07", "2028-01", NOT_SURE], "no pathway: the window of the end date");
  assert.deepEqual(values("2027-07", "2027-08-31", "2027-09-01"), ["2028-01", "2028-07", NOT_SURE], "Mid 2027 is done in September");
  assert.deepEqual(values("2026-07", "2026-12-31", "2027-02-01"), ["2027-01", "2027-07", NOT_SURE], "a later window that is still open stays an option");
});

test("days to the program end count whole UTC days and never go below 0", () => {
  assert.equal(windowDays("2027-03-17", "2027-02-01"), 44);
  assert.equal(windowDays("2027-02-02", "2027-02-01"), 1);
  assert.equal(windowDays("2027-02-01", "2027-02-01"), 0);
  assert.equal(windowDays("2026-12-01", "2027-02-01"), 0);
  assert.equal(windowDays("2028-03-01", "2028-02-28"), 2, "a leap day counts");
});

test("dates must be real calendar dates", () => {
  assert.ok(validDate("2028-02-29"));
  for (const value of ["2027-02-30", "2027-13-01", "27-01-01", "2027-1-1", "", null, 20270101]) assert.equal(validDate(value), false, String(value));
});

test("the program end pre-fills from activation plus 18 months, on the month's last day when needed", () => {
  assert.equal(prefillProgramEnd("2026-05-10T09:00:00.000Z"), "2027-11-10");
  assert.equal(prefillProgramEnd("2026-08-31T23:00:00.000Z"), "2028-02-29");
  assert.equal(prefillProgramEnd("2025-08-31T10:00:00.000Z"), "2027-02-28");
  assert.equal(prefillProgramEnd(null), null);
  assert.equal(prefillProgramEnd("not a date"), null);
});

test("eligibility: two_window plan, or with no plan the Double Window answer; never purged", () => {
  assert.ok(isDoubleWindow({ purgedAt: null, planPackage: "two_window", program: null }));
  assert.ok(!isDoubleWindow({ purgedAt: null, planPackage: "one_window", program: "Double Window" }), "the plan wins over the answer");
  assert.ok(isDoubleWindow({ purgedAt: null, planPackage: null, program: "Double Window" }));
  assert.ok(!isDoubleWindow({ purgedAt: null, planPackage: null, program: "Single Window" }));
  assert.ok(!isDoubleWindow({ purgedAt: null, planPackage: null, program: "VSL" }));
  assert.ok(!isDoubleWindow({ purgedAt: "2027-01-01", planPackage: "two_window", program: null }), "a purged registration keeps its plan but is not eligible");
  assert.equal(programOf('{"program":"Double Window"}'), "Double Window");
  assert.equal(programOf("{}"), null);
  assert.equal(programOf("not json"), null);
});

const row = (patch: Partial<WindowRow> = {}): WindowRow => ({ firstWindowEndsOn: "2027-01-31", programEndsOn: "2027-03-17", preferredWindow: null, answeredAt: null, ...patch });
test("alert state: hidden until the first window ended; ask, answered, closed at 0 days", () => {
  assert.equal(alertState(null, "2027-02-01"), "hidden");
  assert.equal(alertState(row({ firstWindowEndsOn: null }), "2027-02-01"), "hidden", "no first window end");
  assert.equal(alertState(row({ programEndsOn: null }), "2027-02-01"), "hidden", "no program end");
  assert.equal(alertState(row(), "2027-01-31"), "hidden", "on the end date the first window is not done yet");
  assert.equal(alertState(row(), "2027-02-01"), "ask");
  assert.equal(alertState(row({ preferredWindow: "2027-07" }), "2027-02-01"), "answered");
  assert.equal(alertState(row(), "2027-03-17"), "closed");
  assert.equal(alertState(row({ programEndsOn: "2027-02-15" }), "2027-03-01"), "closed");
});

test("the planned window 2 is pre-selected only when it is an option; a saved answer wins", () => {
  assert.equal(plannedWindow2({ window1: "2027-01", window2Months: 6 }), "2027-07");
  assert.equal(plannedWindow2({ window1: "2026-07", window2Months: 12 }), "2027-07");
  assert.equal(plannedWindow2(null), null);
  const ask = windowAlert("sub-1", row(), "2027-07", "2027-02-01")!;
  assert.equal(ask.selected, "2027-07");
  assert.equal(ask.plannedLabel, "Mid 2027 (Jun to Sep)");
  assert.equal(ask.daysText, "44 days remain");
  assert.equal(windowAlert("sub-1", row(), "2026-07", "2027-02-01")!.selected, "", "an ended planned window is not pre-selected");
  assert.equal(windowAlert("sub-1", row(), null, "2027-02-01")!.selected, "", "no pathway: nothing pre-selected");
  assert.equal(windowAlert("sub-1", row({ preferredWindow: NOT_SURE }), "2027-07", "2027-02-01")!.selected, NOT_SURE);
  const closed = windowAlert("sub-1", row({ programEndsOn: "2027-02-01" }), "2027-07", "2027-02-01")!;
  assert.equal(closed.state, "closed");
  assert.deepEqual(closed.options, []);
  assert.equal(closed.preferredLabel, NO_ANSWER);
  assert.equal(windowAlert("sub-1", row(), null, "2027-01-15"), null);
});

test("labels and the admin block: saved values win, the pre-fill only without a row", () => {
  assert.equal(preferredLabel("2027-07"), "Mid 2027 (Jun to Sep)");
  assert.equal(preferredLabel("2028-01"), "Early 2028 (Jan to Mar)");
  assert.equal(preferredLabel(NOT_SURE), "Not sure yet");
  assert.equal(preferredLabel(null), NO_ANSWER);
  const fresh = adminWindowBlock({ submissionId: "s", name: "A", row: null, activatedAt: "2026-05-10T00:00:00Z", planned: "2027-07" });
  assert.deepEqual([fresh.programEndsOn, fresh.prefilled, fresh.plannedLabel], ["2027-11-10", true, "Mid 2027 (Jun to Sep)"]);
  const cleared = adminWindowBlock({ submissionId: "s", name: "A", row: row({ programEndsOn: null }), activatedAt: "2026-05-10T00:00:00Z", planned: null });
  assert.deepEqual([cleared.programEndsOn, cleared.prefilled], ["", false], "a cleared program end is not re-filled");
});

test("the admin body needs both dates, real or null, in order", () => {
  assert.deepEqual(datesInput({ submissionId: "s", firstWindowEndsOn: "2027-01-31", programEndsOn: null }), { ok: true, submissionId: "s", firstWindowEndsOn: "2027-01-31", programEndsOn: null });
  assert.deepEqual(datesInput({ submissionId: "s", firstWindowEndsOn: "2027-01-31" }), { ok: false, error: DATE_FORMAT_ERROR });
  assert.deepEqual(datesInput({ submissionId: "s", firstWindowEndsOn: "2027-02-30", programEndsOn: null }), { ok: false, error: DATE_FORMAT_ERROR });
  assert.deepEqual(datesInput({ submissionId: "s", firstWindowEndsOn: "2027-01-31", programEndsOn: "2027-01-30" }), { ok: false, error: DATE_ORDER_ERROR });
  assert.ok(datesInput({ submissionId: "s", firstWindowEndsOn: "2027-01-31", programEndsOn: "2027-01-31" }).ok, "the same day is allowed");
});

test("the activity log names both events", () => {
  const base = { id: "plan-1", at: "2027-02-01T00:00:00Z", source: "plan" as const, type: "status" as const, contactId: "c", playerName: "P", submissionId: "s", refId: "s", actorId: null, actorName: null, actorRole: null };
  assert.equal(describeRow({ ...base, kind: "window_preferred", detail: { window: "2027-07" } }).title, "Preferred next window: Mid 2027 (Jun to Sep)");
  assert.equal(describeRow({ ...base, kind: "window_dates_set", detail: { firstWindowEndsOn: "2027-01-31", programEndsOn: null } }).title, "Window dates set: first window ends 2027-01-31, program ends not set");
});

const render = (node: React.ReactElement) => renderToStaticMarkup(h(AppRouterContext.Provider, { value: {} as never }, node));
const alertOf = (patch: Partial<WindowRow>, planned: string | null = "2027-07"): WindowAlert => windowAlert("sub-1", row(patch), planned, "2027-02-01")!;

test("the alert asks with the planned window selected, Send last, and quiets the Home's primaries", () => {
  const html = render(h(DoubleWindowAlert, { alert: alertOf({}) }, h("button", { className: "btn btn-primary" }, "Continue")));
  assert.match(html, /Your first window is done\./);
  assert.match(html, /ds-urgent-text[^>]*><span class="ds-status-dot ds-status-dot--urgent"[^>]*><\/span>44 days remain<\/span> in your program\./);
  assert.match(html, new RegExp(WINDOW_QUESTION.replace("?", "\\?")));
  assert.match(html, /Planned: Mid 2027 \(Jun to Sep\)/);
  for (const label of ["Mid 2027 (Jun to Sep)", "Early 2028 (Jan to Mar)", "Not sure yet", "Exact dates depend on the country."]) assert.ok(html.includes(label), label);
  assert.match(html, /value="2027-07"[^>]*checked|aria-checked="true"[^>]*value="2027-07"|data-state="checked"[^>]*value="2027-07"|value="2027-07"[^>]*data-state="checked"/, "the planned window starts selected");
  // Send is the form's last control: the message area is under it (ActionStack).
  assert.match(html, /<div class="fxp-action-stack"><button[^>]*type="submit"[^>]*>.*Send<\/button><\/div><\/form>/);
  assert.match(html, /<div class="ds-quiet-primaries"><button class="btn btn-primary">Continue<\/button><\/div>/);
});

test("answered shows the answer and Change, no quiet wrapper; 0 days shows the answer read only", () => {
  const answered = render(h(DoubleWindowAlert, { alert: alertOf({ preferredWindow: "2027-07" }) }, h("p", null, "Home")));
  assert.match(answered, /Preferred next window: Mid 2027 \(Jun to Sep\)/);
  assert.match(answered, />Change<\/button>/);
  assert.doesNotMatch(answered, /ds-quiet-primaries|type="submit"/);
  const closed = render(h(DoubleWindowAlert, { alert: alertOf({ programEndsOn: "2027-02-01" }) }, h("p", null, "Home")));
  assert.match(closed, /0 days remain/);
  assert.match(closed, /Preferred next window: No answer yet/);
  assert.doesNotMatch(closed, /type="submit"|>Change<|role="radio"|type="radio"/);
});

test("the admin card shows both dates, planned and preferred windows, and Save with its notice area", () => {
  const block = adminWindowBlock({ submissionId: "s1", name: "Ana Cruz", row: row({ preferredWindow: "2027-07", answeredAt: "2027-02-02T10:00:00Z" }), activatedAt: null, planned: "2027-07" });
  const html = render(h(WindowsAdminCard, { contactId: "c1", blocks: [block, { ...block, submissionId: "s2", name: "Ben Cruz" }] }));
  for (const text of ["Windows", "First window ends on", "Program ends on", "Planned window 2", "Preferred next window", "Mid 2027 (Jun to Sep)", "Ana Cruz", "Ben Cruz", ">Save<"]) assert.ok(html.includes(text), text);
  const single = render(h(WindowsAdminCard, { contactId: "c1", blocks: [block] }));
  assert.ok(!single.includes("<h3>"), "one registration: no name heading");
});
