import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PARENT_COPY, parentDocuments, parentInvoiceHref, parentLetterHref, parentPayment, parentReadiness } from "../src/lib/parent-view";
import { ParentPage } from "../src/components/parent-page";
import { isLinkedChild, parentInvoicePdf, parentLetterFile, parentView } from "../src/server/parent-view";
import { loginAction } from "../src/server/login-link-route";
import { planReview } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issue #270: a parent or guardian sees their linked child's payments (with the overdue state of #264), the Window ready score (#227) or the status stage (#229), and opens the
 * Acceptance Letter and the child's invoices. Read only, and never another child: an unlinked child answers 404 on every parent route. Staff invite a parent for any registration
 * with the email they enter, and remove the link; both are logged with the staff member. Local D1 and R2, a fixed clock, no network.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-25T10:00:00Z"), AT = new Date(NOW).toISOString();
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };
const child = (state: SeedState) => `seed-pay-${state}`;
const PARENT = { id: "parent-1", role: "parent", status: "active" };

async function seeded(states: SeedState[]) {
  const opened = await openPortalDb(), { database, files } = opened, sent: unknown[] = [];
  await run(database, seedSettingsSql(AT));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-30" }));
  await database.batch([
    database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('parent-1', 'Gina Guardian', 'gina@example.test', 1, 'parent', 'active', 0, 0)"),
    database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('admin-1', 'Ada Admin', 'ada@example.test', 1, 'admin', 'active', 0, 0)"),
  ]);
  const link = (state: SeedState) => database.batch([
    database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('parent-1', ?)").bind(child(state)),
    database.prepare("UPDATE payment_plans SET parent_account_id = 'parent-1' WHERE submission_id = ?").bind(seedSubmissionId(state)),
  ]);
  const invoice = async (state: SeedState, key: string) => {
    const submission = seedSubmissionId(state);
    const paymentId = (await database.prepare("SELECT id FROM plan_payments WHERE submission_id = ? AND seq = 1").bind(submission).first<{ id: string }>())!.id;
    await database.prepare(`INSERT INTO plan_invoices(payment_id, submission_id, seq, status, currency, amount_minor, invoice_number, pdf_key, issued_at, created_at, updated_at)
      VALUES (?,?,1,'issued','EUR',250000,?,?,?,?,?)`).bind(paymentId, submission, `INV-${state.slice(0, 4).toUpperCase()}`, key, AT, AT, AT).run();
    await files.put(key, new TextEncoder().encode(`%PDF-${state}`));
    return paymentId;
  };
  const letter = async (state: SeedState) => {
    const key = `letters/${state}.pdf`;
    await database.prepare("INSERT INTO letter_files(submission_id, object_key, values_hash, stored_at) VALUES (?,?,?,?)").bind(seedSubmissionId(state), key, "hash", AT).run();
    await files.put(key, new TextEncoder().encode(`%PDF-letter-${state}`));
  };
  const flow: FlowDeps = { database, files, mailer: async mail => { sent.push(mail); }, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, flowEnabled: async () => true };
  const get = (path: string, headers: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { headers });
  return { ...opened, database, files, flow, sent, link, invoice, letter, get, deps: { database, zone: "UTC", now: () => NOW } };
}

test("the parent's payment line: waiting, being checked, paid in full, part 1 of 2 with the next amount, overdue, on hold", () => {
  assert.equal(parentPayment({ kind: "none" }), null);
  assert.equal(parentPayment({ kind: "pending", status: "awaiting_payment" })?.label, "Waiting for the first payment");
  assert.equal(parentPayment({ kind: "pending", status: "proof_uploaded" })?.label, "Payment sent, the team is checking it");
  assert.equal(parentPayment({ kind: "on_hold" })?.label, "On hold");
  assert.deepEqual(parentPayment({ kind: "paid", split: false, parts: 1, paidParts: 1, next: null, overdue: null }), { label: "Paid in full", detail: null, overdue: null, tone: "success" });
  assert.deepEqual(parentPayment({ kind: "paid", split: true, parts: 2, paidParts: 1, next: { amountMinor: 125000, dueOn: "2026-12-20" }, overdue: null }),
    { label: "Part 1 of 2 paid", detail: "Next: €1,250.00 due on 20/12/2026", overdue: null, tone: "neutral" });
  const late = parentPayment({ kind: "paid", split: true, parts: 2, paidParts: 1, next: { amountMinor: 125000, dueOn: "2026-11-20" }, overdue: { title: "Second payment", amountMinor: 125000, dueOn: "2026-11-20" } });
  assert.deepEqual(late, { label: "Part 1 of 2 paid", detail: null, overdue: "Second payment of €1,250.00 was due on 20/11/2026. It is overdue.", tone: "danger" });
});

