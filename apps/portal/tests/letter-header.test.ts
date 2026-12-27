import assert from "node:assert/strict";
import test from "node:test";
import { buildSnapshot, valuesFor } from "../src/lib/letter-fields";
import type { LetterPlanRow, LetterSources, LetterValues } from "../src/lib/letter-fields";
import { REOPEN_LINE, SPLIT_NOTE, ageOn, playerTable } from "../src/lib/letter-header";
import { assignLetterRef, storedLetter } from "../src/server/letter-store";
import { letterSender } from "../src/server/payment-flow";
import { resendMailer } from "../src/server/approval-notice";
import { openPortalDb } from "./portal-db";

/* Issue #225: the letter number, the title block and player table, section 7 in the offer currency with the EUR fallback, the stored PDF and the letter sender's BCC. */

const plan = (patch: Partial<LetterPlanRow> = {}): LetterPlanRow => ({
  reference: "FXP-0427", package: "two_window", windows: "January 2027", payment_option: "full", bt_price_minor: 250000, split_first_minor: null, split_second_minor: null, split_due_date: null,
  first_funds_on: null, offer_expires_on: "2026-11-27", offer_deadline_at: "2026-11-27T23:59:00.000Z", offer_zone: "Europe/London", strategy_call_on: "2026-11-13", letter_goal: "Goal.",
  playing_level: "Semi Pro lower", playing_level_detail: "", target_level: "Target.", first_move: null, pathway_text: "Why.", case_study_choice: "none", case_study_name: null,
  case_study_text: null, case_study_url: null, case_study_match: null, ...patch,
});
const ANSWERS = JSON.stringify({ firstName: "Daniel", lastName: "Example", phoneCountry: "gb", whatsappNational: "7700 900000", parentName: "" });
const PROFILE = JSON.stringify({ dateOfBirth: "2006-03-14", nationality: "Portuguese", passports: "Portugal, Brazil", positions: ["ST", "RW"] });
/** Fake rates (USD per 1 EUR) and fake bank details: never real values. */
const sources = (patch: Partial<LetterSources> = {}): LetterSources => ({
  letterRef: "FXP-ACC-2026-0007", closerName: "Cara Closer", answersJson: ANSWERS, profileJson: PROFILE, email: "daniel@example.test", country: "GB",
  currency: "USD", perEur: { USD: "1.174" }, ratesOn: "2026-11-13", ...patch,
});
const snap = (row: LetterPlanRow, letter?: LetterSources) => buildSnapshot(row, { firstName: "Daniel", issuedOn: "2026-11-13", businessZone: "Asia/Manila", priceLine: "Price line.", baseUrl: "https://portal.example", ...(letter ? { letter } : {}) });
const BANK = { accountName: "Example Payee Ltd", bankName: "Example Bank", accountNumber: "00000000", routing: "TEST0000", address: "" };

test("letter number: FXP-ACC-YYYY-NNNN in order within a year, frozen for a plan, a new year starts at 0001, concurrent plans never share a number", async () => {
  const { database, proxy } = await openPortalDb();
  try {
    assert.equal(await assignLetterRef(database, "sub-a", 2026, "x"), "FXP-ACC-2026-0001");
    assert.equal(await assignLetterRef(database, "sub-b", 2026, "x"), "FXP-ACC-2026-0002");
    assert.equal(await assignLetterRef(database, "sub-a", 2027, "x"), "FXP-ACC-2026-0001", "frozen: a retry, even in a later year, keeps the first number");
    assert.equal(await assignLetterRef(database, "sub-c", 2027, "x"), "FXP-ACC-2027-0001");
    const many = await Promise.all(Array.from({ length: 8 }, (_, index) => assignLetterRef(database, `sub-p${index}`, 2026, "x")));
    assert.equal(new Set(many).size, 8, "no number twice");
    assert.deepEqual([...many].sort(), Array.from({ length: 8 }, (_, index) => `FXP-ACC-2026-${String(index + 3).padStart(4, "0")}`));
  } finally { await proxy.dispose(); }
});

