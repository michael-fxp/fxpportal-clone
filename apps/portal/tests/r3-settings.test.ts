import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider } from "@fxp/design-system";
import { R3SettingsCard, r3SavePayload } from "../src/components/r3-settings-card";
import { SettingsView, settingsSectionIds } from "../src/components/settings-view";
import { FOOTER_LEGAL_LINE_DEFAULT, R3_DEFAULTS, R3_DEFINITIONS, parseR3Value, r3SettingsFrom, readR3Settings } from "../src/lib/r3-settings";
import type { R3Settings } from "../src/lib/r3-settings";
import { paymentSettingsRoute, readTolerance } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { r3SettingsRoute } from "../src/server/r3-settings";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/*
 * Issue #592 (R3.1 spec 7.4): the R3 settings. Defaults of the spec, parsing at the boundary, the save route and the rule that only the funds approver changes the tolerance,
 * and the Settings card.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-12-16T10:00:00Z");
const STAFF = {
  jaden: { id: "jaden", role: "admin", status: "active", mustChangePassword: false },
  lore: { id: "lore", role: "admin", status: "active", mustChangePassword: false },
  max: { id: "max", role: "admin", status: "active", mustChangePassword: false },
};
const request = (method: string, body?: unknown, path = "/api/settings/r3") => new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

async function world() {
  const opened = await openPortalDb(), { database, files } = opened;
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('max','Max','max@example.test','admin','active',1)"),
  ]);
  const flow: FlowDeps = { database, files, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const call = async (who: keyof typeof STAFF, method: string, body?: unknown) => {
    const response = await quietly(() => r3SettingsRoute(request(method, body), flow, STAFF[who]));
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };
  const store = (key: string, value: string) => database.prepare("INSERT INTO portal_settings(key,value,updated_at,updated_by) VALUES (?,?,'2026-12-01T00:00:00Z','x') ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, value).run();
  const stored = async (key: string) => (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? null;
  return { ...opened, flow, call, store, stored };
}

test("the defaults are the spec's: 1% capped at 15.00, check-ins 14 and 3 days, guarantee line off, replies 48 hours with the reminder at 42, links 72 hours and 30 days, the legal footer", () => {
  assert.deepEqual(R3_DEFAULTS, {
    short_payment_tolerance_percent: 1, short_payment_tolerance_cap_minor: 1500,
    checkin_interval_days: 14, checkin_missed_after_days: 3, checkin_guarantee_line: false,
    opportunity_reply_hours: 48, opportunity_reminder_hours: 42,
    link_min_hours: 72, link_no_held_date_days: 30,
    email_footer_legal_line: "FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus",
  });
  assert.equal(R3_DEFAULTS.email_footer_legal_line, FOOTER_LEGAL_LINE_DEFAULT);
  assert.equal(new Set(R3_DEFINITIONS.map(definition => definition.key)).size, 10, "ten settings, each key once");
  assert.deepEqual(r3SettingsFrom([]), R3_DEFAULTS, "no rows: the defaults");
});

test("a stored value is parsed at the boundary: good values are used, a missing or invalid one is the default", () => {
  const good = r3SettingsFrom([
    { key: "short_payment_tolerance_percent", value: "2.5" }, { key: "short_payment_tolerance_cap_minor", value: "2000" }, { key: "checkin_interval_days", value: "7" },
    { key: "checkin_guarantee_line", value: "on" }, { key: "opportunity_reply_hours", value: "24" }, { key: "link_min_hours", value: "96" },
    { key: "email_footer_legal_line", value: "Line one\r\nLine two" },
  ]);
  assert.equal(good.short_payment_tolerance_percent, 2.5); assert.equal(good.short_payment_tolerance_cap_minor, 2000); assert.equal(good.checkin_interval_days, 7);
  assert.equal(good.checkin_guarantee_line, true); assert.equal(good.opportunity_reply_hours, 24); assert.equal(good.link_min_hours, 96);
  assert.equal(good.email_footer_legal_line, "Line one\nLine two");
  assert.equal(good.checkin_missed_after_days, 3, "not stored: the default");

  const bad = r3SettingsFrom([
    { key: "short_payment_tolerance_percent", value: "abc" }, { key: "short_payment_tolerance_cap_minor", value: "-5" }, { key: "checkin_interval_days", value: "0" },
    { key: "checkin_missed_after_days", value: "2.5" }, { key: "checkin_guarantee_line", value: "maybe" }, { key: "opportunity_reply_hours", value: "99999" },
    { key: "opportunity_reminder_hours", value: "1e3" }, { key: "link_min_hours", value: "" }, { key: "link_no_held_date_days", value: "366" }, { key: "email_footer_legal_line", value: "   " },
    { key: "not_a_setting", value: "1" },
  ]);
  assert.deepEqual(bad, R3_DEFAULTS, "every bad value is its default; an unknown key is ignored");
  for (const value of ["One line", "A\nB\nC", "A\n\nB", "A\n "]) assert.equal(r3SettingsFrom([{ key: "email_footer_legal_line", value }]).email_footer_legal_line, FOOTER_LEGAL_LINE_DEFAULT, `not two lines: ${JSON.stringify(value)}`);
  assert.equal(r3SettingsFrom([{ key: "email_footer_legal_line", value: "x".repeat(301) }]).email_footer_legal_line, FOOTER_LEGAL_LINE_DEFAULT, "a text over 300 characters is the default");
});

test("readR3Settings reads portal_settings: defaults on a fresh database, stored values, bad rows as defaults, a reminder not before the reply window resets both", async () => {
  const w = await world();
  try {
    assert.deepEqual(await readR3Settings(w.database), R3_DEFAULTS);
    await w.store("checkin_interval_days", "10"); await w.store("link_min_hours", "banana"); await w.store("checkin_guarantee_line", "on");
    const read = await readR3Settings(w.database);
    assert.equal(read.checkin_interval_days, 10); assert.equal(read.link_min_hours, 72); assert.equal(read.checkin_guarantee_line, true);
    await w.store("opportunity_reply_hours", "24"); await w.store("opportunity_reminder_hours", "30");
    const reset = await readR3Settings(w.database);
    assert.equal(reset.opportunity_reply_hours, 48); assert.equal(reset.opportunity_reminder_hours, 42);
    await w.store("opportunity_reminder_hours", "20");
    await w.store("checkin_interval_days", "3"); await w.store("checkin_missed_after_days", "3");
    const checkins = await readR3Settings(w.database);
    assert.equal(checkins.checkin_interval_days, 14); assert.equal(checkins.checkin_missed_after_days, 3, "an interval not longer than the missed-after days resets both");
    await w.store("checkin_interval_days", "7"); await w.store("checkin_missed_after_days", "2");
    assert.equal((await readR3Settings(w.database)).checkin_interval_days, 7);
    assert.equal((await readR3Settings(w.database)).opportunity_reminder_hours, 20);
  } finally { await w.proxy.dispose(); }
});

test("the route: a funds reviewer reads and saves the rules; the tolerance is the funds approver's; a bad value or key saves nothing; others are refused", async () => {
  const w = await world();
  try {
    assert.equal((await w.call("max", "GET")).status, 403, "an admin without the funds reviewer flag");
    assert.deepEqual((await w.call("lore", "GET")).body.settings, R3_DEFAULTS);
    assert.equal((await w.call("lore", "PUT", { checkin_guarantee_line: true })).status, 403, "the guarantee line is the funds approver's (Jaden turns it on)");
    assert.equal((await w.call("jaden", "PUT", { checkin_guarantee_line: true })).status, 200);
    const saved = await w.call("lore", "PUT", { checkin_interval_days: 10, link_min_hours: "96", email_footer_legal_line: "Line one\nLine two" });
    assert.equal(saved.status, 200);
    const settings = saved.body.settings as R3Settings;
    assert.equal(settings.checkin_interval_days, 10); assert.equal(settings.checkin_guarantee_line, true); assert.equal(settings.link_min_hours, 96); assert.equal(settings.email_footer_legal_line, "Line one\nLine two");
    assert.equal(await w.stored("checkin_guarantee_line"), "on");
    assert.ok(await w.database.prepare("SELECT 1 FROM audit_events WHERE actor_user_id = 'lore' AND action = 'settings.r3_changed'").first(), "logged");

    assert.equal((await w.call("lore", "PUT", { short_payment_tolerance_percent: 2 })).status, 403, "a funds reviewer who is not the approver");
    assert.equal((await w.call("lore", "PUT", { short_payment_tolerance_cap_minor: 1000 })).status, 403);
    assert.equal(await w.stored("short_payment_tolerance_percent"), null);

    for (const body of [{ nope: 1 }, { checkin_interval_days: 0 }, { checkin_interval_days: "x" }, { checkin_guarantee_line: "yes" }, { email_footer_legal_line: "" }, { email_footer_legal_line: "One line only" }, { email_footer_legal_line: "A\nB\nC" }, { email_footer_legal_line: "A\n\nB" }, [], "x"]) {
      assert.equal((await w.call("lore", "PUT", body)).status, 400, JSON.stringify(body));
    }
    const mixed = await w.call("lore", "PUT", { checkin_missed_after_days: 5, link_min_hours: -1 });
    assert.equal(mixed.status, 400);
    assert.equal(await w.stored("checkin_missed_after_days"), null, "one bad value saves nothing");
    const reminder = await w.call("lore", "PUT", { opportunity_reminder_hours: 48 });
    assert.equal(reminder.status, 400, "the reminder must come before the reply window");
    assert.equal((await w.call("lore", "PUT", { opportunity_reply_hours: 24, opportunity_reminder_hours: 20 })).status, 200);
    // The check-in interval must be longer than the days before a miss (the interval is 10 here).
    for (const body of [{ checkin_missed_after_days: 10 }, { checkin_missed_after_days: 11 }, { checkin_interval_days: 3 }, { checkin_interval_days: 5, checkin_missed_after_days: 5 }]) {
      const refused = await w.call("lore", "PUT", body);
      assert.equal(refused.status, 400, JSON.stringify(body));
      assert.ok((refused.body as { fields?: Record<string, string> }).fields?.checkin_interval_days, "names the interval field");
    }
    assert.equal(await w.stored("checkin_missed_after_days"), null, "a refused pair saves nothing");
    assert.equal((await w.call("lore", "PUT", { checkin_interval_days: 7, checkin_missed_after_days: 6 })).status, 200);
  } finally { await w.proxy.dispose(); }
});

test("the tolerance cap is the old flat tolerance: the funds approver saves percent and cap, the cap also moves fx_tolerance_minor, and the payment route moves the cap", async () => {
  const w = await world();
  try {
    const saved = await w.call("jaden", "PUT", { short_payment_tolerance_percent: 2.5, short_payment_tolerance_cap_minor: 1000 });
    assert.equal(saved.status, 200);
    assert.equal((saved.body.settings as R3Settings).short_payment_tolerance_percent, 2.5);
    assert.equal(await w.stored("fx_tolerance_minor"), "1000");
    assert.equal((await readTolerance(w.database)).short_payment_tolerance_cap_minor, 1000, "the payment code reads the cap");
    assert.equal((await w.call("jaden", "PUT", { short_payment_tolerance_cap_minor: 10001 })).status, 400, "the cap is at most 100.00");

    const response = await quietly(() => paymentSettingsRoute(request("PUT", { tolerance: "12.00" }, "/api/settings/payment"), w.flow, STAFF.jaden));
    assert.equal(response.status, 200);
    assert.equal((await readR3Settings(w.database)).short_payment_tolerance_cap_minor, 1200, "a change on the payment card moves the cap");
  } finally { await w.proxy.dispose(); }
});

/* ---------- Settings page ---------- */

