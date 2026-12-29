import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { YoureInView } from "../src/components/youre-in";
import { handleOnboarding } from "../src/server/onboarding";
import type { OnboardingActor } from "../src/server/onboarding";
import { loadPathwayView, loadPlan, paymentScreen } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { membershipState } from "../src/server/membership";
import { homePathway } from "../src/server/unpaid-home";
import type { JourneyPlan } from "../src/server/unpaid-home";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { PlanPathwayRow } from "../src/lib/pathway";
import { targetSentence } from "../src/lib/pathway";
import { buildSnapshot } from "../src/lib/letter-fields";
import type { LetterSnapshot, LetterValues } from "../src/lib/letter-fields";
import type { Mail } from "../src/lib/approval-notice";
import { composeLetter, letterPageTexts } from "../../welcome-pdf/src/render-letter";
import { parseLetterValues } from "../../welcome-pdf/src/validate-letter";
import { openPortalDb } from "./portal-db";
import { LETTER_SETUP, seedTestPriceList, validAnswers } from "./onboarding-fixtures";

/*
 * Issue #789 on a local D1: a plan saved by the closer form names no second window date anywhere (the plan, the letter as the Worker draws it, the mails, the staff view, Home), shows
 * the target sentence only with an ideal level, and says "higher tier" or "move up" only for a strictly higher one. A plan from before keeps its 6 or 12 and still renders.
 */
Object.assign(globalThis, { React });
const ORIGIN = "https://portal.test", NOW = Date.parse("2026-11-18T02:00:00Z");
const CLOSER: OnboardingActor = { id: "closer-1", email: "closer@example.test", role: "closer", status: "active", mustChangePassword: false, name: "Cara Closer" };
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = () => undefined; console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const flat = (text: string) => text.replace(/\s+/g, " ");
/** Window 1 is Early 2027: 6 or 12 months later would be Mid 2027 or Early 2028. The two owner-approved why lines ("A full season", "Half a season") name neither. */
const SECOND_DATE = /months later|\b(6|12|six|twelve) months\b|Mid 2027|Early 2028|Summer 20|Winter 20/i;
const STEP_UP = /higher tier|move up/i;

async function world() {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [], rendered: LetterValues[] = [];
  await seedTestPriceList(database);
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
  await database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('bank:EUR', ?, 'x', 'test')")
    .bind(JSON.stringify({ accountName: "Example Payee Ltd", bankName: "Example Bank", accountNumber: "XX00 TEST 0000", routing: "TESTXX00", address: "" })).run();
  const flow: FlowDeps = {
    database, files: opened.files, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "Asia/Manila", now: () => NOW, mailer: async mail => { sent.push(mail); },
    letterPdf: async values => { rendered.push(values); return new TextEncoder().encode("%PDF-1.7"); },
  };
  const save = async (email: string, patch: Record<string, string>) => {
    const form = new FormData();
    form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, firstName: "Daniel", program: "" })));
    form.set("setup", JSON.stringify({ package: "two_window", paymentOption: "full", priceRowId: "pr-test-two", offerExpiresOn: "2026-11-30", country: "GB", payerName: "Pat Parent", payerEmail: "parent@example.test",
      payerPhoneCountry: "us", payerWhatsappNational: "202 555 0148", ...LETTER_SETUP, ...patch }));
    const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
    const response = await quietly(() => handleOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } }),
      { database, session: async () => CLOSER, newFlow: true, flowDeps: async () => flow, zone: "Asia/Manila", now: () => NOW }));
    return { status: response.status, body: await response.json() as { id: string; fields?: Record<string, string> } };
  };
  const row = (id: string) => database.prepare("SELECT * FROM plan_pathway WHERE submission_id = ?").bind(id).first<PlanPathwayRow & { window2_months: number }>();
  const home = async (id: string) => homePathway(await row(id), await database.prepare("SELECT playing_level, windows, package, offer_expires_on FROM payment_plans WHERE submission_id = ?").bind(id).first<JourneyPlan>())!;
  return { ...opened, flow, sent, rendered, save, row, home };
}
/** The letter's text as the welcome-pdf Worker checks and draws it. */
async function letterText(values: LetterValues): Promise<string> {
  const { drawn, pages } = await composeLetter(parseLetterValues(JSON.parse(JSON.stringify(values))));
  return flat(letterPageTexts(drawn, pages).join(" "));
}

