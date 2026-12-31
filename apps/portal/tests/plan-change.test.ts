import assert from "node:assert/strict";
import test from "node:test";
import { PROGRAM_LOCKED_ERROR, TWO_ONLY_ERROR, validatePlanChange } from "../src/lib/payment-plan";
import type { PriceRow } from "../src/lib/price-book";
import { PACKAGE_UPGRADED_SUBJECT, updatedLetterMail, updatedPaymentText } from "../src/lib/payment-flow-mail";
import { PLAN_CHANGE_CLOSED, PLAN_CHANGE_CUSTOM, PLAN_CHANGE_NOT_OWNER, PLAN_CHANGE_SAME, PLAN_CHANGE_STALE, adjustAmountDue, changePlan, decidePlanChangeApproval, planVersions, updatedLetterMails } from "../src/server/plan-change";
import { letterSnapshot, loadPlan, planAction, refusePlayerUpgrade } from "../src/server/payment-flow";
import { PLAYER_PLAN_CHANGE_REFUSED } from "../src/server/plan-change-request";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";

/*
 * Issue #337, PR D: a closer (their own plan) or an admin changes the plan before payment. Each save makes a plan version and its own letter PDF; email 27 goes once per version
 * and recipient, only after both are saved, and never for a replaced version or once a payment or proof is in. Local D1 and R2, a fixed clock, no network, a capturing mailer.
 */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

const BOOK: PriceRow[] = [
  { id: "one", listId: "l", listName: "Up", program: "one_window", fullMinor: 160000, firstMinor: 90000, secondMinor: 80000, archived: false },
  { id: "two", listId: "l", listName: "Up", program: "two_window", fullMinor: 250000, firstMinor: 160000, secondMinor: 100000, archived: false },
];

test("the change follows the closer form's price rules and changes nothing else", () => {
  const context = { package: "one_window", letterVersion: "full", hasPathway: true };
  const ok = validatePlanChange({ priceRowId: "two", paymentOption: "split" }, "2026-11-18", BOOK, context);
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.change.package, "two_window"); assert.equal(ok.change.paymentOption, "split"); assert.equal(ok.change.custom, false);
    assert.deepEqual(ok.change.split, { firstMinor: 160000, secondMinor: 100000, dueDate: null }); assert.equal(ok.change.price.btMinor, 260000); assert.deepEqual(ok.change.listPrices, { oneMinor: 160000, twoMinor: 250000 });
  }
  const custom = validatePlanChange({ priceRowId: "one", paymentOption: "full", customAmount: "1500" }, "2026-11-18", BOOK, context);
  assert.ok(custom.ok && custom.change.custom && custom.change.price.btMinor === 150000, "a custom amount is a custom price");
  const schedule = validatePlanChange({ priceRowId: "one", paymentOption: "custom", instalments: JSON.stringify([{ amount: "800", dueOn: "2026-11-20" }, { amount: "800", dueOn: "2026-12-20" }]) }, "2026-11-18", BOOK, context);
  assert.ok(schedule.ok && schedule.change.paymentOption === "split" && schedule.change.schedule?.length === 2, "Custom is stored as a split with its schedule");
  const refused: [unknown, Partial<typeof context>, string, string][] = [
    [{ priceRowId: "two", offerExpiresOn: "2027-01-01" }, {}, "change", "the deadline cannot change"],
    [{ priceRowId: "two", reference: "FXP-OTHER" }, {}, "change", "the reference cannot change"],
    [{ priceRowId: "missing" }, {}, "priceRowId", "a row off the list"],
    [{ priceRowId: "one", paymentOption: "weekly" }, {}, "paymentOption", "an unknown option"],
    [{ priceRowId: "one", paymentOption: "custom", instalments: "[]" }, {}, "instalments", "Custom needs 2 to 12 instalments"],
    [{ priceRowId: "one" }, { letterVersion: "two_only" }, "priceRowId", "a Two Window only letter"],
    [{ priceRowId: "two" }, { hasPathway: false }, "priceRowId", "no Pathway: the program stays"],
  ];
  for (const [body, extra, key, label] of refused) {
    const result = validatePlanChange(body, "2026-11-18", BOOK, { ...context, ...extra });
    assert.ok(!result.ok && result.errors[key], label);
  }
  const twoOnly = validatePlanChange({ priceRowId: "one" }, "2026-11-18", BOOK, { ...context, letterVersion: "two_only" });
  assert.ok(!twoOnly.ok && twoOnly.errors.priceRowId === TWO_ONLY_ERROR);
  const locked = validatePlanChange({ priceRowId: "two" }, "2026-11-18", BOOK, { ...context, hasPathway: false });
  assert.ok(!locked.ok && locked.errors.priceRowId === PROGRAM_LOCKED_ERROR);
});

