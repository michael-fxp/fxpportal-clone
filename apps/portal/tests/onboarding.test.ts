import assert from "node:assert/strict";
import test from "node:test";
import * as onboarding from "../src/lib/onboarding";
import { DRAFT_KEY, DRAFT_VERSION, FORM_SECTION, MAX_RECEIPT_BYTES, MAX_REQUEST_BYTES, PAYMENT_CHANNELS, PAYMENT_CHANNEL_VALUES, PROGRAMS, RECEIPT_ACCEPT, RECEIPT_HELP, checkReceipt, checkReceiptMeta, cleanFileName, emptyAnswers, formatBytes, normalizeAnswers, onboardingSchema, parseDraft, sniffReceipt, validateAll, whatsappNumber } from "../src/lib/onboarding";
import { APPROVAL_TAG, ONBOARDING_FIELD_LABELS, buildContact } from "../src/server/onboarding-ghl";
import { SIGNATURES, validAnswers } from "./onboarding-fixtures";

/** Field errors for the fixture with `patch` applied (empty when the whole form is valid). */
const errorsOf = (patch: Parameters<typeof validAnswers>[0]): Record<string, string> => { const result = validateAll(validAnswers(patch)); return result.ok ? {} : result.errors; };

test("the answers are the first step only: payment method, contact details and consent (the receipt is a file, not an answer)", () => {
  assert.deepEqual(Object.keys(onboardingSchema.shape).sort(), ["consent", "firstName", "guardianEmail", "lastName", "paymentChannel", "phoneCountry", "playerEmail", "program", "respondentRole", "whatsappNational"]);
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
  assert.equal(errors.respondentRole, undefined, "the role defaults to player");
});

