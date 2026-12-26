import assert from "node:assert/strict";
import test from "node:test";
import { letterFileName, withoutPlayerName } from "../src/lib/letter-file-name";
import type { Mail } from "../src/lib/approval-notice";
import { inlineDisposition } from "../src/lib/player-approvals";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { evidenceExport, letterFile, setupParent } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { changePlan } from "../src/server/plan-change";
import { anonymisePlayer, exportPlayerData } from "../src/server/privacy";
import { LETTER_SETUP, seedTestPriceList, validAnswers } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/* Issue #814: the Acceptance Letter PDF is named after the player wherever a person receives or opens it. Local D1 and R2, a fixed clock, no network, a capturing mailer. */
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const PLAIN = "FUTXPERFORM-Acceptance-Letter.pdf", JOSE = "FUTXPERFORM-Acceptance-Letter-Jose-O-Brien-Smith.pdf", JOSE_V2 = "FUTXPERFORM-Acceptance-Letter-Jose-O-Brien-Smith-V2.pdf";
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
const ADMIN = { id: "lore", role: "admin", status: "active" };
const named = (firstName: unknown, lastName: unknown, version?: number) => letterFileName(JSON.stringify({ firstName, lastName }), version);
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };

test("the name: accents become plain letters, every other run of characters one hyphen, the version goes last", () => {
  assert.equal(named("José", "O'Brien Smith"), JOSE);
  assert.equal(named("José", "O’Brien  Smith "), JOSE, "a typographic apostrophe and extra spaces");
  assert.equal(named("José", "O'Brien Smith", 2), JOSE_V2);
  assert.equal(named("José", "O'Brien Smith", 1), JOSE, "version 1 has no suffix");
  assert.equal(named("Łukasz", "Sørensen-Weiß"), "FUTXPERFORM-Acceptance-Letter-Lukasz-Sorensen-Weiss.pdf", "letters Unicode does not split");
  assert.equal(named("Ana", ""), "FUTXPERFORM-Acceptance-Letter-Ana.pdf");
});

test("a name with no usable letter gives today's name", () => {
  for (const [first, last] of [["", ""], ["李", "小龙"], ["Иван", "Петров"], ["'-", "../"], ["7", "10"], [undefined, null], [5, {}]]) {
    assert.equal(named(first, last), PLAIN, JSON.stringify([first, last]));
    assert.equal(named(first, last, 3), "FUTXPERFORM-Acceptance-Letter-V3.pdf");
  }
  for (const stored of [null, undefined, "not json", "null", "[]", "5"]) assert.equal(letterFileName(stored), PLAIN, String(stored));
});

test("no name can hold a quote, a slash or a line break, and the header says exactly that name", () => {
  for (const hostile of [`a"b`, "a/b", "a\\b", "a\r\nX-Evil: 1", "a\u2028b", "a\u0000b", "../../etc/passwd", "a;filename=x", "a%0d%0ab", "a\u202Efdp.exe", "a／b", "a＂b"]) {
    for (const name of [named(hostile, "Smith"), named("Jo", hostile, 2)]) {
      assert.match(name, /^FUTXPERFORM-Acceptance-Letter(-[A-Za-z0-9]+)+\.pdf$/, JSON.stringify(hostile));
      const header = inlineDisposition(name);
      assert.equal(header, `inline; filename="${name}"; filename*=UTF-8''${name}`);
      assert.equal(new Headers({ "content-disposition": header }).get("content-disposition"), header);
    }
  }
});

