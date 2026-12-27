import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildNav } from "../src/lib/nav";
import { lockNav, wizardSteps } from "../src/lib/player-wizard";
import type { WizardStep } from "../src/lib/player-wizard";
import { currentStage, greeting, oldFlowComplete, oneThingToday, playerNav, stageMeta } from "../src/lib/player-stage";
import { playerTabs } from "../src/components/player-portal-shell";
import { PaidHomeView } from "../src/components/paid-home";
import { windowTile } from "../src/lib/window-dates";
import { paidHome } from "../src/server/paid-home";
import type { PaidHome } from "../src/server/paid-home";
import { stageRoute } from "../src/server/player-stage";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";

Object.assign(globalThis, { React });

/*
 * Issue #229: the bottom navigation per state, the status stage store (admin only, the split block), "one thing today"'s source order and the live Home's data.
 */
const tabs = (groups: Parameters<typeof playerTabs>[0], path = "/player/home") => playerTabs(groups, path).map(tab => `${tab.label}:${tab.icon}:${tab.href}`);
const player = { role: "player", hubs: [] };

test("nav per state: unpaid Home only; paid not live Home and Me; live Home, Market, Opportunities, Me; old flow complete counts as live", () => {
  assert.deepEqual(tabs(lockNav(buildNav(player))), ["Home:home:/player/home"], "unpaid: one tab, so no island");
  assert.deepEqual(tabs(playerNav(false)), ["Home:home:/player/home", "Me:user:/player/profile"]);
  assert.deepEqual(tabs(playerNav(true)), ["Home:home:/player/home", "Market:globe:/player/market", "Opportunities:briefcase:/player/opportunities", "Me:user:/player/profile"]);
  assert.ok(!tabs(playerNav(true)).some(tab => tab.startsWith("Settings")), "Settings is a link on Me, not a tab");
  assert.deepEqual(playerTabs(playerNav(true), "/player/market").filter(tab => tab.current).map(tab => tab.label), ["Market"]);
  // Old flow: live once Payment & approval, CV and video are done (Shortlist and Opportunities are "soon").
  assert.equal(oldFlowComplete(wizardSteps({ onboarding: "approved", cv: "approved", video: "done" })), true);
  assert.equal(oldFlowComplete(wizardSteps({ onboarding: "approved", cv: "approved", video: "editing" })), false);
  assert.equal(oldFlowComplete(wizardSteps({ onboarding: "approved", cv: "approved", video: null, ghlVideo: true })), true);
  // A new-flow player's live state is profile_live_at, never the steps.
  assert.equal(oldFlowComplete(wizardSteps({ onboarding: "funds_received", cv: "approved", video: "done", tasks: { details: "x", workOpen: true } })), false);
  assert.equal(oldFlowComplete(undefined), false);
});

const step = (id: WizardStep["id"], phase: WizardStep["phase"]): WizardStep => ({ id, title: id === "cv" ? "CV information" : "Footage", phase, state: "pending" });

test("one thing today: newest club feedback, else the player's next step, else nothing", () => {
  const steps = [step("cv", "waiting"), step("video", "action")];
  const feedback = [
    { title: "Old ask", actionLabel: "Open", href: "/player/market?f=1", at: "2026-11-20T00:00:00Z" },
    { title: "Clubs asked for left foot finishing clips", actionLabel: "Add clips", href: "/player/market?f=2", at: "2026-11-24T00:00:00Z" },
  ];
  assert.deepEqual(oneThingToday({ feedback, steps }), { title: "Clubs asked for left foot finishing clips", action: { label: "Add clips", href: "/player/market?f=2" } });
  assert.deepEqual(oneThingToday({ feedback: [], steps }), { title: "Footage", action: { label: "Continue", href: "/player/home?step=video" } });
  assert.equal(oneThingToday({ steps: [step("cv", "waiting"), step("video", "done")] }), null, "with the team or done: no card");
  assert.equal(oneThingToday({}), null);
});

