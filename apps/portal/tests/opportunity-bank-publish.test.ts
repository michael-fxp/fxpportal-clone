import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { BANK_ALREADY_PUBLISHED, BANK_ARCHIVED, bankPassport, bankPositionsNote, bankPublishedLabel, draftFromBank } from "../src/lib/opportunity-bank";
import type { BankRow } from "../src/lib/opportunity-bank";
import { blankOpportunityDraft, liveOpportunityCard, opportunityBody, opportunitySchema } from "../src/lib/opportunities";
import type { FitPlayer, LiveOpportunity } from "../src/lib/opportunities";
import { bankPublishRoute, bankRowRoute, listBank } from "../src/server/opportunity-bank";
import { opportunitiesRoute, opportunityRoute } from "../src/server/journey-admin";
import { alertNewOpportunity } from "../src/server/opportunity-responses";
import { fitContext, playerOpportunities } from "../src/server/opportunity-requests";
import type { FlowDeps } from "../src/server/payment-flow";
import { PlayerOpportunitiesView } from "../src/components/player-opportunities";
import { timingHelp } from "../src/components/opportunity-form";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #482 (epic #474 W1): "Publish to players" on an Opportunity Bank row. The Opportunities log form opens prefilled from the bank (owner decision 5 of 8 Dec 2026: the
 * first 4 positions, none for an Any position row), saving makes a normal log row with `bank_id`, Perks and Requirements, and no pay. Once while open (409), the bank row
 * shows Published, archiving the bank row leaves the opportunity alone, the live card shows Perks and Requirements and never pay, and the publish alerts the same players
 * as a manual row opened from the log.
 */
Object.assign(globalThis, { React });
const ORIGIN = "http://localhost:3000", NOW = Date.parse("2026-12-09T10:00:00Z"), TODAY = "2026-12-09", ZONE = "Europe/London";
const request = (path: string, method: string, body?: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false, hubs: [] };
const RECRUITER = { id: "staff-rec", role: "staff", status: "active", mustChangePassword: false, hubs: ["recruitment"] };
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error, info = console.log; console.error = () => undefined; console.log = () => undefined; try { return await work(); } finally { console.error = error; console.log = info; } };
const PAY = "SEK 99999 per month secret";

const bankRow = (patch: Partial<BankRow> = {}): BankRow => ({
  id: "bank-x", country: "SE", region: "target_nordics", league: "Division 2 Norra", positions: ["ST", "RW"], passportRule: "EU only", passportGroup: "eu_required", pay: PAY,
  perks: "Housing and car", requirements: "Recent video and CV", timing: "Arrive early January", archived: false, published: null, ...patch,
});

test("draftFromBank: the mapping, dated today; level tier, ages, trial or signing and salary empty; never pay", () => {
  const draft = draftFromBank(bankRow(), TODAY);
  assert.deepEqual(draft, {
    ...blankOpportunityDraft(), country: "SE", division: "Division 2 Norra", positions: ["ST", "RW"], passport: "eu", timing: "Arrive early January",
    perks: "Housing and car", requirements: "Recent video and CV", opportunityOn: TODAY, kind: "", levelTier: "", ageMin: "", ageMax: "", salary: "",
  });
  assert.ok(!JSON.stringify(draft).includes("99999") && !("pay" in draft), "pay is never copied");
  assert.ok(!JSON.stringify(opportunityBody(draft)).includes("99999"));
  // Decision 9: EU required is EU only, every other group is Any passport.
  assert.equal(bankPassport("eu_required"), "eu");
  for (const group of ["open_non_eu", "locals_only", "asian_ofc_slot", "not_stated"] as const) {
    assert.equal(bankPassport(group), "any", group);
    assert.equal(draftFromBank(bankRow({ passportGroup: group }), TODAY).passport, "any", group);
  }
  // Owner decision 5: the first 4 positions; an Any position row opens with none ticked.
  const many = bankRow({ positions: ["GK", "CB", "CM", "ST", "RW", "LW", "CAM"] });
  assert.deepEqual(draftFromBank(many, TODAY).positions, ["GK", "CB", "CM", "ST"]);
  assert.match(bankPositionsNote(many), /^The bank lists 7 positions \(GK, CB, CM, ST, RW, LW, CAM\)\. The first 4 are ticked/);
  assert.deepEqual(draftFromBank(bankRow({ positions: [] }), TODAY).positions, []);
  assert.match(bankPositionsNote(bankRow({ positions: [] })), /^The bank lists any position\. Tick up to 4 positions before you publish\.$/);
  assert.equal(bankPositionsNote(bankRow()), "");
  // Blank optional texts stay blank.
  const bare = draftFromBank(bankRow({ perks: null, requirements: null, timing: null }), TODAY);
  assert.deepEqual([bare.perks, bare.requirements, bare.timing], ["", "", ""]);
});