test("the parent's readiness rows and documents: the parent's words, and links that name the child (the server checks the link)", () => {
  const view = parentReadiness({ score: 60, rows: [
    { id: "payment", title: "Agreement and payment", points: 40, state: "done", step: "onboarding" },
    { id: "details", title: "Player details", points: 20, state: "done", step: "details" },
    { id: "cv", title: "Your CV", points: 20, state: "team", step: "cv" },
    { id: "video", title: "Highlights video", points: 20, state: "todo", step: "video" },
  ] });
  assert.equal(view?.score, 60);
  assert.deepEqual(view?.rows.map(row => [row.label, row.note ?? ""]), [["Agreement and payment", ""], ["Player details", ""], ["CV", "With the team"], ["Highlights video", "Your child's turn"]]);
  assert.equal(parentReadiness(null), null);
  assert.equal(parentLetterHref("seed-pay-overdue"), "/api/parent/children/seed-pay-overdue/letter");
  assert.equal(parentInvoiceHref("c 1", "p/1"), "/api/parent/children/c%201/invoices/p%2F1");
  assert.deepEqual(parentDocuments("kid", { letterStored: true, parts: 2, invoices: [{ paymentId: "pp-1", number: null, issuedAt: "2026-11-23T08:00:00.000Z", seq: 2 }] }, "UTC"),
    { letter: "/api/parent/children/kid/letter", invoices: [{ paymentId: "pp-1", label: "Invoice, part 2", date: "23/11/2026", href: "/api/parent/children/kid/invoices/pp-1" }] });
});

test("/parent reads only linked children: payments with the overdue state, the readiness score, documents; another child's data never appears", async () => {
  const s = await seeded(["overdue", "funds_received", "awaiting_payment"]);
  try {
    await s.link("overdue");
    await s.link("awaiting_payment");
    const paymentId = await s.invoice("overdue", "invoices/overdue.pdf");
    await s.invoice("funds_received", "invoices/other.pdf");
    await s.letter("overdue");
    const view = await quietly(() => parentView(s.deps, "parent-1"));
    assert.deepEqual(view.map(row => row.id).sort(), [child("awaiting_payment"), child("overdue")], "the unlinked funds_received child is not read");
    const late = view.find(row => row.id === child("overdue"))!;
    assert.equal(late.payment?.label, "Part 1 of 2 paid");
    assert.match(late.payment?.overdue ?? "", /^Second payment of €[\d,]+\.\d{2} was due on \d{2}\/\d{2}\/\d{4}\. It is overdue\.$/);
    assert.equal(late.payment?.tone, "danger");
    assert.equal(late.stage, null, "not live yet: no stage");
    assert.equal(late.readiness?.rows.find(row => row.key === "payment")?.state, "done", "funds received with invoice details: the 40 is earned");
    assert.ok((late.readiness?.score ?? 0) >= 40);
    assert.equal(late.documents.letter, parentLetterHref(child("overdue")));
    assert.deepEqual(late.documents.invoices.map(row => [row.paymentId, row.label, row.href]), [[paymentId, "Invoice INV-OVER", parentInvoiceHref(child("overdue"), paymentId)]]);
    const waiting = view.find(row => row.id === child("awaiting_payment"))!;
    assert.equal(waiting.payment?.label, "Waiting for the first payment");
    assert.equal(waiting.readiness, null, "no score before the first payment is confirmed");
    assert.deepEqual(waiting.documents, { letter: null, invoices: [] });
    // Nothing the parent must not see: no feedback, requests, CV answers or contact details in the data.
    const text = JSON.stringify(view);
    for (const word of ["feedback", "request", "whatsapp", "@example.test", "INV-FUND"]) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), word);
    // Once live: the status stage in place of the score.
    await s.database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(seedSubmissionId("overdue"), AT).run();
    await s.database.prepare("INSERT INTO player_stages(account_id, stage, set_at, set_by) VALUES (?, 3, ?, 'admin-1')").bind(child("overdue"), AT).run();
    const live = (await quietly(() => parentView(s.deps, "parent-1"))).find(row => row.id === child("overdue"))!;
    assert.deepEqual([live.stage?.stage, live.stage?.title, live.readiness], [3, "In discussions", null]);
    assert.deepEqual(await parentView(s.deps, "nobody"), []);
  } finally { await s.proxy.dispose(); }
});