test("status line, greeting and window tile", () => {
  const now = Date.parse("2026-11-25T01:00:00Z");
  assert.deepEqual(currentStage(null, "2026-11-25T00:30:00Z"), { stage: 1, at: "2026-11-25T00:30:00Z" });
  assert.deepEqual(currentStage({ stage: 3, set_at: "2026-11-03T00:00:00Z" }, "2026-11-01T00:00:00Z"), { stage: 3, at: "2026-11-03T00:00:00Z" });
  assert.equal(stageMeta({ stage: 2, at: "2026-11-25T00:30:00Z" }, "Asia/Manila", now), "Stage 2 of 5 · updated today");
  assert.equal(stageMeta({ stage: 3, at: "2026-11-03T00:00:00Z" }, "Asia/Manila", now), "Stage 3 of 5 · updated 3 Nov");
  assert.equal(stageMeta({ stage: 1, at: null }, "Asia/Manila", now), "Stage 1 of 5");
  assert.equal(greeting("Asia/Manila", now), "Good morning");
  assert.equal(greeting("Europe/London", Date.parse("2026-11-25T14:00:00Z")), "Good afternoon");
  assert.equal(greeting("Europe/London", Date.parse("2026-11-25T19:00:00Z")), "Good evening");
  assert.deepEqual(windowTile({ rule: 5, text: "", date: { label: "Opens", on: "2027-01-03", about: false, window: "Winter" } }, "2026-11-25"), { days: 39, label: "Days to the January window" });
  assert.deepEqual(windowTile({ rule: 3, text: "", date: { label: "Closes", on: "2026-12-05", about: false, window: "Summer" } }, "2026-11-25"), { days: 10, label: "Days until the Summer window closes" });
  assert.equal(windowTile({ rule: 4, text: "", date: null }, "2026-11-25"), null);
});

async function seeded(state: SeedState) {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-27" }));
  const submission = seedSubmissionId(state);
  const extras = (column: string, value: string) => database.prepare(`INSERT INTO payment_plan_extras(submission_id, ${column}) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET ${column} = excluded.${column}`).bind(submission, value).run();
  return { ...opened, database, extras, submission, accountId: `seed-pay-${state}`, contactId: seedContactId(state) };
}