test("email 27: the subject names the player, the summary shows program, payment, investment and the unchanged place-held date; no amount or reference in the subject", () => {
  const input = { playerName: "Ana Silva", program: "Two Window", payment: updatedPaymentText({ paymentOption: "split", btPriceMinor: 260000, splitFirstMinor: 160000, splitSecondMinor: 100000, schedule: null }), investment: "€2,600.00", heldUntilOn: "2026-11-30", baseUrl: ORIGIN };
  const player = updatedLetterMail({ ...input, to: "ana@example.test", copy: false }), copy = updatedLetterMail({ ...input, to: "pat@example.test", copy: true });
  assert.equal(player.subject, "Ana, your updated Acceptance Letter");
  assert.equal(copy.subject, "Ana's updated Acceptance Letter");
  for (const mail of [player, copy]) {
    for (const part of ["Program: Two Window", "Payment: Split, €1,600.00 now and €1,000.00 later", "Investment: €2,600.00", "Place held until: 30/11/2026", "replaces the earlier version"]) assert.ok(mail.text.includes(part), part);
    assert.ok(!/€|FXP-|\.pdf/.test(mail.subject), "no amount, reference or file name in the subject");
    assert.ok(mail.html.includes("30/11/2026") && mail.html.includes("Updated letter"));
  }
  assert.equal(updatedPaymentText({ paymentOption: "full", btPriceMinor: 1, splitFirstMinor: null, splitSecondMinor: null, schedule: null }), "In full");
});