test("parent file routes: a linked child's letter and invoice open; an unlinked child, another plan's invoice, a player, staff, no session and cross-site are refused", async () => {
  const s = await seeded(["overdue", "funds_received"]);
  try {
    await s.link("overdue");
    const own = await s.invoice("overdue", "invoices/overdue.pdf"), other = await s.invoice("funds_received", "invoices/other.pdf");
    await s.letter("overdue");
    await s.letter("funds_received");
    const letter = (user: Parameters<typeof parentLetterFile>[2], childId: string, headers: Record<string, string> = {}) => quietly(() => parentLetterFile(s.get(`/api/parent/children/${childId}/letter`, headers), s.flow, user, childId));
    const invoice = (user: Parameters<typeof parentInvoicePdf>[2], childId: string, paymentId: string) => quietly(() => parentInvoicePdf(s.get(`/api/parent/children/${childId}/invoices/${paymentId}`), s.flow, user, childId, paymentId));

    const ok = await letter(PARENT, child("overdue"));
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("content-type"), "application/pdf");
    assert.equal(ok.headers.get("cache-control"), "private, no-store");
    assert.equal(await ok.text(), "%PDF-letter-overdue");
    const bill = await invoice(PARENT, child("overdue"), own);
    assert.equal(bill.status, 200);
    assert.equal(await bill.text(), "%PDF-overdue");

    // Cross-child access: 404, the same as an unknown id, so the route never tells one from another.
    assert.equal((await letter(PARENT, child("funds_received"))).status, 404, "an unlinked child's letter");
    assert.equal((await invoice(PARENT, child("funds_received"), other)).status, 404, "an unlinked child's invoice");
    assert.equal((await invoice(PARENT, child("overdue"), other)).status, 404, "another plan's invoice through a linked child");
    assert.equal((await letter(PARENT, "no-such-child")).status, 404);
    assert.equal((await letter(PARENT, "../../etc")).status, 404);
    assert.equal(await isLinkedChild(s.database, "parent-1", child("funds_received")), false);

    // Only a parent session.
    assert.equal((await letter({ id: child("overdue"), role: "player", status: "active" }, child("overdue"))).status, 403, "the player uses their own route");
    assert.equal((await letter({ id: "admin-1", role: "admin", status: "active" }, child("overdue"))).status, 403);
    assert.equal((await letter(null, child("overdue"))).status, 401);
    assert.equal((await letter({ ...PARENT, status: "disabled" }, child("overdue"))).status, 401);
    assert.equal((await letter({ ...PARENT, mustChangePassword: true }, child("overdue"))).status, 401);
    assert.equal((await letter(PARENT, child("overdue"), { "sec-fetch-site": "cross-site" })).status, 403);

    // Removing the link removes access at the next request.
    await s.database.prepare("DELETE FROM parent_links WHERE parent_account_id = 'parent-1'").run();
    assert.equal((await letter(PARENT, child("overdue"))).status, 404);
    assert.equal((await invoice(PARENT, child("overdue"), own)).status, 404);
  } finally { await s.proxy.dispose(); }
});

