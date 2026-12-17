import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { REQUEST_ADMIN_NOTICE_KIND, REQUEST_MESSAGES, fitContext, requestOpportunity } from "../src/server/opportunity-requests";
import type { AdminRequest } from "../src/server/opportunity-requests";
import { RequestQueueCard, requestRowId } from "../src/components/opportunities-page";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

/*
 * Issue #507: a player's opportunity request notifies each active admin once in the bell (linking to /opportunities?request=<id>), in the request's own batch. A disabled admin,
 * Recruitment staff and the player get none, and a refused request (409: locked, duplicate, not a fit) notifies nobody. The Opportunities log highlights that request.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-25T10:00:00Z"), ZONE = "Europe/London", AT = "2026-11-18T02:00:00Z";
const PLAYERS = { fit: "funds_received", cm: "funds_received_split", locked: "overdue" } as const satisfies Record<string, SeedState>;
const STAFF = [["admin-1", "Lore", "admin", "active"], ["admin-2", "Mika", "admin", "active"], ["admin-off", "Gone", "admin", "disabled"], ["recruit-1", "Rae", "staff", "active"]] as const;

async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const [id, name, role, status] of STAFF) await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)").bind(id, name, `${id}@example.test`, role, status).run();
  await database.prepare("INSERT INTO user_hub_access(user_id, hub) VALUES ('recruit-1', 'recruitment')").run();
  for (const [key, state] of Object.entries(PLAYERS)) {
    await run(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-27" }));
    const submission = seedSubmissionId(state);
    await database.prepare("UPDATE payment_plans SET playing_level = 'Semi pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?")
      .bind(ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: [key === "cm" ? "CM" : "ST"] }), submission).run();
    await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES (?, ?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at").bind(submission, AT, AT).run();
    // Fully paid means the amount is in (a stamp alone does not count): the split player has the second payment recorded in full.
    if (state === "funds_received_split") await database.prepare("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, uploaded_at, recorded_at, checked_at, created_at) SELECT 'paid-2', submission_id, 2, 'bank_transfer', split_second_minor, '2026-11-10', ?, ?, ?, ? FROM payment_plans WHERE submission_id = ?").bind(AT, AT, AT, AT, submission).run();
  }
  await database.prepare(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division, positions_json, status)
    VALUES ('se','SE','Semi pro','ST','trial','2026-11-24','any',?,?,'Division 2',?, 'open')`).bind(AT, AT, JSON.stringify(["ST"])).run();
  const account = (key: keyof typeof PLAYERS) => `seed-pay-${PLAYERS[key]}`;
  const ask = async (key: keyof typeof PLAYERS) => {
    const context = await fitContext(database, account(key), { positions: [], passports: [] }, ZONE, NOW);
    return requestOpportunity({ database, zone: ZONE, now: () => NOW }, account(key), context, { opportunityId: "se", confirmed: true });
  };
  const notices = async () => (await database.prepare("SELECT account_id, title, body, href FROM notifications WHERE kind = ? ORDER BY account_id")
    .bind(REQUEST_ADMIN_NOTICE_KIND).all<{ account_id: string; title: string; body: string | null; href: string }>()).results;
  return { ...opened, database, account, ask, notices };
}

const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

test("a request notifies each active admin once, linking to the highlighted request; a disabled admin, Recruitment staff and the player get none", async () => {
  const s = await seeded();
  try {
    const made = await s.ask("fit");
    assert.ok(made.ok);
    const name = (await s.database.prepare("SELECT name FROM account WHERE id = ?").bind(s.account("fit")).first<{ name: string }>())!.name;
    const href = `/opportunities?request=${made.id}`;
    assert.deepEqual(await s.notices(), [
      { account_id: "admin-1", title: `New opportunity request from ${name}`, body: "Sweden · Division 2", href },
      { account_id: "admin-2", title: `New opportunity request from ${name}`, body: "Sweden · Division 2", href },
    ]);
  } finally { await s.proxy.dispose(); }
});

test("a refused request notifies nobody: duplicate, not a fit and a locked player (409)", async () => {
  const s = await seeded();
  try {
    const locked = await quietly(() => s.ask("locked"));
    assert.ok(!locked.ok && locked.status === 409 && locked.reasons?.length, "a lock refuses with its reasons");
    const misfit = await s.ask("cm");
    assert.deepEqual(misfit, { ok: false, status: 409, error: REQUEST_MESSAGES.notFit });
    assert.deepEqual(await s.notices(), []);
    assert.ok((await s.ask("fit")).ok);
    assert.equal((await s.notices()).length, 2);
    assert.deepEqual(await s.ask("fit"), { ok: false, status: 409, error: REQUEST_MESSAGES.duplicate });
    assert.equal((await s.notices()).length, 2, "the duplicate adds none");
  } finally { await s.proxy.dispose(); }
});

test("the Opportunities log highlights the request named in ?request=", () => {
  const row = (id: string): AdminRequest => ({ id, opportunityId: "se", title: "Sweden · Division 2", detail: "Striker · Trial", status: "requested", createdAt: "2026-11-25T10:00:00Z",
    statusAt: "2026-11-25T10:00:00Z", playerName: "A player", contactId: null, stage: "requested", stageLabel: "Requested", deadlineAt: null });
  const html = renderToStaticMarkup(React.createElement(RequestQueueCard, { requests: [row("r-1"), row("r-2")], highlight: "r-2", busy: false, onSet: () => undefined }));
  assert.match(html, new RegExp(`<li id="${requestRowId("r-2")}" class="fxp-row request-highlight" aria-current="true">`));
  assert.match(html, new RegExp(`<li id="${requestRowId("r-1")}" class="fxp-row">`));
  const none = renderToStaticMarkup(React.createElement(RequestQueueCard, { requests: [row("r-1")], highlight: "missing", busy: false, onSet: () => undefined }));
  assert.doesNotMatch(none, /request-highlight/);
});