const render = (node: React.ReactElement) => renderToStaticMarkup(h(ThemeProvider, { initialPreference: "dark" }, node));

test("the Settings card shows every setting with its value; the tolerance is read-only for a reviewer; the footer line and switch are there", () => {
  const html = render(h(R3SettingsCard, { initial: R3_DEFAULTS, approver: false }));
  for (const definition of R3_DEFINITIONS) assert.ok(html.includes(definition.label), definition.label);
  const input = (name: string) => html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0] ?? "";
  assert.match(input("short_payment_tolerance_percent"), /value="1"/); assert.match(input("short_payment_tolerance_percent"), /disabled/, "locked for a reviewer");
  assert.match(input("short_payment_tolerance_cap_minor"), /value="15.00"/); assert.match(input("short_payment_tolerance_cap_minor"), /disabled/);
  assert.match(input("checkin_interval_days"), /value="14"/); assert.doesNotMatch(input("checkin_interval_days"), /disabled/);
  assert.match(input("opportunity_reminder_hours"), /value="42"/);
  assert.ok(html.includes("20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus"));
  assert.ok(html.includes("Only the funds approver can change the short payment tolerance."));
  assert.match(html, /role="switch"[^>]*aria-checked="false"|aria-checked="false"[^>]*role="switch"/, "the guarantee line is off");
  const approver = render(h(R3SettingsCard, { initial: R3_DEFAULTS, approver: true }));
  assert.doesNotMatch(approver, /Only the funds approver can change/);
  assert.doesNotMatch(approver.match(/<input[^>]*name="short_payment_tolerance_percent"[^>]*>/)?.[0] ?? "", /disabled/);
});

