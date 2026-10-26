import assert from "node:assert/strict";
import test from "node:test";
import * as onboarding from "../src/lib/onboarding";
import { CURRENCY_VALUES, DRAFT_KEY, DRAFT_VERSION, FORM_SECTION, MAX_RECEIPT_BYTES, MAX_REQUEST_BYTES, PAYMENT_CHANNELS, PAYMENT_CHANNEL_VALUES, PAYMENT_PLAN_VALUES, PAYMENT_SECTION, PROGRAMS, RECEIPT_ACCEPT, RECEIPT_HELP, checkReceipt, checkReceiptMeta, cleanFileName, emptyAnswers, formatBytes, latestPaymentDate, normalizeAnswers, onboardingSchema, parseDraft, sniffReceipt, validateAll, whatsappNumber, withDefaults } from "../src/lib/onboarding";
import type { OnboardingAnswers } from "../src/lib/onboarding";
import { reviewGroups } from "../src/lib/player-approvals";
import { APPROVAL_TAG, ONBOARDING_FIELD_LABELS, buildContact, parentEmailField } from "../src/server/onboarding-ghl";
import { SIGNATURES, validAnswers } from "./onboarding-fixtures";

/** Field errors for the fixture with `patch` applied (empty when the whole form is valid). */
const errorsOf = (patch: Parameters<typeof validAnswers>[0]): Record<string, string> => { const result = validateAll(validAnswers(patch)); return result.ok ? {} : result.errors; };
const PAYMENT_KEYS = ["amountPaid", "currency", "paymentDate", "paymentNotes", "paymentPlan", "totalPrice"];
const GUARDIAN = { respondentRole: "guardian", parentName: "Pat Parent", guardianEmail: "parent@example.com" };

test("the answers are the first step plus the payment details: payment method, contact details, parent name, payment details and consent (the receipt is a file, not an answer)", () => {
  assert.deepEqual(Object.keys(onboardingSchema.shape).sort(), [...PAYMENT_KEYS, "consent", "firstName", "guardianEmail", "lastName", "parentName", "paymentChannel", "phoneCountry", "playerEmail", "program", "respondentRole", "whatsappNational"].sort());
  assert.equal(PAYMENT_SECTION.title, "Payment details");
  assert.deepEqual(Object.keys(emptyAnswers()).sort(), Object.keys(onboardingSchema.shape).sort());
  assert.equal(FORM_SECTION.title, "Onboarding");
  assert.ok(FORM_SECTION.description);
  for (const gone of ["SECTIONS", "FILE_KINDS", "FILE_RULES", "validateFiles", "checkUpload", "sniffType", "linkProblem", "MAX_TOTAL_FILE_BYTES", "LIMITS"]) assert.equal(gone in onboarding, false, `${gone} was removed`);
  assert.deepEqual([...PROGRAMS], ["Single Window", "Double Window", "VSL"]);
});

