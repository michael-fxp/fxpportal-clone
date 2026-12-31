import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerContactsCard, PlayerShell } from "@fxp/design-system";
import { submissionReference } from "../src/lib/onboarding";
import { playerContactRows, playerContactsMessage } from "../src/components/player-portal-shell";
import { ownContacts } from "../src/server/own-contacts";
import { addContactNote, getContactLog, recordContactTap } from "../src/server/contact-log";
import type { ContactLogViewer } from "../src/server/contact-log";
import { openPortalDb } from "./portal-db";

// tsx compiles the components with the classic JSX runtime, which looks up a global React (see payment-flow-wording.test.ts).
Object.assign(globalThis, { React });

/* Issue #181: the player's contacts card and the contact log that admins and the closer share. Issue #364: the card by payment state, by email, never WhatsApp. */
const ORIGIN = "https://portal.test", AT = "2026-11-20T09:00:00.000Z";
const PLAYER = { id: "player-1", role: "player", name: "Alex Player", status: "active", mustChangePassword: false };
const ADMIN: ContactLogViewer = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const CLOSER: ContactLogViewer = { id: "closer-1", role: "closer", status: "active", mustChangePassword: false };
const OTHER_CLOSER: ContactLogViewer = { id: "closer-2", role: "closer", status: "active", mustChangePassword: false };
const mailBody = (href: string | null | undefined) => new URLSearchParams(href!.split("?")[1]).get("body") ?? "";
const AFTER_FUNDS = "Questions or problems with the portal? Email onboarding@futxperform.com.";
const card = (contacts: Awaited<ReturnType<typeof ownContacts>>) => renderToStaticMarkup(h(PlayerContactsCard, { contacts: playerContactRows(contacts), message: playerContactsMessage(contacts), defaultOpen: true }));
async function addPlan(database: D1Database, fundsReceivedAt: string | null) {
  await database.prepare(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country,
    settlement_currency, payer_name, payer_email, payer_whatsapp, created_at, updated_at, funds_received_at) VALUES ('sub-1', 'CODE01', 'FXP-7K2Q9M', 'one_window', '[]', 'full', 1, 1, 0, '2026-12-31', 'PH', 'EUR', 'Payer', 'p@example.test', '+63900', ?, ?, ?)`)
    .bind(AT, AT, fundsReceivedAt).run();
  await database.prepare("UPDATE onboarding_submissions SET flow_version = 2 WHERE id = 'sub-1'").run();
}

async function seed(database: D1Database, closerWhatsapp: string | null) {
  for (const [id, name, role, whatsapp] of [["player-1", "Alex Player", "player", null], ["closer-1", "Cara Closer", "closer", closerWhatsapp], ["closer-2", "Other Closer", "closer", null], ["admin-1", "Ada Admin", "admin", null]] as const)
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,whatsapp) VALUES (?,?,?,?,'active',1,0,?)").bind(id, name, `${id}@example.test`, role, whatsapp).run();
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,player_account_id) VALUES (?,?,?,?,?,'{}','[]','awaiting_payment',1,?,?,?)")
    .bind("sub-1", AT, AT, AT, "player-1@example.test", "closer-1", "closer-1@example.test", "player-1").run();
}

test("issue #364: before funds are confirmed, with a closer: the closer only (photo, name, an email link with the reference); no FXP Support row, no WhatsApp", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database, "+1 202 555 0148");
    await addPlan(database, null);
    const own = await ownContacts(database, PLAYER);
    assert.equal(own?.fundsConfirmed, false); assert.equal(own?.reference, "FXP-7K2Q9M"); assert.equal(own?.support, null, "no FXP Support row");
    assert.match(own!.closer!.href!, /^mailto:closer-1@example\.test\?subject=FXP%20reference%20FXP-7K2Q9M&body=/, "the closer's account email");
    assert.equal(mailBody(own!.closer!.href), "Hi Cara, this is Alex Player. My FXP reference is FXP-7K2Q9M.");
    const html = card(own);
    assert.deepEqual(playerContactRows(own).map(row => row.key), ["closer"]);
    assert.match(html, /Your closer.*Cara Closer/); assert.match(html, /<a class="ds-contacts-card__action" href="mailto:closer-1@example\.test\?[^"]*" aria-label="Email: Cara Closer">/, "opens in place, not a new tab");
    assert.doesNotMatch(html, /FXP Support|whatsapp|wa\.me/i);
    // Issue #906: the closer's initials without a photo, else the photo; never a drawn face.
    assert.match(html, /<span class="ds-avatar[^"]*"[^>]*aria-hidden="true">CC<\/span>/); assert.doesNotMatch(html, /data:image/);
    await database.prepare("UPDATE account SET image = '/closer.jpg' WHERE id = 'closer-1'").run();
    const pictured = (await ownContacts(database, PLAYER))!;
    assert.equal(pictured.closer?.image, "/closer.jpg"); assert.equal((playerContactRows(pictured)[0].avatar as ReactElement<{ src?: string }>).props.src, "/closer.jpg");
    // A registration without a payment plan, not approved: still before funds; its submission reference.
    await database.prepare("DELETE FROM payment_plans").run();
    await database.prepare("UPDATE onboarding_submissions SET flow_version = 1 WHERE id = 'sub-1'").run();
    const unplanned = await ownContacts(database, PLAYER);
    assert.equal(unplanned?.fundsConfirmed, false); assert.equal(unplanned?.reference, submissionReference("sub-1"));
    assert.equal(await ownContacts(database, { ...PLAYER, role: "parent" }), null, "parents get none");
  } finally { await proxy.dispose(); }
});

test("issue #364: before funds are confirmed, without a closer: the onboarding email as a mailto link", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database, null);
    await addPlan(database, null);
    await database.prepare("UPDATE onboarding_submissions SET submitted_by_user_id = NULL WHERE id = 'sub-1'").run();
    const own = await ownContacts(database, PLAYER);
    assert.equal(own?.closer, null);
    assert.equal(own?.support?.email, "onboarding@futxperform.com");
    assert.match(own!.support!.href, /^mailto:onboarding@futxperform\.com\?subject=FXP%20reference%20FXP-7K2Q9M&body=/);
    const html = card(own);
    assert.match(html, /onboarding@futxperform\.com/); assert.match(html, /href="mailto:onboarding@futxperform\.com\?/);
    assert.doesNotMatch(html, /whatsapp|wa\.me|target="_blank"/i);
    // A closer with no usable email: the closer shows with no button, and the onboarding email row gives the player a way to write.
    await database.prepare("UPDATE onboarding_submissions SET submitted_by_user_id = 'closer-1' WHERE id = 'sub-1'").run();
    await database.prepare("UPDATE account SET email = 'not an email' WHERE id = 'closer-1'").run();
    const noEmail = await ownContacts(database, PLAYER);
    assert.equal(noEmail?.closer?.href, null); assert.equal(noEmail?.support?.email, "onboarding@futxperform.com");
    assert.deepEqual(playerContactRows(noEmail).map(row => [row.key, row.href ? "button" : "none"]), [["closer", "none"], ["support", "button"]]);
  } finally { await proxy.dispose(); }
});

test("issue #364: after funds are confirmed, the card has only the onboarding line, the address as a mailto link; the frame carries it on every player page", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database, "+12025550148");
    await addPlan(database, AT);
    const after = await ownContacts(database, PLAYER);
    assert.deepEqual(after, { reference: "FXP-7K2Q9M", fundsConfirmed: true, closer: null, support: null, messaging: false });
    assert.deepEqual(playerContactRows(after), [], "no rows: no closer, no FXP Support");
    const html = card(after);
    assert.match(html, /<p class="ds-contacts-card__message">Questions or problems with the portal\? Email <a href="mailto:onboarding@futxperform\.com">onboarding@futxperform\.com<\/a>\.<\/p>/);
    const panel = /<div id="[^"]+" class="ds-progress-disclosure__panel">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "";
    assert.equal(panel.replace(/<[^>]+>/g, ""), AFTER_FUNDS, "the panel's only text is the line, word for word");
    assert.doesNotMatch(html, /Cara Closer|FXP Support|ds-contacts-card__row|whatsapp|wa\.me/i);
    // An old-flow registration (no payment plan) that is approved counts as paid.
    await database.prepare("DELETE FROM payment_plans").run();
    await database.prepare("UPDATE onboarding_submissions SET flow_version = 1, status = 'approved', ghl_contact_id = 'contact-1' WHERE id = 'sub-1'").run();
    assert.equal((await ownContacts(database, PLAYER))?.fundsConfirmed, true);
    for (const hero of [false, true]) {
      // hero=false: the payment step (the gate, no hero); hero=true: Home after payment.
      const shell = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", card: hero, contacts: h(PlayerContactsCard, { contacts: playerContactRows(after), message: playerContactsMessage(after) }), tabs: h("nav", { className: "tabs-here" }) }, h("p", null, "Page")));
      // Issue #220: above the page in its flow (not sticky), folded like the stepper: a header row, closed by default, the line in its panel.
      assert.match(shell, /<div class="ds-player-shell__contacts"><section class="ds-progress-disclosure ds-contacts-card" data-state="closed" aria-label="Your contacts"><button type="button" class="ds-progress-disclosure__toggle" aria-expanded="false" aria-controls="([^"]+)">.*Your contacts.*<div id="\1" class="ds-progress-disclosure__panel" hidden="">.*Questions or problems with the portal\?.*<\/section><\/div><main id="main"[^>]*><p>Page<\/p><\/main><nav class="tabs-here">/);
    }
  } finally { await proxy.dispose(); }
  const layout = readFileSync(new URL("../src/app/(app)/layout.tsx", import.meta.url), "utf8");
  // One player frame for all: `body` is the unpaid Home or the payment gate (before payment), the invoice details gate (#176) or the page (after); the contacts do not depend on the gate
  // and are not one of the unpaid Home's blocks.
  assert.match(layout, /const held = payment \? home \? <UnpaidGate [^\n]*\n\s*: invoice \? <PlayerPaymentStep>.*: children;/);
  // Issue #438: with `support_messaging` on, the team thread shows through the gate; the page is `held` otherwise.
  assert.match(layout, /const body = messaging \? <SupportThreadGate gate=\{held\}>\{children\}<\/SupportThreadGate> : held;/);
  // Issue #537: the contacts stream (contactsSection, with the guard but not the gate's lock).
  assert.match(readFileSync(new URL("../src/server/shell-sections.ts", import.meta.url), "utf8"), /export async function contactsSection\(guard: SectionGuard = sectionUser\)[\s\S]*?const user = await guard\(\);[\s\S]*?ownContacts\(await db\(\), user\)/);
  // Issue #363: `page` is `body` with the streamed upgrade banner above it (none while a gate holds the pages).
  assert.match(layout, /const page = !locked && player \? <><Suspense fallback=\{null\}><UpgradeSection \/><\/Suspense>\{body\}<\/> : body;/);
  assert.match(layout, /<PlayerPortalShell [^>]*contacts=\{contactsSection\(\)\}[^>]*>\{page\}<\/PlayerPortalShell>/);
});

test("issue #438: with support_messaging on, the card's support entry is Message the team, a link to the player's thread, before and after funds; no onboarding mailto is left", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database, null);
    await addPlan(database, null);
    await database.prepare("INSERT INTO portal_settings(key,value,updated_at,updated_by) VALUES ('support_messaging','on','2026-12-16T00:00:00Z','test')").run();
    // Before funds: the closer's own email stays (a person); the team row opens the thread, with the screen it came from.
    const before = await ownContacts(database, PLAYER);
    assert.equal(before?.messaging, true);
    assert.deepEqual(playerContactRows(before).map(row => row.key), ["closer", "support"]);
    const html = card(before);
    assert.match(html, /href="mailto:closer-1@example\.test\?[^"]*"/, "the closer's email");
    assert.match(html, /<a class="ds-contacts-card__action" href="\/player\/messages\/team\?from=contacts-card" aria-label="Message: FUTXPERFORM Team">.*<span>Message<\/span><\/a>/);
    assert.doesNotMatch(html, /onboarding@futxperform\.com/);
    // After funds: the line with a link on "Message the team".
    await database.prepare("UPDATE payment_plans SET funds_received_at = ?").bind(AT).run();
    const after = await ownContacts(database, PLAYER);
    const message = card(after);
    assert.match(message, /<p class="ds-contacts-card__message">Questions or problems with the portal\? <a href="\/player\/messages\/team\?from=contacts-card">Message the team<\/a>\.<\/p>/);
    assert.doesNotMatch(message, /mailto:|onboarding@futxperform\.com/);
    assert.deepEqual(playerContactRows(after), []);
    // Off again: today's card.
    await database.prepare("UPDATE portal_settings SET value = 'off' WHERE key = 'support_messaging'").run();
    assert.match(card(await ownContacts(database, PLAYER)), /Email <a href="mailto:onboarding@futxperform\.com">/);
  } finally { await proxy.dispose(); }
});

test("the closer and an admin see the same contact log entries; another closer and the player cannot read it", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database, "+12025550148");
    let now = Date.parse(AT);
    const deps = (viewer: ContactLogViewer | null) => ({ database, session: async () => viewer, now: () => now });
    const post = (path: string, body: unknown, raw = false) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", ...(raw ? { "content-type": "text/plain;charset=UTF-8" } : { "content-type": "application/json" }) }, body: JSON.stringify(body) });
    const get = () => new Request(`${ORIGIN}/api/approvals/sub-1/contact-log`, { headers: { host: "portal.test" } });
    assert.equal((await (await recordContactTap(post("/api/player/contacts/tap", { target: "closer" }, true), deps(PLAYER))).json() as { logged: boolean }).logged, true);
    now += 3_000;
    assert.equal((await (await recordContactTap(post("/api/player/contacts/tap", { target: "closer" }, true), deps(PLAYER))).json() as { logged: boolean }).logged, false, "the same button within 10 s is logged once");
    assert.equal((await recordContactTap(post("/api/player/contacts/tap", { target: "support" }, true), deps(PLAYER))).status, 200);
    now += 60_000;
    assert.equal((await addContactNote(post("/api/approvals/sub-1/contact-log", { note: "Called the player back." }), deps(CLOSER), "sub-1")).status, 201);
    assert.equal((await addContactNote(post("/api/approvals/sub-1/contact-log", { note: "Sent the welcome pack again." }), deps(ADMIN), "sub-1")).status, 201);
    const asAdmin = await (await getContactLog(get(), deps(ADMIN), "sub-1")).json() as { entries: { kind: string; target: string | null; body: string | null; actorName: string | null }[] };
    const asCloser = await (await getContactLog(get(), deps(CLOSER), "sub-1")).json() as typeof asAdmin;
    assert.deepEqual(asCloser, asAdmin);
    assert.deepEqual(asAdmin.entries.map(entry => [entry.kind, entry.target, entry.body, entry.actorName]), [
      ["staff_note", null, "Sent the welcome pack again.", "Ada Admin"], ["staff_note", null, "Called the player back.", "Cara Closer"],
      ["whatsapp_tap", "support", null, "Alex Player"], ["whatsapp_tap", "closer", null, "Alex Player"],
    ]);
    assert.equal((await getContactLog(get(), deps(OTHER_CLOSER), "sub-1")).status, 404, "another closer's player");
    assert.equal((await getContactLog(get(), deps(PLAYER), "sub-1")).status, 403, "players cannot read the log");
  } finally { await proxy.dispose(); }
});