test("guardian email is required and checked only when the respondent is the guardian", () => {
  assert.match(errorsOf({ respondentRole: "guardian", guardianEmail: "" }).guardianEmail, /guardian/i);
  assert.match(errorsOf({ respondentRole: "guardian", guardianEmail: "nope" }).guardianEmail, /valid guardian/i);
  assert.equal(errorsOf({ respondentRole: "guardian", guardianEmail: "parent@example.com" }).guardianEmail, undefined);
  assert.match(errorsOf({ respondentRole: "player", guardianEmail: "nope" }).guardianEmail, /valid guardian/i, "a typed guardian email must still be valid");
  assert.equal(errorsOf({ respondentRole: "player", guardianEmail: "" }).guardianEmail, undefined);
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

test("the schema is strict: removed fields are unknown fields", () => {
  assert.equal(validateAll({ ...validAnswers(), extra: "x" }).ok, false);
  for (const removed of ["accuracy", "birthDate", "receipt", "photo", "clubs", "highlights"]) assert.equal(validateAll({ ...validAnswers(), [removed]: "x" }).ok, false, removed);
  assert.equal(validateAll("nope").ok, false);
  assert.equal(validateAll(null).ok, false);
  const result = validateAll(validAnswers({ firstName: "", playerEmail: "x" }));
  assert.ok(!result.ok && result.errors.firstName && result.errors.playerEmail);
});

test("normalizeAnswers trims, lower-cases emails and drops a guardian email for a player", () => {
  const a = normalizeAnswers(validAnswers({ firstName: "  Test ", lastName: " Player", respondentRole: "player", guardianEmail: "x@example.com", whatsappNational: " 202 555 0147 " }));
  assert.equal(a.firstName, "Test");
  assert.equal(a.lastName, "Player");
  assert.equal(a.guardianEmail, "");
  assert.equal(a.whatsappNational, "202 555 0147");
  assert.equal(normalizeAnswers(validAnswers({ respondentRole: "guardian", guardianEmail: " Parent@Example.com " })).guardianEmail, "parent@example.com");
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
});

test("approval contact: matching fields by label, the rest in the note, no tags, no empty values", () => {
  const fields = [{ id: "f1", name: "Program" }, { id: "f2", name: "Guardian Email" }, { id: "f3", name: "Payment Method" }, { id: "f5", name: "Unrelated" }, { id: "f6", name: "Payment Status" }];
  const built = buildContact(validAnswers({ respondentRole: "guardian", guardianEmail: "parent@example.com" }), fields, { reference: "FXP-1" });
  assert.deepEqual(built.contact.customFields, [{ id: "f1", field_value: "Single Window" }, { id: "f3", field_value: "Wise" }, { id: "f2", field_value: "parent@example.com" }], "the channel goes by its label; Payment Status is a different field and is never used");
  assert.deepEqual(built.unmapped, ["Form completed by"]);
  assert.deepEqual(Object.keys(ONBOARDING_FIELD_LABELS), ["program", "paymentChannel", "respondentRole", "guardianEmail"]);
  assert.equal("tags" in built.contact, false, "GHL replaces the whole tag list when tags are sent here");
  assert.equal(APPROVAL_TAG, "pro_pathway", "approval adds the tag that puts the player in the Onboarding tab");
  assert.equal(built.contact.firstName, "Test");
  assert.equal(built.contact.lastName, "Player");
  assert.equal(built.contact.email, "Test.Player@Example.com", "buildContact trusts validated, normalised input");
  assert.equal(built.contact.phone, "+12025550147");
  assert.deepEqual(Object.keys(built.contact).sort(), ["customFields", "email", "firstName", "lastName", "phone", "source"], "no date of birth or country any more");
  assert.match(built.note, /^Onboarding form FXP-1 approved in the portal/);
  assert.match(built.note, /Form completed by: Guardian/);
  assert.doesNotMatch(built.note, /Program:|Guardian email:|Payment method:/, "mapped answers are not repeated in the note");
  assert.doesNotMatch(built.note, /receipt|file|photo|CV/i);
});

test("approval contact: the payment channel field is matched by any of the candidate labels", () => {
  for (const name of ["Payment Channel", "Payment Method", "Payment Provider", "payment_method"]) {
    const built = buildContact(validAnswers({ paymentChannel: "bank_transfer" }), [{ id: "p1", name }], { reference: "FXP-4" });
    assert.deepEqual(built.contact.customFields, [{ id: "p1", field_value: "Bank transfer" }], name);
  }
  assert.deepEqual(buildContact(validAnswers(), [{ id: "s", name: "Payment Status" }, { id: "n", name: "Payment Notes" }], { reference: "FXP-5" }).contact.customFields, []);
});

test("approval contact tolerates a location with no matching custom fields, and skips empty answers", () => {
  const built = buildContact(validAnswers(), [], { reference: "FXP-2" });
  assert.deepEqual(built.contact.customFields, []);
  assert.match(built.note, /Program: Single Window/);
  assert.match(built.note, /Payment method: Wise/, "without a matching field the channel goes into the note by label");
  assert.match(built.note, /Form completed by: Player/);
  assert.doesNotMatch(built.note, /Guardian email/, "an empty guardian email is not sent anywhere");
  const forced = buildContact(validAnswers(), [{ id: "f1", name: "Program" }], { reference: "FXP-3", withFields: false });
  assert.deepEqual(forced.contact.customFields, []);
  assert.match(forced.note, /Program: Single Window/);
});

test("receipt rules: 10 MB, PDF PNG JPEG WebP, name and declared type must agree", () => {
  assert.equal(MAX_RECEIPT_BYTES, 10 * 1024 * 1024);
  assert.ok(MAX_REQUEST_BYTES > MAX_RECEIPT_BYTES && MAX_REQUEST_BYTES - MAX_RECEIPT_BYTES <= 128 * 1024, "request cap = receipt cap + small overhead");
  assert.equal(RECEIPT_ACCEPT, "application/pdf,image/png,image/jpeg,image/webp");
  assert.equal(RECEIPT_HELP, "Submitting a receipt starts a review. Your payment still needs to be confirmed.");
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

test("approval note: says a receipt was received (type and size) and never carries a file link or key", () => {
  const built = buildContact(validAnswers(), [], { reference: "FXP-6", receipt: { kind: "pdf", size: 1536 * 1024 } });
  assert.match(built.note, /^Receipt received \(PDF, 1\.5 MB\)$/m);
  assert.doesNotMatch(built.note, /https?:|submissions\//);
  assert.equal(JSON.stringify(built.contact).includes("Receipt"), false, "the receipt is not a contact field");
  assert.match(buildContact(validAnswers(), [], { reference: "FXP-7", receipt: { kind: "jpeg", size: 800 } }).note, /Receipt received \(JPEG, 1 KB\)/);
});