test("payment method: the legacy channel values are accepted, missing or unknown ones are not", () => {
  assert.deepEqual([...PAYMENT_CHANNEL_VALUES], ["zoho", "shopify", "wise", "revolut", "airwallex", "bank_transfer"]);
  for (const value of PAYMENT_CHANNEL_VALUES) assert.equal(errorsOf({ paymentChannel: value }).paymentChannel, undefined, value);
  assert.equal(errorsOf({ paymentChannel: "" }).paymentChannel, "Choose a payment method.");
  assert.equal(errorsOf({ paymentChannel: "paypal" }).paymentChannel, "Choose a payment method.");
  assert.equal(errorsOf({ paymentChannel: "Wise" }).paymentChannel, "Choose a payment method.", "the stored value, not the label");
  assert.equal(validateAll({ ...validAnswers(), paymentChannel: undefined }).ok, false, "required");
  assert.equal(validateAll({ ...validAnswers(), paymentChannel: ["wise"] }).ok, false);
  for (const channel of PAYMENT_CHANNELS) if ("url" in channel) assert.match(channel.url, /^https:\/\//);
  assert.equal(PAYMENT_CHANNELS.find(channel => channel.value === "bank_transfer")?.hasOwnProperty("url"), false, "bank transfer has no site to open");
});

test("a complete submission passes the whole schema", () => {
  assert.deepEqual(errorsOf({}), {});
  const result = validateAll(validAnswers());
  assert.ok(result.ok);
  if (result.ok) assert.equal(result.answers.playerEmail, "test.player@example.com", "emails are lower-cased");
});

test("an empty form reports every required field at once", () => {
  const result = validateAll(emptyAnswers());
  assert.ok(!result.ok);
  const errors = result.ok ? {} : result.errors;
  for (const key of ["firstName", "lastName", "program", "paymentChannel", "playerEmail", "whatsappNational", "consent"]) assert.ok(errors[key], key);
  assert.equal(errors.guardianEmail, undefined, "guardian email is optional for a player");
  assert.equal(errors.parentName, undefined, "parent name is optional for a player");
  for (const key of PAYMENT_KEYS) assert.equal(errors[key], undefined, `${key} is optional`);
  assert.equal(errors.respondentRole, undefined, "the role defaults to player");
});

test("parent email is required and checked only when the respondent is the guardian", () => {
  assert.match(errorsOf({ respondentRole: "guardian", parentName: "Pat", guardianEmail: "" }).guardianEmail, /valid parent/i);
  assert.match(errorsOf({ respondentRole: "guardian", parentName: "Pat", guardianEmail: "nope" }).guardianEmail, /valid parent/i);
  assert.equal(errorsOf({ ...GUARDIAN }).guardianEmail, undefined);
  assert.match(errorsOf({ respondentRole: "player", guardianEmail: "nope" }).guardianEmail, /valid parent/i, "a typed parent email must still be valid");
  assert.equal(errorsOf({ respondentRole: "player", guardianEmail: "" }).guardianEmail, undefined);
});

test("parent name is required for a guardian (1 to 240 characters, trimmed) and not checked for a player", () => {
  assert.match(errorsOf({ ...GUARDIAN, parentName: "" }).parentName, /parent's name/);
  assert.match(errorsOf({ ...GUARDIAN, parentName: "   " }).parentName, /parent's name/, "spaces are not a name");
  assert.equal(errorsOf({ ...GUARDIAN, parentName: "x".repeat(240) }).parentName, undefined);
  assert.match(errorsOf({ ...GUARDIAN, parentName: "x".repeat(241) }).parentName, /240/);
  assert.equal(errorsOf({ respondentRole: "player", parentName: "" }).parentName, undefined);
  assert.equal(errorsOf({ respondentRole: "player", parentName: "Pat" }).parentName, undefined, "a stray value for a player is not an error; it is cleared on the way in");
});

test("names, emails, phone, program and role", () => {
  assert.ok(errorsOf({ firstName: "  " }).firstName);
  assert.ok(errorsOf({ lastName: "x".repeat(121) }).lastName);
  assert.match(errorsOf({ playerEmail: "not an email" }).playerEmail, /valid player/i);
  assert.match(errorsOf({ whatsappNational: "12345" }).whatsappNational, /10-digit/);
  assert.ok(errorsOf({ whatsappNational: "" }).whatsappNational, "WhatsApp number is required");
  assert.ok(errorsOf({ phoneCountry: "zz" }).phoneCountry);
  assert.ok(errorsOf({ program: "Free" }).program);
  assert.ok(errorsOf({ program: "" }).program);
  for (const program of PROGRAMS) assert.equal(errorsOf({ program }).program, undefined);
  assert.ok(errorsOf({ respondentRole: "coach" }).respondentRole);
  assert.equal(whatsappNumber({ phoneCountry: "ph", whatsappNational: "917 123 4567" }), "+639171234567");
  assert.equal(whatsappNumber({ phoneCountry: "ph", whatsappNational: "" }), "");
});

test("consent is required", () => {
  assert.match(errorsOf({ consent: false }).consent, /privacy/i);
});

test("payment details are optional; amounts, the plan, the currency and the date are checked only when given", () => {
  assert.deepEqual(errorsOf({ currency: "", totalPrice: "", paymentPlan: "", amountPaid: "", paymentDate: "", paymentNotes: "" }), {});
  assert.deepEqual(errorsOf({ currency: "EUR", totalPrice: "1,200.50", paymentPlan: "split", amountPaid: "600", paymentDate: "2026-10-01", paymentNotes: "First of two." }), {});
  assert.deepEqual([...PAYMENT_PLAN_VALUES], ["full", "split", "custom"]);
  for (const plan of PAYMENT_PLAN_VALUES) assert.equal(errorsOf({ paymentPlan: plan }).paymentPlan, undefined, plan);
  assert.match(errorsOf({ paymentPlan: "Full" }).paymentPlan, /Full, Split or Custom/, "the stored value, not the label");
  assert.match(errorsOf({ paymentPlan: "weekly" }).paymentPlan, /Full, Split or Custom/);
  assert.ok(CURRENCY_VALUES.includes("USD") && CURRENCY_VALUES.includes("EUR") && CURRENCY_VALUES.includes("PHP"));
  assert.match(errorsOf({ currency: "usd" }).currency, /currency/i, "codes are upper-case");
  assert.match(errorsOf({ currency: "Bitcoin" }).currency, /currency/i);
  for (const value of ["600", "600.5", "600.50", "1,200", "1 200.00", "0.01", "999999999.99"]) assert.equal(errorsOf({ amountPaid: value, totalPrice: value })[`amountPaid`], undefined, value);
  for (const value of ["0", "-5", "12.345", "abc", "1e3", "$600", "600,00", "1,20,000", "1000000000"]) {
    assert.match(errorsOf({ amountPaid: value }).amountPaid, /amount paid/i, value);
    assert.match(errorsOf({ totalPrice: value }).totalPrice, /total price/i, value);
  }
  for (const value of ["2026-10-21", "2024-02-29", latestPaymentDate()]) assert.equal(errorsOf({ paymentDate: value }).paymentDate, undefined, value);
  for (const value of ["21/10/2026", "2026-13-01", "2026-02-30", "2023-02-29", "yesterday", "2026-10-21T10:00"]) assert.match(errorsOf({ paymentDate: value }).paymentDate, /real payment date/i, value);
  const future = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  assert.match(errorsOf({ paymentDate: future }).paymentDate, /in the future/, "no payments from the future");
  assert.ok(latestPaymentDate(Date.parse("2026-10-23T12:00:00Z")) === "2026-10-24", "today anywhere on earth: 12:00 UTC is already the 24th at UTC+14");
  assert.ok(errorsOf({ paymentNotes: "x".repeat(1001) }).paymentNotes);
  assert.equal(errorsOf({ paymentNotes: "x".repeat(1000) }).paymentNotes, undefined);
  for (const key of PAYMENT_KEYS) assert.equal(validateAll({ ...validAnswers(), [key]: undefined }).ok, false, `${key} must be present as a string, even when empty`);
  assert.equal(validateAll({ ...validAnswers(), amountPaid: 600 }).ok, false, "a number is not accepted: the form sends strings");
});

test("normalizeAnswers strips separators from amounts and trims the payment details; withDefaults fills in the keys older rows lack", () => {
  const a = normalizeAnswers(validAnswers({ currency: " EUR ", totalPrice: " 1,200.50 ", paymentPlan: " split ", amountPaid: "1 200", paymentDate: " 2026-10-01 ", paymentNotes: "  note  " }));
  assert.deepEqual([a.currency, a.totalPrice, a.paymentPlan, a.amountPaid, a.paymentDate, a.paymentNotes], ["EUR", "1200.50", "split", "1200", "2026-10-01", "note"]);
  const result = validateAll(validAnswers({ amountPaid: "1,200.50" }));
  assert.ok(result.ok && result.answers.amountPaid === "1200.50", "the stored amount has no separators");
  const old = { firstName: "Old", lastName: "Row", program: "VSL", paymentChannel: "wise", respondentRole: "player", playerEmail: "old@example.com", guardianEmail: "", phoneCountry: "us", whatsappNational: "202 555 0147", consent: true };
  const filled = withDefaults(old);
  assert.deepEqual(Object.keys(filled).sort(), Object.keys(emptyAnswers()).sort());
  assert.equal(filled.firstName, "Old");
  for (const key of PAYMENT_KEYS) assert.equal(filled[key as keyof typeof filled], "", key);
  assert.equal(filled.parentName, "", "a row from before plan 0027 has no parent name");
  const groups = reviewGroups(old);
  assert.deepEqual(groups.map(group => group.title), ["Player", "Program and payment", "Payment details"]);
  assert.deepEqual(groups[2].rows.map(row => row.value), ["", "", "", "", "", ""], "the review page shows the payment rows as not given");
  const rows = reviewGroups(validAnswers({ currency: "EUR", totalPrice: "1200", paymentPlan: "custom", amountPaid: "300", paymentDate: "2026-10-01", paymentNotes: "n" }))[2].rows;
  assert.deepEqual(rows.map(row => row.value), ["Custom", "EUR", "EUR 1200", "EUR 300", "2026-10-01", "n"], "amounts are shown with the currency and the plan by its label");
});

test("the schema is strict: removed fields are unknown fields", () => {
  assert.equal(validateAll({ ...validAnswers(), extra: "x" }).ok, false);
  for (const removed of ["accuracy", "birthDate", "receipt", "photo", "clubs", "highlights"]) assert.equal(validateAll({ ...validAnswers(), [removed]: "x" }).ok, false, removed);
  assert.equal(validateAll("nope").ok, false);
  assert.equal(validateAll(null).ok, false);
  const result = validateAll(validAnswers({ firstName: "", playerEmail: "x" }));
  assert.ok(!result.ok && result.errors.firstName && result.errors.playerEmail);
});

test("normalizeAnswers trims, lower-cases emails, and drops the parent name and email for a player", () => {
  const a = normalizeAnswers(validAnswers({ firstName: "  Test ", lastName: " Player", respondentRole: "player", guardianEmail: "x@example.com", parentName: "Pat", whatsappNational: " 202 555 0147 " }));
  assert.equal(a.firstName, "Test");
  assert.equal(a.lastName, "Player");
  assert.equal(a.guardianEmail, "");
  assert.equal(a.parentName, "", "the parent name is cleared when the respondent is the player, as the parent email is");
  assert.equal(a.whatsappNational, "202 555 0147");
  const guardian = normalizeAnswers(validAnswers({ ...GUARDIAN, parentName: "  Pat Parent  ", guardianEmail: " Parent@Example.com " }));
  assert.equal(guardian.guardianEmail, "parent@example.com");
  assert.equal(guardian.parentName, "Pat Parent");
});

test("drafts: round trip, version and shape checks, consent never restored", () => {
  const draft = JSON.stringify({ version: DRAFT_VERSION, answers: validAnswers() });
  const parsed = parseDraft(draft);
  assert.deepEqual(Object.keys(parsed ?? {}).sort(), ["answers", "version"]);
  assert.equal(parsed?.answers.firstName, "Test");
  assert.equal(parsed?.answers.program, "Single Window");
  assert.equal(parsed?.answers.paymentChannel, "wise", "the payment method is restored");
  assert.equal(parsed?.answers.consent, false);
  assert.equal(DRAFT_KEY, "fxp-onboarding-draft");
  assert.equal(parseDraft(null), undefined);
  assert.equal(parseDraft("{not json"), undefined);
  assert.equal(parseDraft(JSON.stringify({ version: 99, answers: {} })), undefined);
  assert.equal(parseDraft(JSON.stringify({ version: DRAFT_VERSION, answers: null })), undefined);
  const odd = parseDraft(JSON.stringify({ version: DRAFT_VERSION, step: 99, answers: { firstName: 5, lastName: "Kept", clubs: [{ name: "A" }], accuracy: true, paymentChannel: "paypal", surprise: "x" } }));
  assert.equal("step" in (odd ?? {}), false);
  assert.equal(odd?.answers.firstName, "", "a value of the wrong type is ignored");
  assert.equal(odd?.answers.lastName, "Kept");
  assert.equal(odd?.answers.paymentChannel, "", "a payment method that is no longer offered is dropped");
  for (const stale of ["clubs", "accuracy", "surprise"]) assert.equal(stale in (odd?.answers ?? {}), false, `${stale} from an older form is dropped`);
  // A draft saved before the payment details existed has none of their keys: it loads with them blank, under the same version.
  const { currency, totalPrice, paymentPlan, amountPaid, paymentDate, paymentNotes, ...before } = validAnswers();
  void [currency, totalPrice, paymentPlan, amountPaid, paymentDate, paymentNotes];
  const older = parseDraft(JSON.stringify({ version: DRAFT_VERSION, answers: before }));
  assert.equal(older?.answers.firstName, "Test");
  for (const key of PAYMENT_KEYS) assert.equal(older?.answers[key as keyof typeof older.answers], "", `${key} is blank in an older draft`);
  // Same for the parent name (plan 0027): a guardian draft saved before it loads with it blank.
  const { parentName, ...beforeParent } = validAnswers(GUARDIAN);
  void parentName;
  const noParent = parseDraft(JSON.stringify({ version: DRAFT_VERSION, answers: beforeParent }));
  assert.equal(noParent?.answers.parentName, "", "a draft without a parent name loads with it blank");
  assert.equal(noParent?.answers.guardianEmail, "parent@example.com", "and keeps the parent email");
  const choices = parseDraft(JSON.stringify({ version: DRAFT_VERSION, answers: { ...validAnswers(), paymentPlan: "weekly", currency: "Bitcoin", amountPaid: "600", paymentDate: "2026-10-01" } }));
  assert.equal(choices?.answers.paymentPlan, "", "a plan that is not offered is dropped");
  assert.equal(choices?.answers.currency, "", "and so is an unknown currency");
  assert.equal(choices?.answers.amountPaid, "600", "typed values are restored as they were");
  assert.equal(choices?.answers.paymentDate, "2026-10-01");
});

test("approval contact: only the names, the WhatsApp number and the parent email go out, with the tag kept out of the body", () => {
  const fields = [{ id: "f1", name: "Parent Email" }, { id: "f2", name: "Program" }, { id: "f3", name: "Payment Method" }, { id: "f5", name: "Unrelated" }];
  const built = buildContact(validAnswers(GUARDIAN), fields);
  assert.deepEqual(built.contact, { firstName: "Test", lastName: "Player", email: "Test.Player@Example.com", phone: "+12025550147", customFields: [{ id: "f1", field_value: "parent@example.com" }] });
  assert.equal("tags" in built.contact, false, "GHL replaces the whole tag list when tags are sent here");
  assert.equal("source" in built.contact, false, "no source value any more");
  assert.equal(APPROVAL_TAG, "pro_pathway", "approval adds the tag that puts the player in the Onboarding tab");
  assert.deepEqual(Object.keys(ONBOARDING_FIELD_LABELS), ["guardianEmail"], "the parent email is the only custom field approval writes");
  assert.deepEqual(ONBOARDING_FIELD_LABELS.guardianEmail, ["Parent Email", "Guardian Email", "Guardian's Email"]);
  for (const name of ["Parent Email", "Guardian Email", "Guardian's Email"]) assert.deepEqual(buildContact(validAnswers(GUARDIAN), [{ id: "g", name }]).contact.customFields, [{ id: "g", field_value: "parent@example.com" }], name);
});

test("approval contact: Parent Name is never sent, even when the location has fields labelled for it", () => {
  const fields = [{ id: "pn", name: "Parent Name" }, { id: "gn", name: "Guardian Name" }, { id: "ge", name: "Parent Email" }];
  const built = buildContact(validAnswers(GUARDIAN), fields);
  assert.deepEqual(built.contact.customFields, [{ id: "ge", field_value: "parent@example.com" }]);
  assert.equal(JSON.stringify(built.contact).includes("Pat Parent"), false, "the parent name appears nowhere in the body");
  assert.equal("parentName" in ONBOARDING_FIELD_LABELS, false, "there is no Parent Name mapping");
});

test("approval contact: none of the removed answers reach GHL, even when the location has fields with their labels", () => {
  const fields = [{ id: "p", name: "Program" }, { id: "pm", name: "Payment Method" }, { id: "r", name: "Form Completed By" }, { id: "c", name: "Main Currency" }, { id: "pp", name: "Payment Plan" }, { id: "a", name: "FXP Last Payment Amount" }, { id: "d", name: "FXP Last Payment Date" }, { id: "n", name: "FXP Payment Note" }, { id: "ge", name: "Parent Email" }];
  const built = buildContact(validAnswers({ ...GUARDIAN, program: "VSL", paymentChannel: "wise", currency: "GBP", totalPrice: "900", paymentPlan: "split", amountPaid: "450", paymentDate: "2026-09-30", paymentNotes: "Second half in November." }), fields);
  assert.deepEqual(built.contact.customFields, [{ id: "ge", field_value: "parent@example.com" }]);
  assert.doesNotMatch(JSON.stringify(built.contact), /VSL|Wise|GBP|900|450|2026-09-30|Second half|Guardian|Single Window|Pat Parent/);
});

test("approval contact: a player submission sends no parent fields, even when the stored answers still hold a guardian email", () => {
  const fields = [{ id: "ge", name: "Parent Email" }];
  const leftover = buildContact(validAnswers({ respondentRole: "player", parentName: "Pat Parent", guardianEmail: "parent@example.com" }), fields);
  assert.equal("customFields" in leftover.contact, false, "no custom fields at all for a player");
  assert.equal(JSON.stringify(leftover.contact).includes("parent@example.com"), false);
  assert.equal(JSON.stringify(leftover.contact).includes("Pat Parent"), false);
});

test("approval contact: a parent email that is not a valid address is not sent, and a location without the field gets none", () => {
  assert.equal("customFields" in buildContact(validAnswers({ ...GUARDIAN, guardianEmail: "not-an-address" }), [{ id: "ge", name: "Parent Email" }]).contact, false);
  const none = buildContact(validAnswers(GUARDIAN), [{ id: "p", name: "Program" }]);
  assert.equal("customFields" in none.contact, false, "the address stays in D1: the location has no Parent Email field");
  assert.equal(parentEmailField([{ id: "p", name: "Program" }]), undefined);
  assert.equal(parentEmailField([{ id: "g", name: "Guardian's Email" }])?.id, "g");
  assert.equal(none.contact.email, "Test.Player@Example.com", "the player's contact is still written");
});

test("approval contact: a guardian-email match keeps the contact's own name and email, and sends the phone and parent email", () => {
  const fields = [{ id: "ge", name: "Parent Email" }];
  const answers = validAnswers(GUARDIAN);
  const guardian = buildContact(answers, fields, { matchedBy: "guardian" });
  assert.deepEqual(Object.keys(guardian.contact).sort(), ["customFields", "phone"], "no first name, last name or email");
  assert.deepEqual(guardian.contact.customFields, [{ id: "ge", field_value: "parent@example.com" }], "the parent email is still written");
  const player = buildContact(answers, fields, { matchedBy: "player" });
  assert.deepEqual([player.contact.firstName, player.contact.lastName, player.contact.email], ["Test", "Player", "Test.Player@Example.com"], "a player match updates the name and email");
  const none = buildContact(answers, fields, { matchedBy: "none" });
  assert.equal(none.contact.email, "Test.Player@Example.com", "a new contact is created with the player email");
  const retry = buildContact(answers, fields, { withFields: false, matchedBy: "guardian" });
  assert.deepEqual(Object.keys(retry.contact).sort(), ["phone"], "the retry without fields keeps the guardian rule and sends only the phone");
});

test("approval contact: a legacy row (no parent name, no payment details) builds and sends only what it has", () => {
  const legacyRow: Partial<OnboardingAnswers> = { ...validAnswers() };
  for (const key of [...PAYMENT_KEYS, "parentName"]) delete legacyRow[key as keyof OnboardingAnswers];
  const built = buildContact(legacyRow, [{ id: "ge", name: "Parent Email" }]);
  assert.deepEqual(built.contact, { firstName: "Test", lastName: "Player", email: "Test.Player@Example.com", phone: "+12025550147" });
});

test("approval contact: the parent name and email are the only guardian details reviewed; the review page keeps the parent name", () => {
  const groups = reviewGroups(validAnswers(GUARDIAN));
  assert.deepEqual(groups.find(group => group.title === "Guardian details")?.rows, [{ label: "Parent name", value: "Pat Parent" }, { label: "Parent email", value: "parent@example.com" }]);
  assert.equal(reviewGroups(validAnswers()).some(group => group.title === "Guardian details"), false);
});

test("receipt rules: 10 MB, PDF PNG JPEG WebP, name and declared type must agree", () => {
  assert.equal(MAX_RECEIPT_BYTES, 10 * 1024 * 1024);
  assert.ok(MAX_REQUEST_BYTES > MAX_RECEIPT_BYTES && MAX_REQUEST_BYTES - MAX_RECEIPT_BYTES <= 128 * 1024, "request cap = receipt cap + small overhead");
  assert.equal(RECEIPT_ACCEPT, "application/pdf,image/png,image/jpeg,image/webp");
  assert.equal(RECEIPT_HELP, "Submitting a receipt starts a review. The payment still needs to be confirmed.");
  const ok = (name: string, type: string, size = 100) => checkReceiptMeta({ name, type, size });
  assert.deepEqual(ok("a.pdf", "application/pdf"), { ok: true, kind: "pdf" });
  assert.deepEqual(ok("A.PNG", "IMAGE/PNG"), { ok: true, kind: "png" }, "case does not matter");
  assert.deepEqual(ok("a.jpg", "image/jpeg"), { ok: true, kind: "jpeg" });
  assert.deepEqual(ok("a.jpeg", "image/jpeg"), { ok: true, kind: "jpeg" });
  assert.deepEqual(ok("a.webp", "image/webp"), { ok: true, kind: "webp" });
  assert.deepEqual(ok("a.png", "image/png", MAX_RECEIPT_BYTES), { ok: true, kind: "png" });
  assert.deepEqual(ok("a.png", "image/png", MAX_RECEIPT_BYTES + 1), { ok: false, status: 413, message: "Choose a file up to 10 MB." });
  assert.equal(ok("a.png", "image/png", 0).ok, false);
  for (const [name, type] of [["a.gif", "image/gif"], ["a.svg", "image/svg+xml"], ["a.docx", "application/msword"], ["a.png", "image/jpeg"], ["a.pdf", "image/png"], ["a.png", ""], ["png", "image/png"], ["a.png.exe", "image/png"], ["a.jfif", "image/jpeg"]]) {
    const result = ok(name, type);
    assert.ok(!result.ok && result.status === 415, `${name} ${type}`);
  }
});

test("receipt signatures: the first bytes must show the type the name and declared type claim", () => {
  const head = (bytes: readonly number[]) => Uint8Array.from([...bytes, 0, 0, 0, 0]);
  assert.equal(sniffReceipt(head(SIGNATURES.pdf)), "pdf");
  assert.equal(sniffReceipt(head(SIGNATURES.png)), "png");
  assert.equal(sniffReceipt(head(SIGNATURES.jpeg)), "jpeg");
  assert.equal(sniffReceipt(head(SIGNATURES.webp)), "webp");
  assert.equal(sniffReceipt(head([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x41, 0x56, 0x45])), undefined, "RIFF WAVE is not WebP");
  assert.equal(sniffReceipt(head([0x47, 0x49, 0x46, 0x38])), undefined, "GIF");
  assert.equal(sniffReceipt(new Uint8Array()), undefined);
  assert.equal(sniffReceipt(head([0x25, 0x50, 0x44])), undefined, "a truncated signature");
  const file = { name: "slip.png", type: "image/png", size: 100 };
  assert.deepEqual(checkReceipt(file, head(SIGNATURES.png)), { ok: true, kind: "png" });
  const mismatch = checkReceipt(file, head(SIGNATURES.pdf));
  assert.ok(!mismatch.ok && mismatch.status === 415 && /content does not match/.test(mismatch.message));
  assert.ok(!checkReceipt({ ...file, size: MAX_RECEIPT_BYTES + 1 }, head(SIGNATURES.png)).ok);
});

test("stored file names are cleaned and sizes are shown in KB or MB", () => {
  assert.equal(cleanFileName("C:\\Users\\jane\\slip.png"), "slip.png");
  assert.equal(cleanFileName("../../etc/passwd.png"), "passwd.png");
  assert.equal(cleanFileName("a\u0000b\nc.png"), "abc.png");
  assert.equal(cleanFileName(""), "receipt");
  assert.equal(cleanFileName("x".repeat(300) + ".png").length, 120);
  assert.equal(formatBytes(100), "1 KB");
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(1.5 * 1024 * 1024), "1.5 MB");
});
