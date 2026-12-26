import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { OPPORTUNITY_SALARY_MAX, REQUEST_TICK, SALARY_LOCKED, liveOpportunityCard, opportunityCard, opportunitySchema, salaryLine } from "../src/lib/opportunities";
import type { FitPlayer, LiveOpportunity } from "../src/lib/opportunities";
import { listOpportunities, opportunitiesRoute, opportunityRoute, recentOpportunities } from "../src/server/journey-admin";
import { REQUEST_MESSAGES, fitContext, playerOpportunities, playerRequestRoute } from "../src/server/opportunity-requests";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { UnpaidHomeView, MarketModal } from "../src/components/unpaid-home";
import { salaryHelp } from "../src/components/opportunities-page";
import { windowMessage } from "../src/lib/window-dates";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #489 (epic #474 W1, owner decision 3 of 8 Dec 2026): the optional salary on an Opportunities log row. At most 40 characters (blank is none), shown only on a live
 * player's card as "Salary: …", and locked once the row has a request (409). The unpaid Home's cards and modal never carry it. The request tick reads
 * "I believe I meet the requirements", and the API's refusal quotes the same words.
 */
Object.assign(globalThis, { React });
const ORIGIN = "http://localhost:3000", NOW = Date.parse("2026-11-25T10:00:00Z");
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const request = (path: string, method: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin: ORIGIN, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });
const body = { country: "SE", levelTier: "Semi pro", positions: ["ST"], kind: "trial", opportunityOn: "2026-11-20", passport: "any", division: "Division 2", ageMin: null, ageMax: null, timing: null };
const SALARY = "€1,500–2,000 / month";
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

test("schema: the salary is optional, trimmed, blank is none, 40 characters pass and 41 are refused with the field's message", () => {
  const parse = (salary: unknown) => opportunitySchema.safeParse({ ...body, salary });
  assert.equal(OPPORTUNITY_SALARY_MAX, 40);
  const without = opportunitySchema.safeParse(body);
  assert.ok(without.success && without.data.salary === null, "left out: none");
  for (const blank of ["", "   ", null]) { const parsed = parse(blank); assert.ok(parsed.success && parsed.data.salary === null, JSON.stringify(blank)); }
  const trimmed = parse(`  ${SALARY}  `);
  assert.ok(trimmed.success && trimmed.data.salary === SALARY);
  const forty = parse("x".repeat(40));
  assert.ok(forty.success && forty.data.salary === "x".repeat(40));
  const over = parse("x".repeat(41));
  assert.ok(!over.success);
  assert.equal(over.error.issues[0]?.message, "Keep the salary to 40 characters.");
  assert.deepEqual(over.error.issues[0]?.path, ["salary"]);
  assert.ok(!parse(1500).success, "text only");
});

test("form help: the usual help, the locked line once requested, and the limit when over 40", () => {
  assert.match(salaryHelp("", 0), /^Shown to live players on the card\. It cannot be changed once a player has requested the role\./);
  assert.match(salaryHelp(SALARY, 1), /^Locked: a player has requested this role, so the salary cannot be changed\./);
  assert.match(salaryHelp(SALARY, 3), /^Locked: 3 players have requested/);
  assert.equal(salaryHelp("x".repeat(41), 0), "Keep the salary to 40 characters.");
});

const live = (patch: Partial<LiveOpportunity> = {}): LiveOpportunity => ({
  id: "o1", country: "SE", levelTier: "Semi pro", position: "ST", kind: "trial", opportunityOn: "2026-11-20", passport: "any", archived: false,
  status: "open", division: "Division 2", positions: ["ST"], ageMin: null, ageMax: null, timing: null, salary: null, ...patch,
});
const fit: FitPlayer = { positions: ["Striker"], passport: "Non-EU", tier: "Semi pro", age: 21 };
const renderPage = (cards: ReturnType<typeof liveOpportunityCard>[]) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never },
  createElement(PlayerOpportunitiesView, { data: { fits: cards, all: cards, requested: [], pause: { paused: false, reason: null }, lock: { locked: false } as never, settle: null } as never })));

test("live card: \"Salary: <text>\" under the detail line when set; nothing when not", () => {
  const withSalary = liveOpportunityCard(live({ salary: SALARY }), fit, [], () => null, null);
  assert.equal(withSalary.salary, SALARY);
  const without = liveOpportunityCard(live(), fit, [], () => null, null);
  assert.equal(without.salary, null);
  assert.equal(salaryLine(SALARY), `Salary: ${SALARY}`);
  const html = renderPage([withSalary]);
  assert.ok(html.includes(`<p class="ds-opportunity-card__detail">Striker · Trial</p></div><p class="ds-opportunity-card__note">Salary: ${SALARY}</p>`), "under the detail line");
  const none = renderPage([without]);
  assert.ok(!none.includes("ds-opportunity-card__note") && !/salary/i.test(none), "no salary line");
});

test("unpaid Home: a stored salary never reaches the cards or the blurred modal", () => {
  const card = opportunityCard(live({ salary: SALARY }));
  assert.ok(!JSON.stringify(card).includes("1,500"), "the card is built from its five fields only");
  const market = { count: 1, regionsText: "Scandinavia", cards: [card] };
  const html = renderToStaticMarkup(createElement(UnpaidHomeView, { home: {
    welcomeVideo: null, countdown: windowMessage({ today: "2026-11-25", country: null, rows: [] }),
    cv: { name: "Sam Player", position: "Striker", nationality: "Canada", level: "Semi pro" }, opportunities: [card], market,
    likeYou: [], pathway: null, spotHeld: null, marketLine: null, daysToWindow: null, program: null,
  } }));
  const modal = renderToStaticMarkup(createElement(MarketModal, { market, onClose: () => undefined }));
  for (const markup of [html, modal]) assert.ok(!markup.includes("1,500") && !/salary/i.test(markup));
});