test("the form: timing over 40 says so before Save; perks and requirements keep the bank's caps", () => {
  assert.match(timingHelp("x".repeat(41)), /^Keep the timing to 40 characters\. It has 41: shorten it before you save\.$/);
  assert.match(timingHelp("Arrive early Jan"), /^For example/);
  const base = { country: "SE", levelTier: "Semi Pro", positions: ["ST"], kind: "trial", opportunityOn: TODAY, passport: "any" };
  assert.ok(opportunitySchema.safeParse({ ...base, perks: "p".repeat(120), requirements: "r".repeat(200) }).success);
  assert.equal(opportunitySchema.safeParse({ ...base, perks: "p".repeat(121) }).error?.issues[0]?.message, "Keep the perks to 120 characters.");
  assert.equal(opportunitySchema.safeParse({ ...base, requirements: "r".repeat(201) }).error?.issues[0]?.message, "Keep the requirements to 200 characters.");
  const blank = opportunitySchema.safeParse({ ...base, perks: "  ", requirements: "" });
  assert.ok(blank.success && blank.data.perks === null && blank.data.requirements === null);
  assert.equal(bankPublishedLabel({ opportunityId: "o", status: "open", archived: false, live: true }), "Published · Open");
  assert.equal(bankPublishedLabel({ opportunityId: "o", status: "closed", archived: false, live: false }), "Published · Closed");
  assert.equal(bankPublishedLabel({ opportunityId: "o", status: "open", archived: true, live: false }), "Published · Archived");
});

test("the form and /opportunities never import the bank", () => {
  for (const file of ["../src/components/opportunity-form.tsx", "../src/components/opportunities-page.tsx", "../src/app/(app)/opportunities/page.tsx", "../src/server/journey-admin.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), "utf8"), /opportunity[-_]bank/, file);
  }
});

/** Players: "fit" (striker, EU passport, live), "nonEu" (striker, Brazilian passport, live: not a fit for EU only), "cm" (midfielder, live), "idle" (striker, not live). */
const PLAYERS = { fit: "funds_received", nonEu: "funds_received_split", cm: "overdue", idle: "proof_uploaded" } as const satisfies Record<string, SeedState>;
async function seeded() {
  const opened = await openPortalDb(), { database } = opened, at = "2026-11-18T02:00:00Z", sent: unknown[] = [];
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)").bind(ADMIN.id, "Lore", "lore@example.test", "admin", "active").run();
  for (const [key, state] of Object.entries(PLAYERS)) {
    await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-12-27" }));
    const submission = seedSubmissionId(state);
    await database.prepare("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?")
      .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: key === "fit" ? "Sweden" : "Brazil", positions: [key === "cm" ? "CM" : "ST"] }), submission).run();
    if (key !== "idle") await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, at).run();
  }
  const bank = (id: string, patch: { positions?: string[]; group?: string; timing?: string | null } = {}) => database.prepare(`INSERT INTO opportunity_bank(id, country, league, positions_json, passport_rule,
    passport_group, pay, perks, requirements, timing, archived_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,NULL,?,?)`)
    .bind(id, "SE", "Division 2 Norra", JSON.stringify(patch.positions ?? ["ST", "RW"]), "EU only", patch.group ?? "eu_required", PAY, "Housing and car", "Recent video and CV",
      patch.timing === undefined ? "Arrive early January" : patch.timing, at, at).run();
  const flow: FlowDeps = { database, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => NOW };
  let ids = 0;
  const deps = { database, now: () => NOW, newId: () => `opp-${++ids}`, onOpened: async (id: string) => alertNewOpportunity(flow, id) };
  const account = (key: keyof typeof PLAYERS) => `seed-pay-${PLAYERS[key]}`;
  const alerted = async (opportunityId: string) => (await database.prepare("SELECT account_id FROM opportunity_alerts WHERE opportunity_id = ? ORDER BY account_id").bind(opportunityId).all<{ account_id: string }>()).results.map(row => row.account_id);
  return { ...opened, database, sent, flow, deps, bank, account, alerted };
}
type Seeded = Awaited<ReturnType<typeof seeded>>;
const form = (patch: Record<string, unknown> = {}) => ({
  ...opportunityBody({ ...draftFromBank(bankRow(), TODAY), levelTier: "Semi Pro", kind: "trial", timing: "Arrive early Jan" }), ...patch,
});
async function publish(s: Seeded, id: string, body: unknown, user: Parameters<typeof bankPublishRoute>[2] = RECRUITER) {
  const response = await quietly(() => bankPublishRoute(request(`/api/opportunity-bank/${id}/publish`, "POST", body), s.deps, user, id));
  return { status: response.status, body: await response.json() as { opportunityId?: string; error?: string } };
}