const ORIGIN = "http://localhost:3000";
const post = (contactId: string, body: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}/api/players/${contactId}/stage`, { method: "POST", headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });
const admin = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };

test("stage store: admin only, refused before live and on a split not fully paid; each change logged and notified; moving back allowed", async () => {
  const { proxy, database, extras, submission, accountId, contactId } = await seeded("funds_received_split");
  try {
    const deps = { database, now: () => Date.parse("2026-11-25T01:00:00Z") };
    const call = async (body: unknown, user: typeof admin | null = admin, origin = ORIGIN) => { const response = await stageRoute(post(contactId, body, origin), deps, user, contactId); return { status: response.status, body: await response.json() as { error?: string; stage?: { stage: number } } }; };
    assert.equal((await call({ stage: 2 }, { ...admin, role: "staff" })).status, 403, "staff");
    // Issue #274: staff with the Recruitment hub pass the gate (an unknown stage is then a 400); other hubs are refused.
    assert.equal((await call({ stage: 7 }, { ...admin, role: "staff", hubs: ["recruitment"] } as typeof admin)).status, 400, "Recruitment staff may set stages");
    assert.equal((await call({ stage: 2 }, { ...admin, role: "staff", hubs: ["creatives", "highlight_editors", "administration"] } as typeof admin)).status, 403, "staff without Recruitment");
    assert.equal((await call({ stage: 2 }, { ...admin, role: "player" })).status, 403, "the player");
    assert.equal((await call({ stage: 2 }, null)).status, 401);
    assert.equal((await call({ stage: 2 }, admin, "https://evil.test")).status, 403, "cross origin");
    assert.equal((await call({ stage: 7 })).status, 400);
    assert.equal((await stageRoute(post("nobody", { stage: 2 }), deps, admin, "nobody")).status, 404);
    const notLive = await call({ stage: 2 });
    assert.deepEqual([notLive.status, notLive.body.error], [409, "The player's profile is not live yet."]);
    await extras("profile_live_at", "2026-11-24T00:00:00Z");
    const split = await call({ stage: 2 });
    assert.equal(split.status, 409, "split live but not fully paid: stages 2 to 5 refused");
    assert.match(split.body.error!, /not fully paid/);
    await extras("club_outreach_started_at", "2026-11-24T12:00:00Z");
    assert.deepEqual(await call({ stage: 2 }), { status: 200, body: { stage: { stage: 2, at: "2026-11-25T01:00:00.000Z" } } });
    assert.equal((await call({ stage: 2 })).status, 200, "the same stage again is a no-op");
    assert.equal((await call({ stage: 1 })).status, 200, "moving back is allowed");
    const events = await database.prepare("SELECT kind, actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = 'player_stage_set' ORDER BY rowid").bind(submission).all<{ kind: string; actor_user_id: string; detail_json: string }>();
    assert.deepEqual(events.results.map(row => JSON.parse(row.detail_json)), [{ from: 1, to: 2, name: "Actively being presented" }, { from: 2, to: 1, name: "Profile live" }]);
    assert.ok(events.results.every(row => row.actor_user_id === "admin-1"));
    const notices = await database.prepare("SELECT title, href FROM notifications WHERE account_id = ? AND kind = 'player_stage' ORDER BY created_at, rowid").bind(accountId).all<{ title: string; href: string }>();
    assert.deepEqual(notices.results, [{ title: "Your status changed: Actively being presented", href: "/player/home" }, { title: "Your status changed: Profile live", href: "/player/home" }]);
    assert.deepEqual(await database.prepare("SELECT stage, set_by FROM player_stages WHERE account_id = ?").bind(accountId).first(), { stage: 1, set_by: "admin-1" });
  } finally { await proxy.dispose(); }
});

test("the live Home's data: greeting and first name, status with the split line, one thing today from the steps, tiles; blocks hide alone", async () => {
  const { proxy, database, extras, accountId, submission } = await seeded("funds_received_split");
  try {
    await extras("profile_live_at", "2026-11-25T00:30:00Z");
    // Issue #264: the seed's second payment fell due on 22 November; an overdue payment would take "one thing today". Here it is not due yet.
    await database.prepare("UPDATE payment_plans SET split_due_date = '2026-12-10' WHERE submission_id = ?").bind(submission).run();
    const deps = { database, zone: "Asia/Manila", now: () => Date.parse("2026-11-25T01:00:00Z") };
    const home = await paidHome(deps, { id: accountId, name: "Pay Funds" }, { positions: [], passports: [] }, [step("cv", "action")]);
    assert.equal(home.greeting, "Good morning");
    assert.equal(home.name, "PAY");
    assert.deepEqual(home.status, { stage: 1, title: "Profile live", meta: "Stage 1 of 5 · updated today" });
    assert.equal(home.unpaidLine, "Clubs see your profile once your plan is fully paid.");
    assert.deepEqual(home.oneThing, { title: "CV information", action: { label: "Continue", href: "/player/home?step=cv" } });
    assert.equal(home.result, null, "no permitted result: the block hides");
    // Issue #762: money is left on the split plan, so the pay card (which uses the router) is on this Home.
    assert.equal(home.payRest?.button, "Pay the rest now");
    const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(PaidHomeView, { home })));
    assert.match(html, /<p class="ds-home-greeting__line">Good morning<\/p><h1 class="ds-home-greeting__name ds-display">PAY<\/h1>/);
    assert.match(html, /ds-status-card__title ds-display">Profile live<\/h2><p class="ds-status-card__meta">Stage 1 of 5 · updated today<\/p>/);
    assert.match(html, /ds-action-card__title ds-display">CV information<\/h2><div class="ds-action-card__action"><a class="ds-action-card__button" href="\/player\/home\?step=cv">Continue<\/a>/);
    assert.doesNotMatch(html, /From the FXP network/);
  } finally { await proxy.dispose(); }
});

test("the live Home's markup: every block in order (screen 08); empty blocks hidden", () => {
  const full: PaidHome = {
    greeting: "Good morning", name: "JORDAN", status: { stage: 2, title: "Being presented", meta: "Stage 2 of 5 · updated today" }, unpaidLine: null,
    oneThing: { title: "Clubs asked for left foot finishing clips", action: { label: "Add clips", href: "/player/market" } }, window: { days: 39, label: "Days to the January window" }, opportunities: 3,
    result: { id: "r1", label: "Midfielder", country: "Sweden", level: "Semi Pro", outcome: "Signed", month: "October 2026" },
  };
  const html = renderToStaticMarkup(createElement(PaidHomeView, { home: full }));
  const order = ["ds-home-greeting", "ds-status-card", "ds-action-card", "ds-stat-tiles", "ds-home-section"].map(name => html.indexOf(`class="${name}`));
  assert.ok(order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])), "greeting, status, one thing, tiles, network");
  assert.match(html, /data-tone="urgent"><span class="ds-stat-tile__value"><span class="ds-status-dot ds-status-dot--urgent" aria-hidden="true"><\/span>39<\/span><span class="ds-stat-tile__label">Days to the January window<\/span>/);
  assert.match(html, /href="\/player\/opportunities" data-tone="gold"><span class="ds-stat-tile__value">3<\/span><span class="ds-stat-tile__label">New opportunities that fit you/);
  assert.match(html, /From the FXP network<\/h2>.*Midfielder · Signed.*Sweden · Semi Pro · October 2026/);
  const empty = renderToStaticMarkup(createElement(PaidHomeView, { home: { ...full, status: null, oneThing: null, window: null, opportunities: null, result: null } }));
  assert.doesNotMatch(empty, /ds-status-card|ds-action-card|ds-stat-tiles|ds-home-section/);
});