const CASES = [
  { name: "a higher level", level: "Entry Pro", why: "higher_tier", line: "You go back to market at a higher tier, with better terms." },
  { name: "the level of window 1", level: "Semi Pro", why: "half_season", line: "Half a season of men's minutes and new footage is enough to take to clubs in the next window." },
  { name: "no level", level: "", why: "full_season", line: "A full season of minutes, stats and footage makes you a proven player, not a prospect." },
];
for (const program of ["two_window", "one_window"]) for (const item of CASES) {
  test(`${program}, ${item.name}: no second window date anywhere; the target sentence only with a level; a step up only above window 1`, async () => {
    const w = await world();
    try {
      const saved = await w.save("ana@example.test", { priceRowId: program === "two_window" ? "pr-test-two" : "pr-test-one", window2Level: item.level, window2Why: item.why });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      const id = saved.body.id, two = program === "two_window", sentence = targetSentence(item.level);
      const plan = (await w.database.prepare("SELECT package, windows FROM payment_plans WHERE submission_id = ?").bind(id).first<{ package: string; windows: string }>())!;
      assert.deepEqual(plan, { package: program, windows: two ? "Early 2027 (Jan to Mar) and window 2" : "Early 2027 (Jan to Mar)" }, "the windows line of the mails, the WhatsApp and the invoice");
      assert.equal((await w.row(id))!.window2_level, item.level);

      const letter = await letterText(w.rendered[0]), view = (await loadPathwayView(w.database, id))!, home = await w.home(id);
      assert.ok(letter.includes("WINDOW 2") && letter.includes(item.line), "the step and its why line are drawn");
      assert.equal(letter.includes("Your next target"), !!item.level);
      if (item.level) assert.ok(letter.includes(sentence));
      assert.equal(home.steps[1].target ?? "", sentence);
      assert.equal(home.target, two ? sentence : "", "the card itself speaks of window 2 only on a Two Window plan");
      assert.equal(view.window2, `${item.level ? `Ideal level: ${item.level}` : "No ideal level"}. ${item.line}`);

      assert.ok(w.sent.length >= 2, "the letter mails went out");
      const texts = { letter, view: JSON.stringify(view), home: JSON.stringify(home), ...Object.fromEntries(w.sent.map((mail, index) => [`mail ${index}`, `${mail.subject} ${mail.text} ${mail.html ?? ""}`])) };
      for (const [where, text] of Object.entries(texts)) assert.doesNotMatch(text, SECOND_DATE, where);
      if (item.level !== "Entry Pro") for (const where of ["letter", "home"] as const) assert.doesNotMatch(texts[where], STEP_UP, where);
    } finally { await w.proxy.dispose(); }
  });
}

test("the save refuses a lower level and the higher tier line without a higher level; a form opened before the release (it sends the timing) still saves", async () => {
  const w = await world();
  try {
    const lower = await w.save("bo@example.test", { window2Level: "Amateur" });
    assert.equal(lower.status, 400); assert.match(lower.body.fields!.window2Level, /same level as window 1, or higher/);
    for (const window2Level of ["Semi Pro", ""]) assert.ok((await w.save("bo@example.test", { window2Level, window2Why: "higher_tier" })).body.fields!.window2Why);
    const notText = await w.save("bo@example.test", { window2Level: 2 as unknown as string });
    assert.equal(notText.status, 400); assert.match(notText.body.fields!.window2Level, /from the list/, "a value that is not text is not \"no level\"");
    const old = await w.save("bo@example.test", { window2Months: "12" });
    assert.equal(old.status, 200, JSON.stringify(old.body));
  } finally { await w.proxy.dispose(); }
});

test("issue #816: the struggles the closer ticked reach the letter: an Amateur's saved plan prints the new words, one without the struggle does not", async () => {
  const w = await world();
  try {
    const amateur = { playingLevel: "Amateur", window1Level: "Amateur", window1Why: "mens_minutes", window2Level: "Entry Semi Pro", window2Why: "half_season" };
    for (const [email, struggles] of [["fay@example.test", "no_mens_minutes,weak_video"], ["gil@example.test", "weak_video"]] as const) {
      const saved = await w.save(email, { ...amateur, struggles });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
    }
    const [ticked, without] = [await letterText(w.rendered[0]), await letterText(w.rendered[1])];
    for (const part of ["Window 1 gets you men's football. Window 2 uses it to move you up.", "AMATEUR MEN'S FOOTBALL", "TARGET: ENTRY SEMI PRO", "we take you to clubs at the next level."]) assert.ok(ticked.includes(part) && without.includes(part), part);
    for (const part of ["AMATEUR, NO MEN'S MINUTES", "Clubs have no senior football to judge you on yet."]) { assert.ok(ticked.includes(part), part); assert.ok(!without.includes(part), part); }
  } finally { await w.proxy.dispose(); }
});

test("the opening the portal writes names no window timing; a closer's own words are printed as they typed them", async () => {
  const w = await world();
  try {
    await w.save("di@example.test", { letterOpening: "" });
    assert.doesNotMatch(await letterText(w.rendered[0]), SECOND_DATE);
    await w.save("ed@example.test", { letterOpening: "We spoke about your plan for the summer." });
    assert.ok((await letterText(w.rendered[1])).includes("We spoke about your plan for the summer."));
  } finally { await w.proxy.dispose(); }
});