/** A registration saved by a closer through the real endpoint, with its letter sent. `worker: false` has no PDF Worker, so the plain fallback letter goes out. */
async function registered(options: { worker: boolean; firstName?: string; lastName?: string }) {
  const opened = await openPortalDb(), { database, files } = opened, sent: Mail[] = [];
  await seedTestPriceList(database);
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('lore','Lore','lore@example.test','admin','active',1,1,1)"),
    database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('bank:EUR', ?, 'x', 'test')")
      .bind(JSON.stringify({ accountName: "Example Payee Ltd", bankName: "Example Bank", accountNumber: "XX00 TEST 0000", routing: "TESTXX00", address: "" })),
  ]);
  const flow: FlowDeps = {
    database, files, environment: options.worker ? "production" : "staging", testRecipients: ["jose@example.test", "payer@example.test"], baseUrl: ORIGIN, zone: "UTC", now: () => NOW, mailer: async mail => { sent.push(mail); },
    ...(options.worker ? { letterPdf: async () => new TextEncoder().encode("%PDF-1.7 worker") } : {}),
  };
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: "jose@example.test", firstName: options.firstName ?? "José", lastName: options.lastName ?? "O'Brien Smith", program: "" })));
  form.set("setup", JSON.stringify({ package: "two_window", windows: "Summer 2027", paymentOption: "full", priceRowId: "pr-test-two", splitFirst: "", splitSecond: "", splitDueDate: "", offerExpiresOn: "2026-11-30",
    country: "GB", payerName: "Pat Payer", payerEmail: "payer@example.test", payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP }));
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  const saved = await quietly(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }),
    { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "UTC", now: () => NOW }));
  assert.equal(saved.status, 200, await saved.clone().text());
  const { id } = await saved.json() as { id: string };
  const accountId = (await database.prepare("SELECT player_account_id AS id FROM onboarding_submissions WHERE id = ?").bind(id).first<{ id: string }>())!.id;
  /** The file name of the staff preview and of the player's letter link, and the bytes each serves. */
  const letterLinks = async () => {
    const request = () => new Request(`${ORIGIN}/letter`, { headers: { host: "portal.test" } });
    const staff = await letterFile(request(), flow, ADMIN, id), player = await letterFile(request(), flow, { id: accountId, role: "player", status: "active" }, null);
    return Promise.all([staff, player].map(async response => ({ status: response.status, disposition: response.headers.get("content-disposition"), bytes: await response.text() })));
  };
  const exported = async () => (await exportPlayerData(database, accountId, NOW))!.files.filter(file => file.kind === "letter");
  const change = async (paymentOption: "full" | "split") => {
    const response = await quietly(() => changePlan(new Request(`${ORIGIN}/api/approvals/${id}/plan-change`, { method: "POST", body: JSON.stringify({ priceRowId: "pr-test-two", paymentOption }),
      headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" } }), flow, ADMIN, id));
    assert.equal(response.status, 200, await response.clone().text());
  };
  return { ...opened, id, accountId, change, flow, sent, links: letterLinks, exported, names: (mails: Mail[]) => mails.map(mail => [mail.to, ...(mail.attachments ?? []).map(file => file.filename)]) };
}
const inline = (name: string) => `inline; filename="${name}"; filename*=UTF-8''${name}`;

test("the Worker's letter: the email to the player and the payer, both letter links and the data export give one name; a plan change gives version 2 its suffix everywhere", async () => {
  const w = await registered({ worker: true });
  try {
    assert.deepEqual(w.names(w.sent), [["jose@example.test", JOSE], ["payer@example.test", JOSE]]);
    for (const link of await w.links()) assert.deepEqual([link.status, link.disposition], [200, inline(JOSE)]);
    assert.deepEqual(await w.exported(), [{ name: JOSE, kind: "letter", href: "/api/player/letter" }]);

    w.sent.length = 0;
    w.flow.letterPdf = async () => new TextEncoder().encode("%PDF-1.7 worker two");
    await w.change("split");
    assert.deepEqual(w.names(w.sent).sort(), [["jose@example.test", JOSE_V2], ["payer@example.test", JOSE_V2]]);
    for (const link of await w.links()) assert.deepEqual(link, { status: 200, disposition: inline(JOSE_V2), bytes: "%PDF-1.7 worker two" });
    assert.deepEqual((await w.exported()).map(file => file.name), [JOSE_V2]);
    // A parent invited after the change gets the version 2 letter under its name.
    w.sent.length = 0;
    assert.equal((await quietly(() => setupParent({ ...w.flow, flowEnabled: async () => true }, w.id, "lore", { email: "parent@example.test", name: "Gina Parent" }))).outcome, "letter_sent");
    assert.deepEqual(w.names(w.sent), [["parent@example.test", JOSE_V2]]);
  } finally { await w.proxy.dispose(); }
});

test("the plain fallback letter is attached under the same name; a name with no usable letter keeps today's name in the email", async () => {
  const w = await registered({ worker: false });
  try {
    assert.deepEqual(w.names(w.sent), [["jose@example.test", JOSE], ["payer@example.test", JOSE]]);
    assert.ok(!Buffer.from(w.sent[0]!.attachments![0]!.content, "base64").toString("latin1").includes("worker"), "the plain letter, not the Worker's");
  } finally { await w.proxy.dispose(); }
  const unnamed = await registered({ worker: true, firstName: "李", lastName: "小龙" });
  try {
    assert.deepEqual(unnamed.names(unnamed.sent), [["jose@example.test", PLAIN], ["payer@example.test", PLAIN]]);
    for (const link of await unnamed.links()) assert.equal(link.disposition, inline(PLAIN));
  } finally { await unnamed.proxy.dispose(); }
});

test("the evidence log keeps the letter's file name without the player's name, so none is left after the player is anonymised", async () => {
  assert.deepEqual([JOSE, JOSE_V2, PLAIN, "FUTXPERFORM-Acceptance-Letter-V3.pdf", "FUTXPERFORM-Welcome-Pack.pdf"].map(withoutPlayerName),
    [PLAIN, "FUTXPERFORM-Acceptance-Letter-V2.pdf", PLAIN, "FUTXPERFORM-Acceptance-Letter-V3.pdf", "FUTXPERFORM-Welcome-Pack.pdf"]);
  const w = await registered({ worker: true });
  try {
    await w.change("split");
    assert.deepEqual(w.names(w.sent).map(([, file]) => file), [JOSE, JOSE, JOSE_V2, JOSE_V2], "the emails keep the named file");
    const kept = [[PLAIN], [PLAIN], ["FUTXPERFORM-Acceptance-Letter-V2.pdf"], ["FUTXPERFORM-Acceptance-Letter-V2.pdf"]];
    const attachments = async () => (await w.database.prepare("SELECT json_extract(detail_json, '$.attachments') AS files FROM plan_events WHERE submission_id = ? AND kind = 'email_sent' ORDER BY rowid").bind(w.id).all<{ files: string }>())
      .results.map(row => JSON.parse(row.files) as string[]);
    assert.deepEqual(await attachments(), kept);
    await w.database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-814', ?, 'open', '2026-11-18T00:00:00Z')").bind(w.accountId).run();
    await quietly(() => anonymisePlayer({ database: w.database, files: w.files, now: () => NOW }, "del-814", { id: "lore" }));
    assert.deepEqual(await attachments(), kept);
    const exported = await quietly(() => evidenceExport(new Request(`${ORIGIN}/api/approvals/${w.id}/evidence?format=json`, { headers: { host: "portal.test" } }), w.flow, ADMIN, w.id));
    assert.equal(exported.status, 200);
    assert.ok(!(await exported.text()).includes("Jose-O-Brien-Smith"));
  } finally { await w.proxy.dispose(); }
});

test("a plan change while a letter link is being read never gives the old PDF the new version's name, for staff and for the player", async () => {
  const w = await registered({ worker: true });
  try {
    /** Opens the letter while a plan change completes between the read of the stored key and the answer. */
    const during = async (user: Parameters<typeof letterFile>[2], id: string | null, option: "full" | "split", nextPdf: string) => {
      const get = async (key: string) => {
        const object = await w.files.get(key);
        w.flow.letterPdf = async () => new TextEncoder().encode(nextPdf);
        await w.change(option);
        return object;
      };
      const response = await letterFile(new Request(`${ORIGIN}/letter`, { headers: { host: "portal.test" } }), { ...w.flow, files: { get } as unknown as R2Bucket }, user, id);
      return [response.headers.get("content-disposition"), await response.text()];
    };
    assert.deepEqual(await during(ADMIN, w.id, "split", "%PDF-1.7 worker two"), [inline(JOSE), "%PDF-1.7 worker"]);
    assert.deepEqual(await during({ id: w.accountId, role: "player", status: "active" }, null, "full", "%PDF-1.7 worker three"), [inline(JOSE_V2), "%PDF-1.7 worker two"]);
    for (const link of await w.links()) assert.deepEqual([link.disposition, link.bytes], [inline(JOSE_V2.replace("V2", "V3")), "%PDF-1.7 worker three"]);
  } finally { await w.proxy.dispose(); }
});