test("title block and player table: full name and age on the issue day, positions by name, WhatsApp with its code, country name, passports EU or non EU; unknowns print —; parent line only when set", () => {
  assert.equal(ageOn("2006-03-14", "2026-11-13"), 20); assert.equal(ageOn("2006-11-14", "2026-11-13"), 19); assert.equal(ageOn("", "2026-11-13"), null);
  const v = valuesFor(snap(plan(), sources()), "player", { USD: BANK, EUR: BANK }) as LetterValues;
  assert.deepEqual(v.header, { letterRef: "FXP-ACC-2026-0007", fullName: "Daniel Example", closerName: "Cara Closer", closerFirstName: "Cara" });
  assert.deepEqual(v.player, { player: "Daniel Example, 20", position: "Striker, Right Winger", email: "daniel@example.test", whatsapp: "+44 7700 900000", basedIn: "United Kingdom", passports: "Portugal, EU; Brazil, non EU" });
  assert.equal(v.parentName, undefined);
  assert.equal(v.agreementUrl, "https://portal.example/player/agreement");
  assert.deepEqual(v.nextSteps, { window: "January 2027", heldUntil: "Friday 27 November 2026", reopen: REOPEN_LINE });
  assert.deepEqual(playerTable({ answersJson: "{}", profileJson: null, email: "", country: "", issuedOn: "2026-11-13" }), { player: "—", position: "—", email: "—", whatsapp: "—", basedIn: "—", passports: "—" });
  const parent = valuesFor(snap(plan(), sources({ answersJson: JSON.stringify({ firstName: "Daniel", lastName: "Example", parentName: "Pat Parent" }), closerName: null })), "player", { USD: BANK }) as LetterValues;
  assert.equal(parent.parentName, "Pat Parent");
  assert.deepEqual([parent.header?.closerName, parent.header?.closerFirstName], ["The FUTXPERFORM team", "our team"]);
  assert.equal(snap(plan()).personalised?.header, undefined, "without the sources (an older caller) the snapshot keeps the #178 shape");
});

test("section 7: the locked quote in the offer currency with the rate date; full vs split plan lines; EUR has no converted line; a currency with no bank details falls back to EUR", () => {
  const full = valuesFor(snap(plan(), sources()), "player", { USD: BANK, EUR: BANK }) as LetterValues;
  // €2,500 at 1.174 USD per EUR is 2,935 rounded up to 5 units.
  assert.deepEqual(full.payment, { pathway: "Two Window Pathway", investment: "€2,500.00", youPay: "USD 2,935.00", rateOn: "13/11/2026", planLine: "Paid in full by 27/11/2026", planNote: "" });
  assert.deepEqual([full.pay?.currency, full.pay?.amount], ["USD", "USD 2,935.00"]);
  const split = valuesFor(snap(plan({ payment_option: "split", split_first_minor: 125000, split_second_minor: 125000, split_due_date: "2026-12-20" }), sources()), "player", { USD: BANK }) as LetterValues;
  assert.equal(split.payment?.planLine, "Split, USD 1,470.00 by 27/11/2026 then USD 1,470.00 by 20/12/2026.");
  assert.equal(split.payment?.planNote, SPLIT_NOTE);
  assert.equal(split.payment?.youPay, "USD 2,940.00", "the sum of the two quotes the player transfers");
  const eur = valuesFor(snap(plan(), sources({ currency: "EUR" })), "player", { EUR: BANK }) as LetterValues;
  assert.deepEqual([eur.pay?.currency, eur.payment?.youPay, eur.payment?.rateOn, eur.payment?.planLine], ["EUR", "", "", "Paid in full by 27/11/2026"]);
  // The USD account was removed after the snapshot: the EUR account and the EUR amounts frozen with it, no Airwallex line.
  const fallback = valuesFor(snap(plan(), sources()), "player", { EUR: BANK }) as LetterValues;
  assert.deepEqual([fallback.pay?.currency, fallback.pay?.amount, fallback.payment?.youPay, fallback.payment?.rateOn], ["EUR", "€2,500.00", "", ""]);
  assert.equal("eurFallback" in fallback, false, "the fallback is never sent to the Worker");
  assert.equal(valuesFor(snap(plan(), sources()), "player", {}), "missing_bank");
  // A currency without a locked rate is EUR from the start (the payment screen's rule).
  assert.equal((valuesFor(snap(plan(), sources({ perEur: {} })), "player", { USD: BANK, EUR: BANK }) as LetterValues).pay?.currency, "EUR");
  // The letter is the same for every reader, so one stored PDF serves the copies.
  assert.deepEqual(valuesFor(snap(plan(), sources()), "copy", { USD: BANK }), valuesFor(snap(plan(), sources()), "player", { USD: BANK }));
});