test("copy: the tick reads \"I believe I meet the requirements\" and the API refusal uses the same words", () => {
  assert.equal(REQUEST_TICK, "I believe I meet the requirements");
  assert.equal(REQUEST_MESSAGES.confirm, "Tick \"I believe I meet the requirements\" to send the request.");
  const source = readFileSync(new URL("../src/components/player-opportunities.tsx", import.meta.url), "utf8");
  assert.ok(source.includes("<Checkbox label={REQUEST_TICK}"), "the checkbox's label is the shared words");
  assert.ok(!/"I meet the requirements"/.test(source), "the old words are gone");
});

async function seeded() {
  const opened = await openPortalDb(), { database } = opened, state = "funds_received" as const, at = "2026-11-18T02:00:00Z";
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: at, offerExpiresOn: "2026-11-27" }));
  const submission = seedSubmissionId(state);
  await database.prepare("UPDATE payment_plans SET playing_level = 'Semi pro', profile_json = ? WHERE submission_id = ?")
    .bind(JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission).run();
  await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, at).run();
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)").bind(ADMIN.id, "Lore", "lore@example.test", "admin", "active").run();
  return { ...opened, database, accountId: `seed-pay-${state}` };
}

test("API: create and edit with or without a salary; 41 refused; once requested a changed salary is 409 and other fields stay editable", async () => {
  const { proxy, database, accountId } = await seeded();
  try {
    const deps = { database, now: () => NOW };
    const create = async (payload: unknown) => { const response = await opportunitiesRoute(request("/api/opportunities", "POST", payload), deps, ADMIN); return { status: response.status, body: await response.json() as { id?: string; error?: string } }; };
    const edit = async (id: string, payload: unknown) => { const response = await quietly(() => opportunityRoute(request(`/api/opportunities/${id}`, "PATCH", payload), deps, ADMIN, id)); return { status: response.status, body: await response.json() as { error?: string } }; };
    const salaryOf = async (id: string) => (await database.prepare("SELECT salary FROM opportunities WHERE id = ?").bind(id).first<{ salary: string | null }>())?.salary;

    assert.deepEqual(await create({ ...body, salary: "x".repeat(41) }), { status: 400, body: { error: "Keep the salary to 40 characters." } });
    const plain = (await create(body)).body.id!, paid = (await create({ ...body, salary: SALARY })).body.id!;
    assert.equal(await salaryOf(plain), null);
    assert.equal(await salaryOf(paid), SALARY);
    assert.equal((await listOpportunities(database)).find(row => row.id === paid)?.salary, SALARY, "the admin list reads it");
    // Before any request: set, change and clear are all allowed.
    assert.equal((await edit(plain, { ...body, salary: "€900 / month" })).status, 200);
    assert.equal(await salaryOf(plain), "€900 / month");
    assert.equal((await edit(plain, { ...body, salary: "" })).status, 200);
    assert.equal(await salaryOf(plain), null);
    assert.equal((await edit(paid, { ...body, salary: "x".repeat(41) })).status, 400);
    // The database holds the same limit.
    await assert.rejects(database.prepare("UPDATE opportunities SET salary = ? WHERE id = ?").bind("x".repeat(41), plain).run());

    // The live player sees it on the card, then requests the role with the tick.
    for (const id of [plain, paid]) assert.equal((await edit(id, { status: "open" })).status, 200);
    const context = await fitContext(database, accountId, { positions: [], passports: [] }, "Europe/London", NOW);
    const page = await playerOpportunities(database, accountId, context);
    assert.deepEqual(page.all.map(card => [card.id, card.salary]).sort(), [[paid, SALARY], [plain, null]].sort());
    const ask = async (payload: unknown) => playerRequestRoute(request("/api/player/opportunities/requests", "POST", payload), deps, { id: accountId, role: "player", status: "active" }, async () => true, async () => context);
    const refused = await ask({ opportunityId: paid });
    assert.deepEqual([refused.status, await refused.json()], [400, { error: "Tick \"I believe I meet the requirements\" to send the request." }]);
    assert.equal((await ask({ opportunityId: paid, confirmed: true })).status, 200);

    // Requested: a changed or cleared salary is refused with 409; the row is unchanged.
    assert.deepEqual(await edit(paid, { ...body, salary: "€2,500 / month" }), { status: 409, body: { error: SALARY_LOCKED } });
    assert.deepEqual(await edit(paid, { ...body, salary: null }), { status: 409, body: { error: "The salary cannot be changed after a request." } });
    assert.equal(await salaryOf(paid), SALARY);
    // Other fields stay editable with the same salary (trimmed to the same text).
    assert.equal((await edit(paid, { ...body, timing: "Arrive early Jan", salary: ` ${SALARY} ` })).status, 200);
    assert.equal((await database.prepare("SELECT timing FROM opportunities WHERE id = ?").bind(paid).first<{ timing: string }>())?.timing, "Arrive early Jan");
    // Open, close and archive are not edits of the salary.
    assert.equal((await edit(paid, { status: "closed" })).status, 200);
    assert.equal((await edit(paid, { archived: true })).status, 200);
    // A missing row is still 404, never the lock.
    assert.equal((await edit("00000000-0000-0000-0000-000000000000", { ...body, salary: "x" })).status, 404);
    // A row without requests keeps its free edit.
    assert.equal((await edit(plain, { ...body, salary: "€700" })).status, 200);

    // The unpaid Home's read never selects the salary.
    const recent = await recentOpportunities(database, "2026-09-01");
    assert.ok(recent.length >= 1 && !JSON.stringify(recent).includes("€"), "no salary on the unpaid path");
  } finally { await proxy.dispose(); }
});