test("the Settings card's save body: numbers as numbers, money in minor units; a reviewer leaves the tolerance out; a bad value names its key", () => {
  const draft = { short_payment_tolerance_percent: "1", short_payment_tolerance_cap_minor: "15.00", checkin_interval_days: "14", checkin_missed_after_days: "3", checkin_guarantee_line: false,
    opportunity_reply_hours: "48", opportunity_reminder_hours: "42", link_min_hours: "72", link_no_held_date_days: "30", email_footer_legal_line: "A\nB" };
  assert.deepEqual(r3SavePayload(draft, true), { body: { short_payment_tolerance_percent: 1, short_payment_tolerance_cap_minor: 1500, checkin_interval_days: 14, checkin_missed_after_days: 3, checkin_guarantee_line: false,
    opportunity_reply_hours: 48, opportunity_reminder_hours: 42, link_min_hours: 72, link_no_held_date_days: 30, email_footer_legal_line: "A\nB" } });
  const reviewer = r3SavePayload(draft, false) as { body: Record<string, unknown> };
  assert.equal("short_payment_tolerance_percent" in reviewer.body, false); assert.equal("short_payment_tolerance_cap_minor" in reviewer.body, false); assert.equal("checkin_guarantee_line" in reviewer.body, false);
  assert.equal(reviewer.body.checkin_interval_days, 14);
  assert.deepEqual(r3SavePayload({ ...draft, link_min_hours: "abc" }, true), { invalid: "link_min_hours" });
  assert.deepEqual(r3SavePayload({ ...draft, short_payment_tolerance_cap_minor: "15.999" }, true), { invalid: "short_payment_tolerance_cap_minor" });
  // Review of #592: only changed keys go, so a stale tolerance in this card cannot overwrite one saved from the Payment card.
  assert.deepEqual(r3SavePayload({ ...draft, checkin_interval_days: "21" }, true, draft), { body: { checkin_interval_days: 21 } });
  assert.deepEqual(r3SavePayload(draft, true, draft), { body: {} });
  assert.equal(parseR3Value(R3_DEFINITIONS.find(definition => definition.key === "short_payment_tolerance_percent")!, 0.333), undefined, "a JSON number keeps the 2-decimal rule");
});

test("SettingsView shows Program rules for the viewers who get the rules, after Payment settings, and not for anyone else", () => {
  assert.deepEqual(settingsSectionIds({ payment: true, packs: false, ghlSync: false, programRules: true }), ["password", "payment", "program-rules", "sessions"]);
  const shown = render(h(SettingsView, { sound: null, payment: null, rules: R3_DEFAULTS, approver: false, packs: null, ghlSync: null }));
  assert.ok(shown.includes("Program rules"));
  assert.ok(!render(h(SettingsView, { sound: null, payment: null, approver: false, packs: null, ghlSync: null })).includes("Program rules"));
});