test("stored PDF: drawn and stored once, reused for the same values, replaced while unsent, never overwritten by a different copy after the send", async () => {
  const { database, files, proxy } = await openPortalDb();
  try {
    const v = valuesFor(snap(plan(), sources()), "player", { USD: BANK }) as LetterValues;
    let draws = 0;
    const render = async (values: LetterValues) => { draws++; return new TextEncoder().encode(`%PDF-1.7 ${values.payment?.planLine} ${draws}`); };
    const deps = { database, files };
    const first = await storedLetter(deps, "sub-1", v, render, true);
    const again = await storedLetter(deps, "sub-1", v, render, false);
    assert.equal(draws, 1); assert.deepEqual(again, first);
    const row = await database.prepare("SELECT object_key FROM letter_files WHERE submission_id = 'sub-1'").first<{ object_key: string }>();
    assert.equal(row?.object_key, "letters/sub-1/FXP-ACC-2026-0007.pdf");
    const changed = { ...v, payment: { ...v.payment!, planLine: "Paid in full by 30/11/2026" } };
    await storedLetter(deps, "sub-1", changed, render, false);
    assert.equal(draws, 2);
    assert.deepEqual(await storedLetter(deps, "sub-1", v, render, false), first, "after the send a different copy is not stored");
    await storedLetter(deps, "sub-1", changed, render, true);
    assert.equal(new TextDecoder().decode(await storedLetter(deps, "sub-1", changed, render, false)), `%PDF-1.7 Paid in full by 30/11/2026 3`, "replaced while unsent, then reused");
    assert.equal(draws, 3);
  } finally { await proxy.dispose(); }
});

test("letter sender: LETTER_MAIL_FROM and the BCC; no BCC when empty; outside production a BCC the guard refuses is dropped, by the flow and by the mailer", async () => {
  const deps = (environment: "production" | "staging", bcc: string) => ({ environment, testRecipients: ["delivered@resend.dev"], letterMail: { from: "FutXPerform <onboarding@futxperform.com>", bcc } });
  assert.deepEqual(letterSender(deps("production", "jaden@example.test")), { from: "FutXPerform <onboarding@futxperform.com>", bcc: "jaden@example.test" });
  assert.deepEqual(letterSender(deps("production", " ")), { from: "FutXPerform <onboarding@futxperform.com>" });
  assert.deepEqual(letterSender(deps("staging", "jaden@example.test")), { from: "FutXPerform <onboarding@futxperform.com>" });
  assert.deepEqual(letterSender(deps("staging", "delivered+jaden@resend.dev")), { from: "FutXPerform <onboarding@futxperform.com>", bcc: "delivered+jaden@resend.dev" });
  assert.deepEqual(letterSender({ environment: "production", testRecipients: [] }), {});
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>); return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
  const mail = { to: "delivered@resend.dev", subject: "S", html: "<p>h</p>", text: "t" };
  await resendMailer({ apiKey: "test", from: "FutXPerform <support@example.test>", environment: "staging", testRecipients: ["delivered@resend.dev"], fetchImpl })({ ...mail, from: "FutXPerform <onboarding@futxperform.com>", bcc: "jaden@example.test" });
  await resendMailer({ apiKey: "test", from: "FutXPerform <support@example.test>", environment: "production", fetchImpl })({ ...mail, bcc: "jaden@example.test" });
  assert.deepEqual([bodies[0].from, bodies[0].bcc], ["FutXPerform <onboarding@futxperform.com>", undefined], "staging: the sender is used, the refused BCC dropped");
  assert.deepEqual([bodies[1].from, bodies[1].bcc], ["FutXPerform <support@example.test>", ["jaden@example.test"]], "production: RESEND_MAIL_FROM without LETTER_MAIL_FROM, the BCC sent");
});