test("publish: one open log row with bank_id, perks and requirements and no pay; the live players it fits are alerted once", async () => {
  const s = await seeded();
  try {
    await s.bank("bank-a");
    const published = await publish(s, "bank-a", { opportunity: form(), status: "open" });
    assert.equal(published.status, 201);
    const id = published.body.opportunityId!;
    const row = await s.database.prepare("SELECT * FROM opportunities WHERE id = ?").bind(id).first<Record<string, unknown>>();
    assert.ok(row);
    assert.deepEqual([row.bank_id, row.status, row.archived_at, row.country, row.division, row.positions_json, row.passport, row.perks, row.requirements, row.timing, row.opportunity_on, row.created_by],
      ["bank-a", "open", null, "SE", "Division 2 Norra", "[\"ST\",\"RW\"]", "eu", "Housing and car", "Recent video and CV", "Arrive early Jan", TODAY, RECRUITER.id]);
    assert.ok(!Object.keys(row).some(key => /pay/i.test(key)), "the table has no pay column");
    assert.ok(!JSON.stringify(row).includes("99999"), "no pay value anywhere on the row");
    assert.equal(row.salary, null, "salary is never prefilled from pay");
    assert.deepEqual(await s.alerted(id), [s.account("fit")], "only the live EU striker fits");
    assert.equal(s.sent.length, 1, "one email");
    // The bank row shows Published, open.
    assert.deepEqual((await listBank(s.database)).find(item => item.id === "bank-a")?.published, { opportunityId: id, status: "open", archived: false, live: true });
  } finally { await s.proxy.dispose(); }
});

test("publish and the manual create send the same alerts to the same players (one shared alert function)", async () => {
  const s = await seeded();
  try {
    await s.bank("bank-b", { group: "open_non_eu" });
    const body = form({ passport: "any" });
    const fromBank = (await publish(s, "bank-b", { opportunity: body })).body.opportunityId!;
    const created = await opportunitiesRoute(request("/api/opportunities", "POST", body), s.deps, ADMIN);
    const manual = (await created.json() as { id: string }).id;
    assert.deepEqual(await s.alerted(manual), [], "a manual row starts closed");
    assert.equal((await quietly(() => opportunityRoute(request(`/api/opportunities/${manual}`, "PATCH", { status: "open" }), s.deps, ADMIN, manual))).status, 200);
    assert.deepEqual(await s.alerted(fromBank), [s.account("fit"), s.account("nonEu")].sort());
    assert.deepEqual(await s.alerted(fromBank), await s.alerted(manual), "the same players");
    const titles = await s.database.prepare("SELECT title, body FROM notifications WHERE kind = 'opportunity_alert' AND id LIKE ? ORDER BY id").bind(`opportunity-alert:${fromBank}:%`).all();
    const manualTitles = await s.database.prepare("SELECT title, body FROM notifications WHERE kind = 'opportunity_alert' AND id LIKE ? ORDER BY id").bind(`opportunity-alert:${manual}:%`).all();
    assert.deepEqual(titles.results, manualTitles.results, "the same notice");
    assert.equal(s.sent.length, 4, "two emails each");
    for (const mail of s.sent as { text: string; html: string }[]) assert.ok(!mail.text.includes("99999") && !mail.html.includes("99999"), "no pay in the email");
  } finally { await s.proxy.dispose(); }
});

