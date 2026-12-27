import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { paymentScreen, refusePlayerUpgrade, uploadProof } from "../src/server/payment-flow";
import { PLAYER_PLAN_CHANGE_REFUSED } from "../src/server/plan-change-request";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { upgradeBlock } from "../src/lib/package-upgrade";
import type { UpgradeFacts } from "../src/lib/package-upgrade";
import { TERMS_VERSION, quoteMinor } from "../src/lib/payment-plan";
import { PaymentScreenView } from "../src/components/payment-screen";
import { openPortalDb } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";

/*
 * Issue #359 closed the player's own upgrade (the player cannot change their plan); the pure rule stays for issue #363. Issue #226 was: "Add window 2 before you pay". The card shows only on a One Window plan with the Full letter, before any payment, and the upgrade (one guarded batch) moves the
 * plan to Two Window at the frozen price. Local D1 and R2, a fixed clock, no network, no real mail.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const LOCKED = JSON.stringify({ rates: { USD: "0.9" }, perEur: { USD: "1.1", GBP: "0.85" }, takenAt: "2026-11-17T00:00:00.000Z", source: "test" });

const FACTS: UpgradeFacts = {
  status: "awaiting_payment", package: "one_window", paymentOption: "full", splitCustom: 0, priceOverride: 0, scheduleJson: null, paidInFullCard: 0, paidInFullAt: null,
  letterVersion: "full", oneWindowMinor: 160000, twoWindowMinor: 250000, expired: false, reopenRequestedAt: null, reopenedAt: null, openPayments: 0, splitRow: null,
};

test("the upgrade rule: shown on a One Window Full letter before any payment; each condition hides it", () => {
  assert.equal(upgradeBlock(FACTS), null, "full payment");
  assert.equal(upgradeBlock({ ...FACTS, paymentOption: "split", splitRow: { id: "r", firstMinor: 1, secondMinor: 1 } }), null, "plain split with a Two Window row");
  const hidden: [Partial<UpgradeFacts>, string][] = [
    [{ letterVersion: "two_only" }, "not_full_letter"], [{ letterVersion: null }, "not_full_letter"], [{ package: "two_window" }, "not_one_window"],
    [{ oneWindowMinor: null }, "no_prices"], [{ twoWindowMinor: null }, "no_prices"], [{ twoWindowMinor: 160000 }, "no_prices"],
    [{ status: "proof_uploaded" }, "status"], [{ status: "card_requested" }, "status"], [{ status: "card_link_sent" }, "status"], [{ status: "funds_received" }, "status"],
    [{ expired: true }, "expired"], [{ reopenRequestedAt: "2026-11-17T00:00:00Z" }, "reopen_pending"], [{ openPayments: 1 }, "payment"],
    [{ priceOverride: 1 }, "custom"], [{ scheduleJson: "[]" }, "custom"], [{ splitCustom: 1 }, "custom"], [{ paidInFullAt: "2026-11-17T00:00:00Z" }, "paid_in_full"],
    [{ paymentOption: "split" }, "no_split_row"],
  ];
  for (const [change, reason] of hidden) assert.equal(upgradeBlock({ ...FACTS, ...change }), reason, JSON.stringify(change));
  assert.equal(upgradeBlock({ ...FACTS, reopenRequestedAt: "2026-11-17T00:00:00Z", reopenedAt: "2026-11-17T00:25:00Z" }), null, "a reopened offer shows it again");
});

async function world(state: SeedState, pathway: { version?: string; one?: number | null; two?: number | null } | null = {}) {
  const opened = await openPortalDb(), { database } = opened;
  const at = "2026-11-01T00:00:00.000Z";
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
    database.prepare("INSERT INTO price_lists(id, name, created_at, updated_at) VALUES ('pl-up', 'Up', ?, ?)").bind(at, at),
    database.prepare(`INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES
      ('pr-up-one', 'pl-up', 'one_window', 160000, 90000, 80000, ?, ?), ('pr-up-two', 'pl-up', 'two_window', 250000, 140000, 120000, ?, ?)`).bind(at, at, at, at),
  ]);
  await run(database, seedSettingsSql(at));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25", closerEmail: "kaz@example.test" }));
  const id = sub(state), split = state === "awaiting_payment_split";
  // The plan as the closer form saves a One Window offer from the "Up" list (#223): €1,600 in full, or €900 + €800; the letter snapshot is already sent.
  await database.batch([
    database.prepare(`UPDATE payment_plans SET price_row_id = 'pr-up-one', price_list_name = 'Up', bt_price_minor = ?, standard_price_minor = 160000, split_first_minor = ?, split_second_minor = ?,
      fx_rates_json = ?, letter_snapshot_json = '{"sent":true}' WHERE submission_id = ?`).bind(split ? 170000 : 160000, split ? 90000 : null, split ? 80000 : null, LOCKED, id),
    ...(pathway ? [database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version,
      one_window_minor, two_window_minor, created_at, updated_at) VALUES (?, 'undecided', 0, '2027-01', 'Semi Pro', 'mens_minutes', 12, 'Entry Pro', 'full_season', ?, ?, ?, ?, ?)`)
      .bind(id, pathway.version ?? "full", pathway.one === undefined ? 160000 : pathway.one, pathway.two === undefined ? 250000 : pathway.two, at, at)] : []),
  ]);
  let clock = NOW;
  const mails: string[] = [];
  const flow: FlowDeps = { database, files: opened.files, mailer: async mail => { mails.push(mail.to); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => clock };
  const player = { id: `seed-pay-${state}`, role: "player", status: "active" };
  const upgrade = () => quietly(() => refusePlayerUpgrade(new Request(`${ORIGIN}/api/player/payment/upgrade`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test" } })));
  const upload = async () => {
    const file = receiptFile(), form = new FormData(); form.set("proof", file, file.name); form.set("terms", TERMS_VERSION);
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    return quietly(() => uploadProof(new Request(`${ORIGIN}/api/player/payment/proof`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }), flow, player));
  };
  const plan = () => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, string | number | null>>();
  const events = async (kind: string) => (await database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = ?").bind(id, kind).all<{ actor_user_id: string | null; detail_json: string }>()).results;
  const screen = () => paymentScreen(flow, player);
  const markup = async () => renderToStaticMarkup(createElement(PaymentScreenView, { screen: (await screen())!, embedded: true }));
  const sql = (text: string, ...binds: unknown[]) => database.prepare(text).bind(...binds).run();
  return { ...opened, id, flow, player, mails, upgrade, upload, plan, events, screen, markup, sql, setClock: (ms: number) => { clock = ms; } };
}

test("issue #359: no upgrade card before payment and the upgrade route answers 403; the plan stays and a proof declares the agreed price", async () => {
  const w = await world("awaiting_payment");
  try {
    const shown = await w.markup();
    assert.doesNotMatch(shown, /Add window 2 before you pay|Upgrade to Two Window/);
    assert.match(shown, /Request a change to my plan/);
    const refused = await w.upgrade();
    assert.equal(refused.status, 403);
    assert.equal(((await refused.json()) as { error: string }).error, PLAYER_PLAN_CHANGE_REFUSED);
    const plan = (await w.plan())!;
    assert.deepEqual([plan.package, plan.bt_price_minor, plan.windows], ["one_window", 160000, "Winter 2027"]);
    assert.equal((await w.events("package_upgraded")).length, 0);
    assert.deepEqual(w.mails, [], "no email");
    assert.equal((await w.upload()).status, 200);
    const proof = await w.database.prepare("SELECT declared_currency, declared_amount_minor FROM plan_payments WHERE submission_id = ?").bind(w.id).first<{ declared_currency: string; declared_amount_minor: number }>();
    assert.equal(proof?.declared_amount_minor, quoteMinor(160000, proof!.declared_currency, { USD: "1.1", GBP: "0.85" }));
  } finally { await w.proxy.dispose(); }
});