test("staff invite a parent by email for a registration with no guardian answer, then remove the link; both logged with the admin, never the address", async () => {
  const s = await seeded(["funds_received"]);
  try {
    const id = seedSubmissionId("funds_received"), admin = { id: "admin-1", role: "admin", status: "active" };
    const post = (body: Record<string, unknown>, user: Parameters<typeof loginAction>[2] = admin) => quietly(() => loginAction(new Request(`${ORIGIN}/api/approvals/${id}/login`, {
      method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) }), s.flow, user, id));
    const events = async (kind: string) => (await s.database.prepare("SELECT detail_json, actor_user_id FROM plan_events WHERE submission_id = ? AND kind = ? ORDER BY at, rowid").bind(id, kind).all<{ detail_json: string; actor_user_id: string | null }>()).results;
    const before = await planReview(s.database, id, { id: "admin-1", reviewer: false, admin: true });
    assert.deepEqual([before?.login.parent?.email, before?.login.parent?.canInvite, before?.login.parent?.canRemove], [null, true, false], "no guardian answer: staff can still invite");

    assert.equal((await post({ action: "invite_parent" })).status, 400, "an email is needed without a guardian answer");
    assert.equal((await post({ action: "invite_parent", email: "not-an-email" })).status, 400);
    assert.equal((await post({ action: "invite_parent", email: "new.parent@example.test" }, { id: child("funds_received"), role: "player", status: "active" })).status, 403);

    const invited = await post({ action: "invite_parent", email: " New.Parent@example.test ", name: "Nia Parent" });
    assert.equal(invited.status, 200);
    const parent = await s.database.prepare("SELECT id, role, status, name FROM account WHERE email = 'new.parent@example.test'").first<{ id: string; role: string; status: string; name: string }>();
    assert.deepEqual([parent?.role, parent?.status, parent?.name], ["parent", "invited", "Nia Parent"]);
    assert.ok(await isLinkedChild(s.database, parent!.id, child("funds_received")));
    const linked = await events("parent_linked");
    assert.equal(linked.length, 1);
    assert.equal(linked[0].actor_user_id, "admin-1");
    assert.deepEqual(JSON.parse(linked[0].detail_json), { status: "created", entered: true });
    assert.ok(!linked[0].detail_json.includes("@"), "no address in the evidence");
    const after = await planReview(s.database, id, { id: "admin-1", reviewer: false, admin: true });
    assert.deepEqual([after?.login.parent?.email, after?.login.parent?.linked, after?.login.parent?.canInvite, after?.login.parent?.canRemove], ["new.parent@example.test", true, false, true]);

    assert.equal((await post({ action: "remove_parent" }, { id: "closer-x", role: "closer", status: "active" })).status, 403, "admins only");
    const removed = await post({ action: "remove_parent" });
    assert.equal(removed.status, 200);
    assert.equal(await isLinkedChild(s.database, parent!.id, child("funds_received")), false);
    assert.equal((await s.database.prepare("SELECT parent_account_id, parent_invite_link FROM payment_plans WHERE submission_id = ?").bind(id).first<{ parent_account_id: string | null; parent_invite_link: string | null }>())?.parent_account_id, null);
    const unlinked = await events("parent_unlinked");
    assert.equal(unlinked.length, 1);
    assert.equal(unlinked[0].actor_user_id, "admin-1");
    assert.ok(!unlinked[0].detail_json.includes("@"));
    assert.ok(await s.database.prepare("SELECT 1 FROM account WHERE id = ?").bind(parent!.id).first(), "the parent account stays");
    assert.deepEqual(await parentView(s.deps, parent!.id), [], "the parent sees nothing at the next request");
    assert.equal((await post({ action: "remove_parent" })).status, 409, "nothing left to remove");
    const reset = await planReview(s.database, id, { id: "admin-1", reviewer: false, admin: true });
    assert.deepEqual([reset?.login.parent?.canInvite, reset?.login.parent?.flag], [true, null]);
  } finally { await s.proxy.dispose(); }
});

test("the page markup: the player look (no admin shell), the sections, documents to open, the empty state and nothing staff-only", () => {
  const html = renderToStaticMarkup(createElement(ParentPage, { parentName: "Gina Guardian", invoicing: true, items: [{
    id: "kid", name: "Pay Overdue",
    payment: { label: "Part 1 of 2 paid", detail: null, overdue: "Second payment of €1,250.00 was due on 20/11/2026. It is overdue.", tone: "danger" },
    readiness: { score: 60, rows: [{ key: "cv", label: "CV", points: 20, state: "team", note: "With the team" }] }, stage: null,
    documents: { letter: "/api/parent/children/kid/letter", invoices: [{ paymentId: "pp-1", label: "Invoice INV-1", date: "23/11/2026", href: "/api/parent/children/kid/invoices/pp-1" }] },
  }] }));
  assert.match(html, /ds-player-shell/);
  assert.doesNotMatch(html, /fxp-sidebar|app-shell/);
  assert.match(html, />Pay Overdue</);
  assert.match(html, new RegExp(`>${PARENT_COPY.payments}<`));
  assert.match(html, /It is overdue\./);
  assert.match(html, /Window ready, 60 of 100/);
  assert.match(html, /href="\/api\/parent\/children\/kid\/letter"/);
  assert.match(html, /href="\/api\/parent\/children\/kid\/invoices\/pp-1"/);
  assert.match(html, new RegExp(`>${PARENT_COPY.signOut}<`));
  const empty = renderToStaticMarkup(createElement(ParentPage, { parentName: "Gina Guardian", invoicing: true, items: [] }));
  assert.match(empty, new RegExp(PARENT_COPY.noChild));
});