test("positions, timing and status: none is refused, 5 refused, timing over 40 refused then saved; Closed alerts nobody", async () => {
  const s = await seeded();
  try {
    await s.bank("bank-any", { positions: [] });
    await s.bank("bank-many", { positions: ["GK", "CB", "CM", "ST", "RW", "LW"] });
    await s.bank("bank-long", { timing: "Travel late December or the first week of January" });
    const anyDraft = { ...draftFromBank({ ...bankRow({ positions: [] }), id: "bank-any" }, TODAY), levelTier: "Semi Pro", kind: "trial" };
    assert.deepEqual(await publish(s, "bank-any", { opportunity: opportunityBody(anyDraft) }), { status: 400, body: { error: "Choose at least one position." } });
    assert.equal((await publish(s, "bank-any", { opportunity: opportunityBody({ ...anyDraft, positions: ["GK", "CB", "CM", "ST", "RW"] }) })).body.error, "Choose at most 4 positions.");
    assert.equal((await publish(s, "bank-any", { opportunity: opportunityBody({ ...anyDraft, positions: ["CM"] }) })).status, 201);
    const manyDraft = draftFromBank(bankRow({ positions: ["GK", "CB", "CM", "ST", "RW", "LW"] }), TODAY);
    assert.deepEqual(manyDraft.positions, ["GK", "CB", "CM", "ST"]);
    assert.equal((await publish(s, "bank-many", { opportunity: opportunityBody({ ...manyDraft, positions: ["CB", "ST", "RW", "LW"], levelTier: "Semi Pro", kind: "signing" }) })).status, 201);
    const longDraft = { ...draftFromBank(bankRow({ timing: "Travel late December or the first week of January" }), TODAY), levelTier: "Semi Pro", kind: "trial" };
    assert.deepEqual(await publish(s, "bank-long", { opportunity: opportunityBody(longDraft) }), { status: 400, body: { error: "Keep the timing to 40 characters." } });
    const saved = await publish(s, "bank-long", { opportunity: opportunityBody({ ...longDraft, timing: "Travel late Dec or early Jan" }), status: "closed" });
    assert.equal(saved.status, 201);
    assert.deepEqual(await s.database.prepare("SELECT status, timing FROM opportunities WHERE id = ?").bind(saved.body.opportunityId).first(), { status: "closed", timing: "Travel late Dec or early Jan" });
    assert.deepEqual(await s.alerted(saved.body.opportunityId!), [], "Closed alerts nobody");
    assert.equal((await publish(s, "bank-long", { opportunity: opportunityBody({ ...longDraft, timing: "x" }), status: "maybe" })).status, 400);
    assert.equal((await publish(s, "bank-long", { opportunity: { ...opportunityBody({ ...longDraft, timing: "x" }), pay: PAY } })).status, 400, "the log's schema has no pay field");
  } finally { await s.proxy.dispose(); }
});

test("once while open: 409; after close or archive it publishes again; bank edits and bank archive leave the opportunity and its requests alone", async () => {
  const s = await seeded();
  try {
    await s.bank("bank-c");
    const first = (await publish(s, "bank-c", { opportunity: form() })).body.opportunityId!;
    assert.deepEqual(await publish(s, "bank-c", { opportunity: form() }), { status: 409, body: { error: BANK_ALREADY_PUBLISHED } });
    const patch = (id: string, body: unknown) => quietly(() => opportunityRoute(request(`/api/opportunities/${id}`, "PATCH", body), s.deps, ADMIN, id));
    await patch(first, { status: "closed" });
    assert.deepEqual((await listBank(s.database)).find(item => item.id === "bank-c")?.published, { opportunityId: first, status: "closed", archived: false, live: false });
    const second = (await publish(s, "bank-c", { opportunity: form() })).body.opportunityId!;
    assert.notEqual(second, first);
    assert.equal((await listBank(s.database)).find(item => item.id === "bank-c")?.published?.opportunityId, second, "the open one shows");
    await patch(second, { archived: true });
    const third = await publish(s, "bank-c", { opportunity: form() });
    assert.equal(third.status, 201, "after archive it publishes again");
    const live = third.body.opportunityId!;
    await s.database.prepare("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at) VALUES ('req-1', ?, ?, 'requested', ?, ?)")
      .bind(live, s.account("fit"), "2026-12-09T10:00:00Z", "2026-12-09T10:00:00Z").run();
    const snapshot = async () => [await s.database.prepare("SELECT * FROM opportunities WHERE id = ?").bind(live).first(), (await s.database.prepare("SELECT * FROM opportunity_requests WHERE opportunity_id = ?").bind(live).all()).results];
    const before = await snapshot();
    // Decision 7: a bank edit does not change the published row.
    const edit = await quietly(() => bankRowRoute(request("/api/opportunity-bank/bank-c", "PATCH", {
      country: "NO", league: "OBOS-ligaen", positions: ["GK"], passportRule: "Any", passportGroup: "not_stated", pay: "NOK 1", perks: "None", requirements: "None", timing: "Now",
    }), s.deps, RECRUITER, "bank-c"));
    assert.equal(edit.status, 200);
    assert.deepEqual(await snapshot(), before);
    // Decision 12: archiving the bank row leaves the opportunity open and its requests untouched; an archived bank row cannot be published.
    assert.equal((await quietly(() => bankRowRoute(request("/api/opportunity-bank/bank-c", "PATCH", { archived: true }), s.deps, RECRUITER, "bank-c"))).status, 200);
    assert.deepEqual(await snapshot(), before);
    await patch(live, { status: "closed" });
    assert.deepEqual(await publish(s, "bank-c", { opportunity: form() }), { status: 409, body: { error: BANK_ARCHIVED } });
    assert.equal((await publish(s, "bank-missing", { opportunity: form() })).status, 404);
  } finally { await s.proxy.dispose(); }
});

