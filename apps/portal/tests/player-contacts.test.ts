import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PlayerContactsCard, PlayerShell } from "@fxp/design-system";
import { submissionReference } from "../src/lib/onboarding";
import { contactMessage, whatsappLink } from "../src/lib/whatsapp";
import { playerContactRows } from "../src/components/player-portal-shell";
import { ownContacts } from "../src/server/own-contacts";
import { addContactNote, getContactLog, recordContactTap } from "../src/server/contact-log";
import type { ContactLogViewer } from "../src/server/contact-log";
import { openPortalDb } from "./portal-db";

// tsx compiles the components with the classic JSX runtime, which looks up a global React (see payment-flow-wording.test.ts).
Object.assign(globalThis, { React });

/* Issue #181: the player's contacts card (closer and FXP Support on WhatsApp, with the reference prefilled) and the contact log that admins and the closer share. */
const ORIGIN = "https://portal.test", AT = "2026-11-20T09:00:00.000Z", SUPPORT = "+44 7700 900123";
const PLAYER = { id: "player-1", role: "player", name: "Alex Player", status: "active", mustChangePassword: false };
const ADMIN: ContactLogViewer = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const CLOSER: ContactLogViewer = { id: "closer-1", role: "closer", status: "active", mustChangePassword: false };
const OTHER_CLOSER: ContactLogViewer = { id: "closer-2", role: "closer", status: "active", mustChangePassword: false };
const text = (href: string | null | undefined) => new URL(href!).searchParams.get("text") ?? "";

async function seed(database: D1Database, closerWhatsapp: string | null) {
  for (const [id, name, role, whatsapp] of [["player-1", "Alex Player", "player", null], ["closer-1", "Cara Closer", "closer", closerWhatsapp], ["closer-2", "Other Closer", "closer", null], ["admin-1", "Ada Admin", "admin", null]] as const)
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,whatsapp) VALUES (?,?,?,?,'active',1,0,?)").bind(id, name, `${id}@example.test`, role, whatsapp).run();
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,player_account_id) VALUES (?,?,?,?,?,'{}','[]','awaiting_payment',1,?,?,?)")
    .bind("sub-1", AT, AT, AT, "player-1@example.test", "closer-1", "closer-1@example.test", "player-1").run();
}

test("the prefilled WhatsApp text includes the player's reference (closer, support, and the closer through support when the closer has no number)", async () => {
  for (const target of ["closer", "support"] as const) {
    const href = whatsappLink(SUPPORT, contactMessage({ target, playerName: "Alex Player", reference: "FXP-7K2Q9M", closerName: "Cara Closer" }));
    assert.match(href!, /^https:\/\/wa\.me\/447700900123\?text=/);
    assert.ok(text(href).includes("FXP-7K2Q9M"), target);
  }
  assert.equal(whatsappLink("call 7700 900123", "x"), null, "not a phone number: no link");
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database, "+1 202 555 0148");
    const reference = submissionReference("sub-1"), own = await ownContacts(database, PLAYER, SUPPORT);
    assert.equal(own?.reference, reference, "a registration without a payment plan uses its submission reference");
    assert.match(own!.closer!.href!, /^https:\/\/wa\.me\/12025550148\?/);
    assert.ok(text(own!.closer!.href).includes(reference) && text(own!.closer!.href).startsWith("Hi Cara"));
    assert.ok(text(own!.support!.href).includes(reference));
    await database.prepare("UPDATE account SET whatsapp = NULL WHERE id = 'closer-1'").run();
    const via = await ownContacts(database, PLAYER, SUPPORT);
    assert.equal(via?.closer?.viaSupport, true);
    assert.match(via!.closer!.href!, /^https:\/\/wa\.me\/447700900123\?/, "no closer number: the closer button goes to FXP Support");
    assert.ok(text(via!.closer!.href).includes(reference) && text(via!.closer!.href).includes("Cara Closer"));
  } finally { await proxy.dispose(); }
});

test("the contacts card shows before and after payment: the frame carries it for the payment gate and for every page after it", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seed(database, "+12025550148");
    const before = await ownContacts(database, PLAYER, SUPPORT);
    await database.prepare("UPDATE onboarding_submissions SET status = 'approved', ghl_contact_id = 'contact-1' WHERE id = 'sub-1'").run();
    const after = await ownContacts(database, PLAYER, SUPPORT);
    assert.deepEqual(after, before, "the same card whatever the payment status");
    assert.equal(await ownContacts(database, { ...PLAYER, role: "parent" }, SUPPORT), null, "parents get none");
    for (const card of [false, true]) {
      // card=false: the payment step (the gate, no hero); card=true: Home after payment.
      const html = renderToStaticMarkup(h(PlayerShell, { name: "Alex Player", card, contacts: h(PlayerContactsCard, { contacts: playerContactRows(after) }), tabs: h("nav", { className: "tabs-here" }) }, h("p", null, "Page")));
      // Issue #220: above the page in its flow (not sticky), folded like the stepper: a header row, closed by default, the rows in its panel.
      assert.match(html, /<div class="ds-player-shell__contacts"><section class="ds-progress-disclosure ds-contacts-card" data-state="closed" aria-label="Your contacts"><button type="button" class="ds-progress-disclosure__toggle" aria-expanded="false" aria-controls="([^"]+)">.*Your contacts.*Cara Closer, FXP Support.*<div id="\1" class="ds-progress-disclosure__panel" hidden="">.*Your closer.*Cara Closer.*FXP Support.*We reply within 2 business days.*<\/section><\/div><main id="main"[^>]*><p>Page<\/p><\/main><nav class="tabs-here">/);
      assert.equal((html.match(/class="ds-contacts-card__action"/g) ?? []).length, 2, "a WhatsApp button for each");
    }
  } finally { await proxy.dispose(); }
  const layout = readFileSync(new URL("../src/app/(app)/layout.tsx", import.meta.url), "utf8");
  // One player frame for all: `body` is the unpaid Home or the payment gate (before payment), the invoice details gate (#176) or the page (after); the contacts do not depend on the gate
  // and are not one of the unpaid Home's blocks.
  assert.match(layout, /const body = payment \? home \? <UnpaidGate [^\n]*\n\s*: invoice \? <PlayerPaymentStep>.*: children;/);
  assert.match(layout, /const contacts = await ownContacts\(await db\(\), user, /);
  assert.match(layout, /<PlayerPortalShell [^>]*contacts=\{contacts\}>\{body\}<\/PlayerPortalShell>/);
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