for (const months of [6, 12]) {
  test(`a plan saved before with ${months} months: its frozen letter, plan review, Home and membership render, and the stored value stays`, async () => {
    const w = await world();
    try {
      const { body: { id } } = await w.save("cy@example.test", {});
      const windows = `Early 2027 (Jan to Mar) and ${months === 6 ? "Mid 2027 (Jun to Sep)" : "Early 2028 (Jan to Mar)"}`;
      // The snapshot as it was frozen before this issue: the step's label has the timing and there is no target.
      const stored = (await w.database.prepare("SELECT letter_snapshot_json AS json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ json: string }>())!;
      const frozen = JSON.parse(stored.json) as LetterSnapshot, steps = frozen.personalised!.pathwaySection!.steps;
      steps[2] = { label: `Window 2 · ${months} months later`, level: "ENTRY PRO", why: steps[2].why };
      frozen.personalised!.windows = windows;
      await w.database.batch([
        w.database.prepare("UPDATE plan_pathway SET window2_months = ? WHERE submission_id = ?").bind(months, id),
        w.database.prepare("UPDATE payment_plans SET windows = ?, letter_snapshot_json = ? WHERE submission_id = ?").bind(windows, JSON.stringify(frozen), id),
      ]);
      const old = await letterText({ ...w.rendered[0], pathwaySection: frozen.personalised!.pathwaySection, windows });
      assert.ok(old.includes(`WINDOW 2 · ${months} MONTHS LATER ENTRY PRO`), "a sent letter is not rewritten");
      const rebuilt = buildSnapshot((await loadPlan(w.database, id))!, { firstName: "Daniel", issuedOn: "2026-11-18", businessZone: "UTC", priceLine: "", baseUrl: ORIGIN }).personalised!;
      assert.deepEqual(rebuilt.pathwaySection!.steps[2], { label: "Window 2", level: "TARGET: ENTRY PRO", why: steps[2].why, target: targetSentence("Entry Pro") });
      assert.match((await loadPathwayView(w.database, id))!.window2, /^Ideal level: Entry Pro\. /);
      const home = await w.home(id);
      assert.deepEqual([home.windows, home.steps[1].target], [windows, targetSentence("Entry Pro")]);
      assert.equal((await w.row(id))!.window2_months, months, "the stored value is unchanged");

      // Membership is for a paid player.
      const paid = seedSubmissionId("funds_received");
      for (const sql of [...seedSettingsSql("2026-11-01T00:00:00Z").split(";\n"), ...seedPlayerSql("funds_received", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-30" }).split(";\n")].map(text => text.trim()).filter(Boolean))
        await w.database.prepare(sql).run();
      await w.database.prepare("UPDATE payment_plans SET package = 'two_window', windows = ? WHERE submission_id = ?").bind(windows, paid).run();
      await w.database.prepare(`INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version, created_at, updated_at)
        VALUES (?, 'undecided', 0, '2027-01', 'Semi Pro', 'mens_minutes', ?, 'Entry Pro', 'full_season', 'full', 't', 't')`).bind(paid, months).run();
      const member = await membershipState({ database: w.database, zone: "UTC", now: () => NOW } as Parameters<typeof membershipState>[0], { id: "seed-pay-funds_received", name: "Pay" });
      assert.deepEqual(member.kind === "member" && member.view.program, { label: "Two Window", window1: "Early 2027 (Jan to Mar)", window2: targetSentence("Entry Pro") });
      assert.equal((await w.row(paid))!.window2_months, months);

      // Home after the payment: "You're in" shows the target of window 2; not without a level, and not on One Window.
      const youreIn = async () => renderToStaticMarkup(YoureInView({ screen: (await quietly(() => paymentScreen(w.flow, { id: "seed-pay-funds_received", role: "player", status: "active" } as Parameters<typeof paymentScreen>[1])))!, playerName: "Pay" })).replaceAll("&#x27;", "'");
      assert.ok((await youreIn()).includes(targetSentence("Entry Pro")));
      await w.database.prepare("UPDATE plan_pathway SET window2_level = '' WHERE submission_id = ?").bind(paid).run();
      assert.doesNotMatch(await youreIn(), /next target/);
      await w.database.batch([w.database.prepare("UPDATE plan_pathway SET window2_level = 'Entry Pro' WHERE submission_id = ?").bind(paid), w.database.prepare("UPDATE payment_plans SET package = 'one_window' WHERE submission_id = ?").bind(paid)]);
      assert.doesNotMatch(await youreIn(), /next target/);
    } finally { await w.proxy.dispose(); }
  });
}