test("permission: only opportunities.manage publishes (403); signed out 401; a cross-site POST is refused; a GET is 405", async () => {
  const s = await seeded();
  try {
    await s.bank("bank-d");
    for (const user of [
      { id: "staff-cv", role: "staff", status: "active", hubs: ["player_management", "creatives"] }, { id: "closer-1", role: "closer", status: "active", hubs: [] },
      { id: "partner-1", role: "partner", status: "active", hubs: [] }, { id: "player-1", role: "player", status: "active", hubs: [] },
    ]) assert.equal((await publish(s, "bank-d", { opportunity: form() }, user)).status, 403, user.id);
    assert.equal((await publish(s, "bank-d", { opportunity: form() }, null)).status, 401);
    const crossSite = await bankPublishRoute(request("/api/opportunity-bank/bank-d/publish", "POST", { opportunity: form() }, "https://evil.example"), s.deps, ADMIN, "bank-d");
    assert.equal(crossSite.status, 403);
    assert.equal((await bankPublishRoute(request("/api/opportunity-bank/bank-d/publish", "GET"), s.deps, ADMIN, "bank-d")).status, 405);
    assert.equal(await s.database.prepare("SELECT COUNT(*) AS n FROM opportunities WHERE bank_id = 'bank-d'").first("n"), 0);
    assert.equal((await publish(s, "bank-d", { opportunity: form() }, ADMIN)).status, 201, "admins may");
  } finally { await s.proxy.dispose(); }
});

test("the live player's card shows Perks and Requirements and never pay, in the JSON and the markup", async () => {
  const s = await seeded();
  try {
    await s.bank("bank-e");
    const id = (await publish(s, "bank-e", { opportunity: form() })).body.opportunityId!;
    const context = await fitContext(s.database, s.account("fit"), { positions: [], passports: [] }, ZONE, NOW);
    const page = await playerOpportunities(s.database, s.account("fit"), context);
    const card = page.all.find(item => item.id === id)!;
    assert.equal(card.title, "Sweden · Division 2 Norra");
    assert.equal(card.detail, "Striker or right winger · Trial · Arrive early Jan");
    assert.deepEqual(card.chips, ["EU only", "Minimum level: Semi Pro"]);
    assert.deepEqual(card.facts, [{ label: "Perks", text: "Housing and car" }, { label: "Requirements", text: "Recent video and CV" }]);
    assert.ok(card.fits);
    assert.ok(!JSON.stringify(page).includes("99999") && !/"pay"|bank/i.test(JSON.stringify(page)), "no pay and no bank id in the player's JSON");
    const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never },
      createElement(PlayerOpportunitiesView, { data: { ...page, lock: { locked: false }, settle: null } as never })));
    assert.ok(html.includes("<dt>Perks</dt><dd>Housing and car</dd>") && html.includes("<dt>Requirements</dt><dd>Recent video and CV</dd>"));
    assert.ok(!html.includes("99999") && !html.includes(PAY), "the bank's pay is in no player markup");
  } finally { await s.proxy.dispose(); }
});

test("liveOpportunityCard: no Perks or Requirements, no facts", () => {
  const row: LiveOpportunity = {
    id: "o1", country: "SE", levelTier: "Semi Pro", position: "ST", kind: "trial", opportunityOn: TODAY, passport: "any", archived: false,
    status: "open", division: null, positions: ["ST"], ageMin: null, ageMax: null, timing: null, salary: null, perks: null, requirements: null,
  };
  const player: FitPlayer = { positions: ["ST"], passport: "EU", tier: "Semi Pro", age: 21 };
  assert.deepEqual(liveOpportunityCard(row, player, [], () => null, null).facts, []);
  assert.deepEqual(liveOpportunityCard({ ...row, perks: "Car" }, player, [], () => null, null).facts, [{ label: "Perks", text: "Car" }]);
});
