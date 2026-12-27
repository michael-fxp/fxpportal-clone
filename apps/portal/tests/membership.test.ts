import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { targetSentence } from "../src/lib/pathway";
import { MEMBERSHIP_COPY, UPGRADE_REQUEST_MESSAGES, investmentState, membershipUpgradePrice, membershipView, programBlock } from "../src/lib/membership";
import type { MembershipFacts } from "../src/lib/membership";
import { breadcrumbsFor } from "../src/lib/nav";
import { MembershipPageView } from "../src/components/membership-page";
import { membershipState, membershipUpgradeRoute, requestMembershipUpgrade } from "../src/server/membership";
import { playerInvoicePdf } from "../src/server/invoices";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issue #233: the paid player's Membership page. The page state (member, unpaid back to Home, being set up), the member card facts (paid in full, split part 1 paid, Two Window
 * without the upgrade card), the player-scoped invoice route (another player's payment id is 404) and the upgrade request (once per plan, no duplicate, One Window only).
 * Local D1 and R2, a fixed clock, no network.
 */
Object.assign(globalThis, { React });
const ORIGIN = "http://localhost:3000", NOW = Date.parse("2026-11-25T10:00:00Z"), AT = new Date(NOW).toISOString();
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const player = (state: SeedState) => ({ id: `seed-pay-${state}`, name: `Pay ${state}`, role: "player", status: "active" });
const pathway = (database: D1Database, state: SeedState, oneMinor: number | null = 160000) => database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level,
  window1_why, window2_months, window2_level, window2_why, letter_version, one_window_minor, two_window_minor, created_at, updated_at)
  VALUES (?, 'undecided', 0, '2027-01', 'Semi Pro', 'mens_minutes', 6, 'Entry Pro', 'half_season', 'full', ?, 250000, ?, ?)`).bind(seedSubmissionId(state), oneMinor, AT, AT).run();

async function seeded(states: SeedState[]) {
  const opened = await openPortalDb(), { database } = opened;
  await database.batch([
    database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('closer-1', 'Kaz Closer', 'kaz@example.test', 1, 'closer', 'active', 0, 0)"),
    database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password, is_funds_reviewer) VALUES ('admin-1', 'Ada Admin', 'ada@example.test', 1, 'admin', 'active', 0, 0, 1)"),
  ]);
  await run(database, seedSettingsSql(AT));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30", closerEmail: "kaz@example.test" }));
  return { ...opened, database, deps: { database, zone: "UTC", now: () => NOW } };
}

const FACTS: MembershipFacts = {
  name: "Pay Funds", reference: "FXP-QAFUND", fundsReceivedAt: "2026-11-22T10:00:00.000Z", zone: "UTC", package: "one_window", window1: "2027-01", window2Level: "Entry Pro", windows: "January 2027",
  oneWindowMinor: 160000, twoWindowMinor: 250000, split: false, parts: 1, paidParts: 1, next: null, invoices: [], upgradeRequestedAt: null,
  // Issue #363: the 3-day offer is open (it opened when the final video was delivered).
  upgradeOfferClosesAt: "2026-11-27T10:00:00.000Z",
};
/** Issue #363: an open upgrade offer on a plan (Two Window minus One Window: €900), closing 2 days after the test clock. */
const openOffer = (database: D1Database, state: SeedState, priceMinor = 90000) => database.prepare("INSERT INTO upgrade_offers(submission_id, video_id, opened_at, closes_at, price_minor, currency) VALUES (?, 'v-1', ?, '2026-11-27T10:00:00.000Z', ?, 'EUR')")
  .bind(seedSubmissionId(state), AT, priceMinor).run();

test("the investment state: paid in full, part 1 of 2 paid with the next amount and date, all parts paid", () => {
  assert.deepEqual(investmentState(FACTS), { label: "Paid in full", next: null });
  assert.deepEqual(investmentState({ split: true, parts: 2, paidParts: 1, next: { amountMinor: 125000, dueOn: "2026-12-20" } }), { label: "Part 1 of 2 paid", next: "Next: €1,250.00 due on 20/12/2026" });
  assert.deepEqual(investmentState({ split: true, parts: 2, paidParts: 1, next: { amountMinor: 125000, dueOn: null } }), { label: "Part 1 of 2 paid", next: "Next: €1,250.00" });
  assert.deepEqual(investmentState({ split: true, parts: 4, paidParts: 2, next: { amountMinor: 50000, dueOn: "2027-01-10" } }).label, "Part 2 of 4 paid", "a Custom schedule");
  assert.deepEqual(investmentState({ split: true, parts: 2, paidParts: 2, next: null }), { label: "All parts paid", next: null });
});

test("the program block: One Window shows window 1; Two Window adds the target of window 2, never a date; a plan before #223 keeps its windows line", () => {
  assert.deepEqual(programBlock(FACTS), { label: "One Window", window1: "Early 2027 (Jan to Mar)", window2: null });
  assert.deepEqual(programBlock({ ...FACTS, package: "two_window" }), { label: "Two Window", window1: "Early 2027 (Jan to Mar)", window2: targetSentence("Entry Pro") });
  assert.deepEqual(programBlock({ ...FACTS, package: "two_window", window2Level: "" }).window2, null, "no ideal level: no window 2 row");
  assert.deepEqual(programBlock({ ...FACTS, window1: null, window2Level: null, windows: "Winter 2027" }), { label: "One Window", window1: "Winter 2027", window2: null });
});

test("the member card view: member number is the payment reference, since the funds date; the upgrade card only for One Window with frozen prices and an open offer", () => {
  const view = membershipView(FACTS);
  assert.deepEqual([view.memberNumber, view.memberSince, view.name], ["FXP-QAFUND", "22/11/2026", "Pay Funds"]);
  assert.deepEqual(view.upgrade, { price: "€900.00", requested: false, requestedOn: null, offerEndsOn: "27/11/2026", closesAt: "2026-11-27T10:00:00.000Z" }, "issue #363: Two Window minus One Window");
  assert.equal(membershipUpgradePrice(160000, 250000), 90000);
  assert.equal(membershipUpgradePrice(null, 250000), null);
  assert.equal(membershipUpgradePrice(160000, null), null);
  assert.equal(membershipUpgradePrice(160000, 160000), null, "Two Window not dearer: no upgrade");
  assert.equal(membershipView({ ...FACTS, upgradeOfferClosesAt: null }).upgrade, null, "issue #363: no open offer (not delivered yet, or day 4): no card");
  assert.equal(membershipView({ ...FACTS, upgradeOfferPriceMinor: 85000 }).upgrade?.price, "€850.00", "the offer's frozen price wins");
  assert.equal(membershipView({ ...FACTS, package: "two_window" }).upgrade, null, "Two Window members get no upgrade card");
  assert.equal(membershipView({ ...FACTS, oneWindowMinor: null }).upgrade, null, "no frozen price, no card");
  assert.deepEqual(membershipView({ ...FACTS, upgradeRequestedAt: "2026-11-24T09:00:00.000Z" }).upgrade, { price: "€900.00", requested: true, requestedOn: "24/11/2026" });
  assert.deepEqual(membershipView({ ...FACTS, upgradeOfferClosesAt: null, upgradeRequestedAt: "2026-11-24T09:00:00.000Z" }).upgrade?.requested, true, "Request sent stays after the offer closed");
  const invoices = membershipView({ ...FACTS, invoices: [{ paymentId: "pp-1", number: "INV-000123", issuedAt: "2026-11-23T08:00:00.000Z", seq: 1 }] }).invoices;
  assert.deepEqual(invoices, [{ paymentId: "pp-1", label: "Invoice INV-000123", date: "23/11/2026", href: "/api/player/invoices/pp-1" }]);
  assert.deepEqual(breadcrumbsFor("/player/membership", "player"), [{ label: "Home", href: "/player/home" }, { label: "My profile", href: "/player/profile" }, { label: "Membership" }]);
});

test("the page markup: documents with the Player Agreement and the empty invoice line; the upgrade card with its price and end, and Request sent once asked", () => {
  const html = renderToStaticMarkup(createElement(MembershipPageView, { view: membershipView(FACTS), invoicing: true }));
  assert.match(html, /<h1 class="ds-member-card__name ds-display">Pay Funds<\/h1>/); // issue #300: the display name on the metal card face
  assert.match(html, /FXP-QAFUND/);
  // Screen 12: the back button to Me and the MEMBERSHIP eyebrow, the Black Card (logo, PATHWAY, "Member" and "Since"), the Documents row of gold links.
  assert.match(html, /<header class="ds-back-header"><a class="ds-back-header__back" href="\/player\/profile" aria-label="Back to Me">[\s\S]*?<\/a><p class="ds-back-header__eyebrow">Membership<\/p><\/header>/);
  assert.match(html, /<div class="ds-member-card__top"><span class="ds-member-card__logo">[\s\S]*?<p class="ds-member-card__eyebrow">Pathway<\/p><\/div>/);
  assert.match(html, /<dt>Member<\/dt><dd class="fxp-figure">FXP-QAFUND<\/dd>/);
  assert.match(html, /Since 22\/11\/2026/);
  assert.match(html, /<dt>Documents<\/dt><dd><span class="ds-member-facts__links"><a href="\/player\/agreement">Agreement<svg/);
  assert.match(html, /<div class="ds-upgrade__progression">/, "the two-window progression box");
  assert.match(html, new RegExp(MEMBERSHIP_COPY.noInvoice));
  // Issue #285: with ZOHO_BOOKS_ENABLED off, the empty line does not promise an issued invoice.
  const off = renderToStaticMarkup(createElement(MembershipPageView, { view: membershipView(FACTS), invoicing: false }));
  assert.match(off, new RegExp(MEMBERSHIP_COPY.noInvoiceOff)); assert.doesNotMatch(off, new RegExp(MEMBERSHIP_COPY.noInvoice));
  assert.match(html, /€900.00/);
  assert.match(html, new RegExp(MEMBERSHIP_COPY.priceNote));
  assert.doesNotMatch(html, /Price to be confirmed/);
  assert.match(html, new RegExp(`>${MEMBERSHIP_COPY.upgradeButton}<`));
  const sent = renderToStaticMarkup(createElement(MembershipPageView, { view: membershipView({ ...FACTS, upgradeRequestedAt: "2026-11-24T09:00:00.000Z" }), invoicing: true }));
  assert.match(sent, new RegExp(`disabled="" type="button">${MEMBERSHIP_COPY.requestSent}<`));
  assert.doesNotMatch(sent, new RegExp(`>${MEMBERSHIP_COPY.upgradeButton}<`));
  const two = renderToStaticMarkup(createElement(MembershipPageView, { view: membershipView({ ...FACTS, package: "two_window" }), invoicing: true }));
  assert.doesNotMatch(two, /ds-upgrade/, "Two Window: no next move card");
  // Screen 12: the upgrade CTA only for an eligible member (One Window with the 3-day offer open): no open offer, no next move card and no upgrade button.
  const closed = renderToStaticMarkup(createElement(MembershipPageView, { view: { ...membershipView(FACTS), upgrade: null }, invoicing: true }));
  assert.doesNotMatch(closed, /ds-upgrade/); assert.doesNotMatch(closed, new RegExp(MEMBERSHIP_COPY.upgradeButton));
  assert.match(two, /Your next target: Entry Pro\./);
});

test("the page state: paid in full, split part 1 paid, Two Window (no card), unpaid back to Home, no plan being set up", async () => {
  const { proxy, database, deps } = await seeded(["funds_received", "funds_received_split", "awaiting_payment"]);
  try {
    await pathway(database, "funds_received");
    const full = await membershipState(deps, player("funds_received"));
    assert.equal(full.kind, "member");
    if (full.kind !== "member") return;
    assert.equal(full.view.memberNumber, "FXP-QAFUND");
    assert.deepEqual(full.view.investment, { label: "Paid in full", next: null });
    assert.deepEqual(full.view.program, { label: "One Window", window1: "Early 2027 (Jan to Mar)", window2: null });
    assert.equal(full.view.upgrade, null, "issue #363: no offer yet (the final video is not delivered): no card");
    assert.deepEqual(full.view.invoices, []);
    await openOffer(database, "funds_received");
    const offered = await membershipState(deps, player("funds_received"));
    assert.deepEqual(offered.kind === "member" && offered.view.upgrade, { price: "€900.00", requested: false, requestedOn: null, offerEndsOn: "27/11/2026", closesAt: "2026-11-27T10:00:00.000Z" });

    const split = await membershipState(deps, player("funds_received_split"));
    assert.equal(split.kind, "member");
    if (split.kind !== "member") return;
    assert.equal(split.view.investment.label, "Part 1 of 2 paid");
    assert.match(split.view.investment.next ?? "", /^Next: €[\d,]+\.\d{2} due on \d{2}\/\d{2}\/\d{4}$/);
    assert.equal(split.view.upgrade, null, "no frozen One Window price on this plan: no card");

    await database.prepare("UPDATE payment_plans SET package = 'two_window' WHERE submission_id = ?").bind(seedSubmissionId("funds_received")).run();
    const two = await membershipState(deps, player("funds_received"));
    assert.equal(two.kind === "member" && two.view.upgrade, null, "Two Window: no upgrade card");
    assert.equal(two.kind === "member" && two.view.program.window2, targetSentence("Entry Pro"));

    assert.deepEqual(await membershipState(deps, player("awaiting_payment")), { kind: "unpaid" });
    assert.deepEqual(await membershipState(deps, { id: "nobody", name: "Old Flow" }), { kind: "setting_up" });
  } finally { await proxy.dispose(); }
});

test("the invoice route serves only the signed-in player's own invoices: another player's payment id, no PDF or a staff user get no file", async () => {
  const { proxy, database, files, deps } = await seeded(["funds_received", "funds_received_split"]);
  try {
    const own = seedSubmissionId("funds_received"), other = seedSubmissionId("funds_received_split");
    const payment = async (submission: string) => (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 1").bind(submission).first<{ id: string }>())!.id;
    const [mine, theirs] = [await payment(own), await payment(other)];
    const invoice = (paymentId: string, submission: string, key: string | null) => database.prepare(`INSERT INTO plan_invoices(payment_id, submission_id, seq, status, currency, amount_minor, invoice_number,
      pdf_key, issued_at, created_at, updated_at) VALUES (?,?,1,?,?,?,?,?,?,?,?)`).bind(paymentId, submission, key ? "issued" : "ready", "EUR", 250000, key ? `INV-${submission.slice(-4)}` : null, key, key ? AT : null, AT, AT).run();
    await invoice(mine, own, "invoices/own.pdf");
    await invoice(theirs, other, "invoices/other.pdf");
    await files.put("invoices/own.pdf", new TextEncoder().encode("%PDF-own"));
    await files.put("invoices/other.pdf", new TextEncoder().encode("%PDF-other"));
    const get = (user: { id: string; role: string; status: string } | null, paymentId: string) => quietly(() => playerInvoicePdf({ database, files }, user, paymentId));

    const ok = await get(player("funds_received"), mine);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("content-type"), "application/pdf");
    assert.equal(ok.headers.get("cache-control"), "private, no-store");
    assert.equal(await ok.text(), "%PDF-own");
    assert.equal((await get(player("funds_received"), theirs)).status, 404, "another player's payment id");
    assert.equal((await get(player("funds_received_split"), mine)).status, 404, "and the other way round");
    assert.equal((await get(player("funds_received"), "../x")).status, 404, "a malformed id");
    assert.equal((await get({ id: "admin-1", role: "admin", status: "active" }, mine)).status, 403, "players only");
    assert.equal((await get(null, mine)).status, 401);

    await database.prepare("UPDATE plan_invoices SET pdf_key = NULL WHERE payment_id = ?").bind(mine).run();
    assert.equal((await get(player("funds_received"), mine)).status, 404, "no PDF yet");

    const state = await membershipState(deps, player("funds_received_split"));
    assert.deepEqual(state.kind === "member" && state.view.invoices.map(row => [row.paymentId, row.href]), [[theirs, `/api/player/invoices/${theirs}`]], "the page lists only the player's own issued invoices");
  } finally { await proxy.dispose(); }
});

test("the upgrade request: once per plan, the closer and the funds reviewers are told once, a second click changes nothing; One Window and funds received only", async () => {
  const { proxy, database, deps } = await seeded(["funds_received", "funds_received_split", "awaiting_payment"]);
  try {
    const submission = seedSubmissionId("funds_received");
    await pathway(database, "funds_received");
    await pathway(database, "awaiting_payment");
    await openOffer(database, "funds_received");
    const before = await database.prepare("SELECT package, payment_option, bt_price_minor, status FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = ?").bind(submission).first();
    const post = (user: { id: string; role: string; status: string } | null, origin = ORIGIN) =>
      quietly(() => membershipUpgradeRoute(new Request(`${ORIGIN}/api/player/membership/upgrade`, { method: "POST", headers: { origin, host: "localhost:3000" } }), deps, user));

    assert.equal((await post(player("funds_received"), "https://evil.test")).status, 403, "same origin only");
    assert.equal((await post(null)).status, 401);
    assert.equal((await post({ id: "admin-1", role: "admin", status: "active" })).status, 403, "players only");

    const first = await post(player("funds_received"));
    assert.equal(first.status, 200);
    const { requestedAt } = await first.json() as { requestedAt: string };
    assert.equal(requestedAt, AT);
    const again = await post(player("funds_received"));
    assert.equal(again.status, 200);
    assert.deepEqual(await again.json(), { ok: true, requestedAt: AT }, "the second click answers the first request");

    const rows = await database.prepare("SELECT submission_id, requested_by, price_minor, currency, handled_at FROM membership_upgrade_requests").all();
    assert.deepEqual(rows.results, [{ submission_id: submission, requested_by: "seed-pay-funds_received", price_minor: 90000, currency: "EUR", handled_at: null }]);
    const notices = await database.prepare("SELECT account_id, title, href FROM notifications WHERE kind = 'membership_upgrade' ORDER BY account_id").all();
    assert.deepEqual(notices.results, [
      { account_id: "admin-1", title: "Pay funds received asked to upgrade to Two Window", href: `/approvals/${submission}` },
      { account_id: "closer-1", title: "Pay funds received asked to upgrade to Two Window", href: `/approvals/${submission}` },
    ]);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ? AND kind = 'membership_upgrade_requested'").bind(submission).first<{ n: number }>())?.n, 1);
    assert.deepEqual(await database.prepare("SELECT package, payment_option, bt_price_minor, status FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE p.submission_id = ?").bind(submission).first(), before, "no payment change");

    const page = await membershipState(deps, player("funds_received"));
    assert.deepEqual(page.kind === "member" && page.view.upgrade, { price: "€900.00", requested: true, requestedOn: "25/11/2026" }, "the page shows Request sent");

    assert.deepEqual(await requestMembershipUpgrade(deps, player("awaiting_payment")), { ok: false, status: 409, error: UPGRADE_REQUEST_MESSAGES.notMember }, "not paid");
    assert.deepEqual(await requestMembershipUpgrade(deps, player("funds_received_split")), { ok: false, status: 409, error: UPGRADE_REQUEST_MESSAGES.closed }, "no offer (no frozen price, or not delivered)");
    await pathway(database, "funds_received_split");
    await database.prepare("UPDATE payment_plans SET package = 'two_window' WHERE submission_id = ?").bind(seedSubmissionId("funds_received_split")).run();
    assert.deepEqual(await requestMembershipUpgrade(deps, player("funds_received_split")), { ok: false, status: 409, error: UPGRADE_REQUEST_MESSAGES.notOneWindow }, "Two Window");
    assert.deepEqual(await requestMembershipUpgrade(deps, { id: "nobody" }), { ok: false, status: 404, error: UPGRADE_REQUEST_MESSAGES.notMember }, "no plan");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM membership_upgrade_requests").first<{ n: number }>())?.n, 1, "refusals save nothing");
  } finally { await proxy.dispose(); }
});