async function world(state: SeedState = "awaiting_payment", options: { letterSent?: boolean; parentEmail?: string } = {}) {
  const opened = await openPortalDb(), { database, files } = opened;
  const at = "2026-11-01T00:00:00.000Z", id = seedSubmissionId(state);
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)"),
    // Issue #363: Lore is also the funds approver (a full to split change by them applies at once).
    database.prepare("UPDATE account SET is_funds_approver = 1 WHERE id = 'lore'"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('ada','Ada Admin','ada@example.test','admin','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz Closer','kaz@example.test','closer','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-other','Oli Closer','oli@example.test','closer','active',1)"),
    database.prepare("INSERT INTO price_lists(id, name, created_at, updated_at) VALUES ('pl-up', 'Up', ?, ?)").bind(at, at),
    database.prepare(`INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES
      ('pr-up-one', 'pl-up', 'one_window', 160000, 90000, 80000, ?, ?), ('pr-up-two', 'pl-up', 'two_window', 250000, 160000, 100000, ?, ?)`).bind(at, at, at, at),
    database.prepare("INSERT INTO price_list_closers(account_id, list_id, assigned_at) VALUES ('closer-kaz', 'pl-up', ?), ('closer-other', 'pl-up', ?)").bind(at, at),
  ]);
  await run(database, seedSettingsSql(at));
  await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-25", closerEmail: "kaz@example.test" }));
  await database.batch([
    // A split seed keeps a split of the row's price (issue #506 starts from a Split plan).
    database.prepare(`UPDATE payment_plans SET price_row_id = 'pr-up-one', price_list_name = 'Up', bt_price_minor = 160000, standard_price_minor = 160000, saving_minor = 0,
      split_first_minor = CASE WHEN payment_option = 'split' THEN 90000 ELSE split_first_minor END, split_second_minor = CASE WHEN payment_option = 'split' THEN 70000 ELSE split_second_minor END WHERE submission_id = ?`).bind(id),
    database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version,
      one_window_minor, two_window_minor, created_at, updated_at) VALUES (?, 'undecided', 0, '2027-01', 'Semi Pro', 'mens_minutes', 12, 'Entry Pro', 'full_season', 'full', 160000, 250000, ?, ?)`).bind(id, at, at),
    // The first letter went: its step is complete and its PDF is stored (version 1 keeps it).
    database.prepare("INSERT INTO letter_files(submission_id, object_key, values_hash, stored_at) VALUES (?, ?, 'h1', ?)").bind(id, `letters/${id}/FXP-FIRST.pdf`, at),
    ...(options.letterSent === false ? [] : [database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?)").bind(`activation:letter:${id}`, at, at)]),
    ...(options.parentEmail ? [
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('parent-1','Pat Parent',?,'parent','active',1)").bind(options.parentEmail),
      database.prepare("UPDATE payment_plans SET parent_account_id = 'parent-1' WHERE submission_id = ?").bind(id),
    ] : []),
  ]);
  await files.put(`letters/${id}/FXP-FIRST.pdf`, new TextEncoder().encode("%PDF-first"));
  const mails: Mail[] = [];
  const flow: FlowDeps = { database, files, mailer: async mail => { mails.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW };
  const staff = { lore: { id: "lore", role: "admin", status: "active" }, ada: { id: "ada", role: "admin", status: "active" }, kaz: { id: "closer-kaz", role: "closer", status: "active" }, other: { id: "closer-other", role: "closer", status: "active" } };
  const change = (who: keyof typeof staff, body: Record<string, unknown>, target = id) => quietly(async () => {
    const response = await changePlan(new Request(`${ORIGIN}/api/approvals/${target}/plan-change`, { method: "POST", body: JSON.stringify(body), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } }), flow, staff[who], target);
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  });
  const plan = () => database.prepare("SELECT * FROM payment_plans WHERE submission_id = ?").bind(id).first<Record<string, string | number | null>>();
  const versions = async () => (await database.prepare("SELECT * FROM plan_versions WHERE submission_id = ? ORDER BY version").bind(id).all<{ version: number; values_json: string; letter_key: string | null; changed_by: string }>()).results;
  // The first letter's step: open, so a version's own send claims nothing (`letterDone(false)`), then done, so a later send of that version is decided by the guard alone.
  const letterDone = (done: boolean) => done
    ? database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET completed_at = excluded.completed_at").bind(`activation:letter:${id}`, at, at).run()
    : database.prepare("DELETE FROM scheduled_sends WHERE key = ?").bind(`activation:letter:${id}`).run();
  const send = (version: number) => quietly(() => updatedLetterMails(flow, id, version, { bytes: new TextEncoder().encode("%PDF-v"), snapshot: { deadlineAt: "2026-11-25T23:59:00.000Z", zone: "UTC", heldUntil: "" } }));
  const updated = () => mails.filter(mail => /updated Acceptance Letter/.test(mail.subject));
  // Issue #590: the player's mail when a change moves them to a program with more windows.
  const upgraded = () => mails.filter(mail => mail.subject === PACKAGE_UPGRADED_SUBJECT);
  return { ...opened, id, flow, mails, change, plan, versions, letterDone, send, updated, upgraded, sql: (text: string, ...binds: unknown[]) => database.prepare(text).bind(...binds).run() };
}

test("a closer changes their own plan: a new version with its own letter PDF, the old PDF kept, the event logged, email 27 once to each recipient with the PDF", async () => {
  const w = await world("awaiting_payment", { parentEmail: "PAYER@example.test" });
  try {
    const before = (await w.plan())!;
    const saved = await w.change("kaz", { priceRowId: "pr-up-two", paymentOption: "full" });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.version, 2); assert.equal(saved.body.letterStored, true);
    const after = (await w.plan())!;
    assert.equal(after.package, "two_window"); assert.equal(after.windows, "Early 2027 (Jan to Mar) and window 2"); assert.equal(after.payment_option, "full");
    assert.equal(after.split_first_minor, null); assert.equal(after.split_second_minor, null); assert.equal(after.bt_price_minor, 250000); assert.equal(after.price_row_id, "pr-up-two");
    assert.equal(after.offer_expires_on, before.offer_expires_on, "the deadline stays"); assert.equal(after.reference, before.reference, "the reference stays");
    assert.equal(after.offer_deadline_at, before.offer_deadline_at);

    const rows = await w.versions();
    assert.deepEqual(rows.map(row => row.version), [1, 2]);
    assert.equal(rows[0].letter_key, `letters/${w.id}/FXP-FIRST.pdf`, "version 1 keeps the first letter");
    assert.equal(rows[1].letter_key, `letters/${w.id}/${before.reference}-V2.pdf`, "version 2 has its own key"); assert.equal(rows[1].changed_by, "closer-kaz");
    assert.ok(await w.files.get(`letters/${w.id}/FXP-FIRST.pdf`), "the earlier PDF is kept");
    const pdf = await w.files.get(rows[1].letter_key!);
    assert.ok(pdf && new TextDecoder().decode(new Uint8Array(await pdf.arrayBuffer())).includes("Acceptance Letter \\(updated, version 2\\)"), "the new PDF carries the version mark");
    assert.equal((await w.database.prepare("SELECT object_key FROM letter_files WHERE submission_id = ?").bind(w.id).first<{ object_key: string }>())?.object_key, rows[1].letter_key, "the new PDF is the current letter");
    const views = await planVersions(w.database, w.id);
    assert.deepEqual(views.map(view => [view.version, view.current]), [[2, true], [1, false]], "the earlier PDF is no longer shown as current");

    const event = await w.database.prepare("SELECT actor_user_id, detail_json FROM plan_events WHERE submission_id = ? AND kind = 'plan_changed'").bind(w.id).first<{ actor_user_id: string; detail_json: string }>();
    assert.equal(event?.actor_user_id, "closer-kaz");
    const detail = JSON.parse(event!.detail_json) as { version: number; by: string; from: Record<string, string>; to: Record<string, string> };
    assert.equal(detail.version, 2); assert.equal(detail.by, "closer");
    assert.deepEqual([detail.from.program, detail.from.payment, detail.from.investment], ["One Window", "In full", "€1,600.00"]);
    assert.deepEqual([detail.to.program, detail.to.payment, detail.to.investment], ["Two Window", "In full", "€2,500.00"]);

    // Issue #590: One to Two Window before paying sends the player x-package-upgraded with the new letter instead of email 27; the payer (the parent shares the payer's address, any case) keeps 27.
    const updated = w.mails.filter(mail => /updated Acceptance Letter/.test(mail.subject)), upgraded = w.upgraded();
    const playerEmail = seedEmail("awaiting_payment");
    assert.deepEqual(updated.map(mail => mail.to), ["payer@example.test"]);
    assert.deepEqual(upgraded.map(mail => mail.to), [playerEmail]);
    for (const mail of [...updated, ...upgraded]) assert.deepEqual(mail.attachments?.map(file => file.filename), ["FUTXPERFORM-Acceptance-Letter-Pay-awaiting-payment-V2.pdf"]);
    assert.ok(updated[0].text.includes("Place held until: 25/11/2026") && updated[0].text.includes("Investment: €2,500.00"));
    assert.ok(upgraded[0].text.includes("Place held until: 25/11/2026") && upgraded[0].text.includes("Investment: €2,500.00") && upgraded[0].text.includes("Program: Two Window"));
    // Once per version and recipient: a second run claims nothing.
    assert.equal(await quietly(() => updatedLetterMails(w.flow, w.id, 2, { bytes: new Uint8Array([37]), snapshot: { deadlineAt: "2026-11-25T23:59:00.000Z", zone: "UTC", heldUntil: "" } })), 0);
    assert.equal(w.mails.filter(mail => /updated Acceptance Letter/.test(mail.subject)).length + w.upgraded().length, 2);
  } finally { await w.proxy.dispose(); }
});

test("issue #590: a One Window player upgraded before paying gets x-package-upgraded with the regenerated Two Window letter (€2,500.00); the stored letter is the new version; other changes keep email 27", async () => {
  const w = await world();
  try {
    const pdfText = async (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes);
    assert.equal((await w.change("kaz", { priceRowId: "pr-up-two", paymentOption: "full" })).status, 200);
    const [mail] = w.upgraded();
    assert.equal(w.upgraded().length, 1);
    assert.equal(mail.to, seedEmail("awaiting_payment"));
    for (const part of ["you've upgraded to Two Window.", "Your updated Acceptance Letter is attached and replaces the earlier version. Your new price is €2,500.00 in full", "Program: Two Window", "Investment: €2,500.00", "Place held until: 25/11/2026"])
      assert.ok(mail.text.toUpperCase().includes(part.toUpperCase()), part);
    assert.ok(mail.html.includes("Program upgraded")); assert.doesNotMatch(mail.text, /stays as it was/);
    assert.ok(w.updated().every(other => other.to !== mail.to), "the player gets no email 27 for this version");
    // The attached letter is the new version, for Two Window at €2,500.00, and it is the letter on file.
    const attached = mail.attachments?.[0];
    assert.equal(attached?.filename, "FUTXPERFORM-Acceptance-Letter-Pay-awaiting-payment-V2.pdf");
    const attachedText = await pdfText(Uint8Array.from(atob(attached!.content), char => char.charCodeAt(0)));
    assert.ok(attachedText.includes("updated, version 2") && attachedText.includes("Two Window") && attachedText.includes("2,500.00"), "the attached letter shows Two Window and 2,500.00");
    const current = await w.database.prepare("SELECT object_key FROM letter_files WHERE submission_id = ?").bind(w.id).first<{ object_key: string }>();
    assert.equal(current?.object_key, (await w.versions())[1].letter_key, "the stored letter is the new version");
    // A change that keeps the program (here Two Window full to Two Window split, by the funds approver) still sends email 27 to the player.
    assert.equal((await w.change("lore", { priceRowId: "pr-up-two", paymentOption: "split" })).status, 200);
    assert.equal(w.upgraded().length, 1, "no second upgrade email");
    assert.ok(w.updated().some(other => other.to === mail.to), "the player gets email 27 for the split");
  } finally { await w.proxy.dispose(); }
});

test("a version replaced before its send sends nothing; the newest sends once per recipient", async () => {
  const w = await world();
  try {
    // Version 2 is saved while its send cannot claim (the first letter's step is open), then version 3 replaces it.
    await w.letterDone(false);
    assert.equal((await w.change("lore", { priceRowId: "pr-up-two", paymentOption: "full" })).status, 200);
    assert.equal(w.updated().length, 0);
    await w.letterDone(true);
    assert.equal((await w.change("lore", { priceRowId: "pr-up-two", paymentOption: "split" })).status, 200);
    assert.equal(await w.send(2), 0, "the replaced version 2 sends nothing");
    assert.equal(await w.send(3), 0, "version 3 went once already");
    const updated = w.updated();
    assert.equal(updated.length, 2, "player and payer, once");
    assert.ok(updated.every(mail => mail.attachments?.[0]?.filename === "FUTXPERFORM-Acceptance-Letter-Pay-awaiting-payment-V3.pdf"), "only version 3 went");
    const claims = (await w.database.prepare("SELECT key FROM scheduled_sends WHERE key LIKE 'mail:27:%'").all<{ key: string }>()).results.map(row => row.key);
    assert.ok(claims.length === 2 && claims.every(key => key.startsWith(`mail:27:${w.id}:v3:`) && !key.includes("@")), "no claim for version 2, and no address in a key");
    assert.deepEqual((await w.versions()).map(row => [row.version, !!row.letter_key]), [[1, true], [2, true], [3, true]], "every PDF is kept");
  } finally { await w.proxy.dispose(); }
});

test("refused: another closer's plan (403), a custom price without a funds reviewer (403), after a proof or payment and in card statuses (409); no email after a proof", async () => {
  const w = await world();
  try {
    const other = await w.change("other", { priceRowId: "pr-up-two" });
    assert.equal(other.status, 403); assert.equal(other.body.error, PLAN_CHANGE_NOT_OWNER);
    const custom = await w.change("kaz", { priceRowId: "pr-up-one", paymentOption: "full", customAmount: "1500" });
    assert.equal(custom.status, 403); assert.equal(custom.body.error, PLAN_CHANGE_CUSTOM);
    assert.equal((await w.change("ada", { priceRowId: "pr-up-one", paymentOption: "full", customAmount: "1500" })).status, 403, "an admin who is not a funds reviewer");
    assert.equal((await w.change("kaz", { priceRowId: "pr-up-one", paymentOption: "full" })).status, 400, "nothing changed");
    assert.equal((await w.versions()).length, 0, "no version for a refused change");

    // A version saved before its send could claim, then a proof comes in: its email never goes, and no further change is allowed.
    await w.letterDone(false);
    assert.equal((await w.change("lore", { priceRowId: "pr-up-one", paymentOption: "full", customAmount: "1500" })).status, 200, "a funds reviewer may set a custom price");
    await w.letterDone(true);
    await w.sql("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-1', ?, 1, '2026-11-18T01:00:00Z', '2026-11-18T01:00:00Z')", w.id);
    assert.equal(await w.send(2), 0, "no email once a proof exists");
    assert.equal(w.updated().length, 0);
    const closed = await w.change("kaz", { priceRowId: "pr-up-two" });
    assert.equal(closed.status, 409); assert.equal(closed.body.error, PLAN_CHANGE_CLOSED);
    await w.sql("UPDATE plan_payments SET rejected_at = '2026-11-18T01:30:00Z' WHERE id = 'pp-1'");
    await w.sql("INSERT INTO plan_payments(id, submission_id, seq, method, amount_minor, received_on, recorded_at, created_at) VALUES ('pp-2', ?, 1, 'bank_transfer', 50000, '2026-11-18', '2026-11-18T01:40:00Z', '2026-11-18T01:40:00Z')", w.id);
    assert.equal((await w.change("kaz", { priceRowId: "pr-up-two" })).status, 409, "a recorded part payment");
  } finally { await w.proxy.dispose(); }
  for (const state of ["card_requested", "card_link_sent", "proof_uploaded", "funds_received"] as const) {
    const card = await world(state);
    try { assert.equal((await card.change("lore", { priceRowId: "pr-up-two" })).status, 409, state); } finally { await card.proxy.dispose(); }
  }
});

test("before the first letter went, the change saves its version and letter but sends no updated letter", async () => {
  const w = await world("awaiting_payment", { letterSent: false });
  try {
    const saved = await w.change("kaz", { priceRowId: "pr-up-two", paymentOption: "full" });
    assert.equal(saved.status, 200);
    assert.equal(w.mails.length, 0);
  } finally { await w.proxy.dispose(); }
});

test("issue #359: the player cannot change their plan; staff can, and a save closes the player's open plan change request", async () => {
  const w = await world();
  try {
    const player = { id: "seed-pay-awaiting_payment", role: "player", status: "active" };
    const before = (await w.plan())!;
    const post = (path: string, body: Record<string, unknown> = {}) => new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } });
    // Every route that changes the program, the windows, the payment option or the price refuses a player session (403) and writes nothing.
    const answers = [
      await quietly(() => refusePlayerUpgrade(post("/api/player/payment/upgrade"))),
      await quietly(() => changePlan(post(`/api/approvals/${w.id}/plan-change`, { priceRowId: "pr-up-two", paymentOption: "split" }), w.flow, player, w.id)),
      await quietly(() => adjustAmountDue(post(`/api/approvals/${w.id}/adjust-due`, { amount: "1500", reason: "x" }), w.flow, player, w.id)),
      await quietly(() => planAction(post(`/api/approvals/${w.id}/plan`, { action: "approve_split" }), w.flow, player, w.id)),
    ];
    assert.deepEqual(answers.map(response => response.status), [403, 403, 403, 403]);
    assert.equal(((await answers[0].json()) as { error: string }).error, PLAYER_PLAN_CHANGE_REFUSED);
    const unchanged = (await w.plan())!;
    for (const key of ["package", "windows", "payment_option", "bt_price_minor", "standard_price_minor", "split_first_minor", "split_second_minor"] as const) assert.equal(unchanged[key], before[key], key);
    assert.equal((await w.versions()).length, 0);

    // The player's request is a staff task; the closer's save closes it as "plan changed".
    await w.sql("INSERT INTO payment_tasks(id, kind, submission_id, status, request_text, created_at) VALUES ('t-req', 'plan_change_request', ?, 'open', 'I''d like to change my plan: split it', '2026-11-17T00:00:00Z')", w.id);
    const saved = await w.change("kaz", { priceRowId: "pr-up-two", paymentOption: "full" });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const task = await w.database.prepare("SELECT status, outcome, done_by, reason FROM payment_tasks WHERE id = 't-req'").first<{ status: string; outcome: string; done_by: string; reason: string }>();
    assert.deepEqual(task, { status: "done", outcome: "plan_changed", done_by: "closer-kaz", reason: "Plan changed (version 2)." });
  } finally { await w.proxy.dispose(); }
});

/** The letter PDF of the next save fails to store (no bucket: the same path as a welcome-pdf Worker failure in production), then the bucket is back. */
async function withoutBucket<T>(w: Awaited<ReturnType<typeof world>>, work: () => Promise<T>) {
  const files = w.flow.files;
  w.flow.files = undefined;
  try { return await work(); } finally { w.flow.files = files; }
}

test("QA of PR #342: a failed letter PDF, then the same change again, makes that version's letter and sends email 27 once per recipient", async () => {
  const w = await world();
  try {
    const failed = await withoutBucket(w, () => w.change("kaz", { planVersion: 1, priceRowId: "pr-up-two", paymentOption: "full" }));
    assert.equal(failed.status, 200); assert.equal(failed.body.version, 2); assert.equal(failed.body.letterStored, false);
    assert.equal(w.updated().length, 0, "no email 27 without a stored PDF");
    assert.deepEqual((await w.versions()).map(row => [row.version, !!row.letter_key]), [[1, true], [2, false]]);
    assert.equal(await w.send(2), 0, "the guard refuses a version without a stored PDF");

    const other = await w.change("other", { planVersion: 2, priceRowId: "pr-up-two", paymentOption: "full" });
    assert.equal(other.status, 403, "another closer cannot make the letter");
    const retried = await w.change("kaz", { planVersion: 2, priceRowId: "pr-up-two", paymentOption: "full" });
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.equal(retried.body.version, 2); assert.equal(retried.body.retried, true); assert.equal(retried.body.letterStored, true);
    const rows = await w.versions();
    assert.deepEqual(rows.map(row => row.version), [1, 2], "no new version");
    assert.equal(rows[1].letter_key, `letters/${w.id}/${(await w.plan())!.reference}-V2.pdf`);
    assert.equal((await w.database.prepare("SELECT object_key FROM letter_files WHERE submission_id = ?").bind(w.id).first<{ object_key: string }>())?.object_key, rows[1].letter_key, "the version 2 letter is current");
    assert.equal(w.updated().length + w.upgraded().length, 2, "player and payer");
    assert.ok([...w.updated(), ...w.upgraded()].every(mail => mail.attachments?.[0]?.filename === "FUTXPERFORM-Acceptance-Letter-Pay-awaiting-payment-V2.pdf"));

    // Once the letter is stored, the same values are "Nothing changed" again, and no second email goes.
    const again = await w.change("lore", { planVersion: 2, priceRowId: "pr-up-two", paymentOption: "full" });
    assert.equal(again.status, 400); assert.equal(again.body.error, PLAN_CHANGE_SAME);
    assert.equal(await w.send(2), 0);
    assert.equal(w.updated().length + w.upgraded().length, 2, "exactly one email per recipient");
    assert.equal((await w.database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'plan_changed'").bind(w.id).first<{ n: number }>())?.n, 1);
  } finally { await w.proxy.dispose(); }
});

test("QA of PR #342: making the letter again is refused after a proof or a payment, and sends nothing", async () => {
  for (const after of ["proof", "payment"] as const) {
    const w = await world();
    try {
      assert.equal((await withoutBucket(w, () => w.change("lore", { priceRowId: "pr-up-two", paymentOption: "full" }))).body.letterStored, false);
      if (after === "proof") await w.sql("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('pp-1', ?, 1, '2026-11-18T01:00:00Z', '2026-11-18T01:00:00Z')", w.id);
      else await w.sql("UPDATE payment_plans SET funds_received_at = '2026-11-18T01:00:00Z' WHERE submission_id = ?", w.id);
      const retried = await w.change("lore", { priceRowId: "pr-up-two", paymentOption: "full" });
      assert.equal(retried.status, 409, after); assert.equal(retried.body.error, PLAN_CHANGE_CLOSED);
      assert.deepEqual((await w.versions()).map(row => [row.version, !!row.letter_key]), [[1, true], [2, false]], `${after}: no letter drawn`);
      assert.equal(w.updated().length, 0, `${after}: no email 27`);
    } finally { await w.proxy.dispose(); }
  }
});

test("QA of PR #342: a change sent from a page opened before a newer version is refused (409) and changes nothing", async () => {
  const w = await world();
  try {
    assert.equal((await w.change("kaz", { planVersion: 1, priceRowId: "pr-up-two", paymentOption: "full" })).status, 200);
    const stale = await w.change("lore", { planVersion: 1, priceRowId: "pr-up-two", paymentOption: "split" });
    assert.equal(stale.status, 409); assert.equal(stale.body.error, PLAN_CHANGE_STALE);
    assert.equal((await w.plan())?.payment_option, "full", "the newer version stays");
    assert.deepEqual((await w.versions()).map(row => row.version), [1, 2]);
    assert.equal((await w.change("lore", { planVersion: 3, priceRowId: "pr-up-two", paymentOption: "split" })).status, 409, "a version that does not exist yet");
    assert.equal((await w.change("lore", { planVersion: "2", priceRowId: "pr-up-two", paymentOption: "split" })).status, 400, "not a whole number");
    const current = await w.change("lore", { planVersion: 2, priceRowId: "pr-up-two", paymentOption: "split" });
    assert.equal(current.status, 200); assert.equal(current.body.version, 3);
  } finally { await w.proxy.dispose(); }
});

test("issue #506: a funds reviewer who is not the approver changes a Split plan to Custom: nothing is saved as approved, it waits for the funds approver; 5 instalments are refused", async () => {
  const w = await world("awaiting_payment_split");
  try {
    await w.sql("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('rev','Rev Reviewer','rev@example.test','admin','active',1,1)");
    const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } });
    const rev = { id: "rev", role: "admin", status: "active" }, lore = { id: "lore", role: "admin", status: "active" };
    const custom = (count: number) => ({ priceRowId: "pr-up-one", paymentOption: "custom", instalments: JSON.stringify(Array.from({ length: count }, (_, index) => ({ amount: "400", dueOn: `2027-0${index + 1}-10` }))) });
    const before = await w.plan();
    const five = await quietly(() => changePlan(post(`/api/approvals/${w.id}/plan-change`, custom(5)), w.flow, rev, w.id));
    assert.equal(five.status, 400, "the cap applies to a plan change");
    assert.equal(((await five.json()) as { fields: Record<string, string> }).fields.instalments, "Enter 2 to 4 instalments, each with an amount and a due date.");
    const asked = await quietly(() => changePlan(post(`/api/approvals/${w.id}/plan-change`, custom(3)), w.flow, rev, w.id));
    assert.equal(asked.status, 200);
    assert.equal(((await asked.json()) as { pending?: boolean }).pending, true, "sent to the funds approver");
    let row = await w.plan();
    assert.equal(row?.schedule_json, before?.schedule_json, "the plan is unchanged until approved"); assert.equal(row?.split_approved_at, before?.split_approved_at);
    assert.equal((await w.versions()).length, 0, "no new version");
    const approval = await w.database.prepare("SELECT id FROM plan_change_approvals WHERE submission_id = ? AND status = 'open'").bind(w.id).first<{ id: string }>();
    assert.ok(approval);
    assert.equal((await quietly(() => decidePlanChangeApproval(post(`/api/approvals/${w.id}/plan-change/approval`, { approvalId: approval.id, decision: "approve" }), w.flow, rev, w.id))).status, 403, "a reviewer cannot approve it");
    const approved = await quietly(() => decidePlanChangeApproval(post(`/api/approvals/${w.id}/plan-change/approval`, { approvalId: approval.id, decision: "approve" }), w.flow, lore, w.id));
    assert.equal(approved.status, 200);
    row = await w.plan();
    assert.equal(JSON.parse(String(row?.schedule_json)).length, 3); assert.equal(row?.split_approved_by, "lore", "approved by the funds approver");
    assert.equal(row?.split_due_date, "2027-02-10", "issue #908: the second instalment's own date, as at registration");
  } finally { await w.proxy.dispose(); }
});

test("#908: a changed plan takes the 6-week rule with its new letter; a picked date stays, a former Custom plan's date does not; Adjust amount due keeps the letter's rule", async () => {
  const rule = async (w: Awaited<ReturnType<typeof world>>) => {
    const plan = (await loadPlan(w.database, w.id))!, snapshot = await quietly(() => letterSnapshot({ ...w.flow, now: () => NOW }, plan, NOW));
    return [plan.second_due_rule, plan.second_due_pick_required, plan.split_due_date, snapshot.priceLine.replace(/^.*now, /, "")];
  };
  /** A plan with a letter from before the release: `video` (since #758) or an older one whose payer picks the date. */
  const older = (w: Awaited<ReturnType<typeof world>>, video: boolean) => w.sql("UPDATE payment_plan_extras SET second_due_six_weeks = NULL, second_due_after_video = ?, second_due_pick_required = ? WHERE submission_id = ?", video ? 1 : 0, video ? 0 : 1, w.id);
  const split = { priceRowId: "pr-up-two", paymentOption: "split" }, custom = { priceRowId: "pr-up-one", paymentOption: "custom", instalments: JSON.stringify([{ amount: "800", dueOn: "2027-01-10" }, { amount: "800", dueOn: "2027-02-10" }]) };
  for (const video of [true, false]) {
    const w = await world("awaiting_payment_split");
    try {
      await older(w, video);
      const adjusted = await quietly(() => adjustAmountDue(new Request(`${ORIGIN}/api/approvals/${w.id}/adjust-due`, { method: "POST", body: JSON.stringify({ amount: "895.00", reason: "Bank fee" }), headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } }), w.flow, { id: "lore", role: "admin", status: "active" }, w.id));
      assert.equal(adjusted.status, 200);
      assert.equal((await loadPlan(w.database, w.id))!.second_due_rule, video ? "video" : "older", "Adjust amount due keeps the rule");
      assert.equal((await w.change("lore", split)).status, 200);
      assert.deepEqual(await rule(w), ["six_weeks", 0, null, "€1,000.00 due within 6 weeks of your first payment."]);
      assert.equal((await w.change("lore", custom)).status, 200);
      assert.equal((await w.plan())?.split_due_date, "2027-02-10");
      assert.equal((await w.change("lore", split)).status, 200);
      assert.deepEqual(await rule(w), ["six_weeks", 0, null, "€1,000.00 due within 6 weeks of your first payment."]);
      await w.sql("UPDATE payment_plans SET split_due_date = '2026-12-20' WHERE submission_id = ?", w.id);
      assert.equal((await w.change("lore", { ...split, priceRowId: "pr-up-one" })).status, 200);
      assert.equal((await w.plan())?.split_due_date, "2026-12-20", "a date the payer picked");
    } finally { await w.proxy.dispose(); }
  }
});
