import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { MAX_REQUEST_BYTES } from "../src/lib/onboarding";
import { RATE_LIMIT, withinRateLimit } from "../src/server/onboarding";
import type { OnboardingActor, OnboardingDeps } from "../src/server/onboarding";
import { openPortalDb } from "./portal-db";
import { receiptFile, validAnswers, verifiedOnboarding as handleOnboarding } from "./onboarding-fixtures";

const ORIGIN = "https://portal.test", URL_ = `${ORIGIN}/api/onboarding`;
const FIXED_ID = "11111111-2222-3333-4444-555555555555";

/** Builds a multipart submission as the browser sends it. `lengthOverride` and `rawBody` exist to test the cap. */
type Parts = { answers?: unknown; answersRaw?: string; fields?: Record<string, string>; extraParts?: Record<string, string | File> };
async function post(parts: Parts = {}, headers: Record<string, string> = {}, lengthOverride?: number, rawBody?: Uint8Array) {
  const form = new FormData();
  form.set("answers", parts.answersRaw ?? JSON.stringify(parts.answers ?? validAnswers()));
  for (const [name, value] of Object.entries(parts.fields ?? {})) form.set(name, value);
  for (const [name, value] of Object.entries(parts.extraParts ?? {})) form.set(name, value);
  const encoded = new Response(form);
  const contentType = encoded.headers.get("content-type")!;
  const body = rawBody ?? new Uint8Array(await encoded.arrayBuffer());
  return new Request(URL_, { method: "POST", body, headers: { "content-type": contentType, "content-length": String(lengthOverride ?? body.byteLength), origin: ORIGIN, host: "portal.test", ...headers } });
}
async function postRaw(body: string, headers: Record<string, string>) {
  return new Request(URL_, { method: "POST", body, headers: { "content-length": String(new TextEncoder().encode(body).byteLength), origin: ORIGIN, host: "portal.test", ...headers } });
}

const ADMIN: OnboardingActor = { id: "admin-1", email: "admin@example.com", role: "admin", status: "active", mustChangePassword: false };
/** Options for the handler. The caller is a signed-in admin unless a test says otherwise. */
function deps(database: D1Database, extra: Partial<OnboardingDeps> = {}): OnboardingDeps {
  return { database, session: async () => ADMIN, newId: () => FIXED_ID, ...extra };
}
const storedKeys = async (files: R2Bucket) => (await files.list({ prefix: "submissions/" })).objects.map(object => object.key);
const count = async (database: D1Database) => (await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions").first<{ n: number }>())!.n;
const quiet = async <T>(run: () => Promise<T>) => { const original = console.error; console.error = () => undefined; try { return await run(); } finally { console.error = original; } };

/**
 * Replaces the global fetch for the length of `run`. Any request is recorded and answered with an error, so a test can assert that a
 * submission never calls out (GHL or anything else).
 */
async function withoutNetwork<T>(run: () => Promise<T>) {
  const calls: string[] = [], original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => { calls.push(String(input instanceof Request ? input.url : input)); return new Response("blocked", { status: 599 }); }) as typeof fetch;
  try { return { result: await run(), calls }; } finally { globalThis.fetch = original; }
}

test("success: writes one awaiting_payment row with no file, returns the reference and the id, and makes no request to GHL or anywhere else", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const request = await post({}, { "cf-connecting-ip": "10.9.0.1" });
    const { result: response, calls } = await withoutNetwork(() => handleOnboarding(request, deps(database)));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, reference: "FXP-11111111", id: FIXED_ID });
    assert.deepEqual(calls, [], "no outbound request on submit: GHL is only called when a player is approved");
    const row = await database.prepare("SELECT * FROM onboarding_submissions").first<Record<string, string | number | null>>();
    assert.equal(row?.id, FIXED_ID);
    assert.equal(row?.status, "awaiting_payment", "The registration is saved, the receipt is still to come (plan 0067)");
    assert.equal(row?.files_json, "[]", "no file: the player uploads their own receipt from the payment link");
    assert.equal(row?.ghl_contact_id, null, "no GHL contact ID until approval");
    assert.equal(row?.version, 1);
    assert.equal(row?.player_email, "test.player@example.com");
    assert.equal(row?.guardian_email, null);
    assert.equal(row?.submitted_at, row?.created_at, "the submitted date is the time of the submission");
    assert.equal(row?.decided_at, null);
    assert.equal(row?.reviewed_by_user_id, null);
    assert.equal(row?.submitted_by_user_id, "admin-1", "the submitting admin is recorded");
    assert.equal(row?.submitted_by_email, "admin@example.com");
    assert.equal((await storedKeys(files)).length, 0, "nothing is stored in the private bucket");
    const answers = JSON.parse(String(row?.answers_json));
    assert.equal(answers.firstName, "Test");
    assert.equal("paymentChannel" in answers, false, "no payment method is stored (plan 0067)");
    assert.deepEqual(Object.keys(answers).sort(), ["amountPaid", "consent", "currency", "firstName", "guardianEmail", "lastName", "parentName", "paymentDate", "paymentNotes", "paymentPlan", "phoneCountry", "playerEmail", "program", "respondentRole", "totalPrice", "whatsappNational"]);
    assert.equal((await database.prepare("SELECT COUNT(*) n FROM payment_links").first<{ n: number }>())?.n, 0, "saving sends no link by itself: that is the sender's button");
  } finally { await proxy.dispose(); }
});

test("a guardian submission stores the parent name in answers_json and the guardian email in its own column", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const response = await handleOnboarding(await post({ answers: validAnswers({ respondentRole: "guardian", parentName: "  Pat Parent ", guardianEmail: "Parent@Example.com" }) }, { "cf-connecting-ip": "10.9.0.2" }), deps(database));
    assert.equal(response.status, 200);
    const row = await database.prepare("SELECT guardian_email, answers_json FROM onboarding_submissions").first<{ guardian_email: string; answers_json: string }>();
    assert.equal(row?.guardian_email, "parent@example.com");
    assert.equal(JSON.parse(row!.answers_json).parentName, "Pat Parent", "trimmed, and kept with the answers (no migration)");
  } finally { await proxy.dispose(); }
});

test("400: invalid answers, unknown fields, broken or wrong-shaped answers, wrong content type, stray parts", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database);
    const invalid = await handleOnboarding(await post({ answers: validAnswers({ playerEmail: "nope", firstName: "" }) }, { "cf-connecting-ip": "10.0.0.0" }), d);
    assert.equal(invalid.status, 400);
    const body = await invalid.json() as { error: string; fields: Record<string, string> };
    assert.ok(body.fields.playerEmail && body.fields.firstName);
    assert.doesNotMatch(JSON.stringify(body), /nope/, "answers are not echoed");
    const bad = (answers: unknown, ip: string) => post({ answers }, { "cf-connecting-ip": ip }).then(request => handleOnboarding(request, d)).then(response => response.status);
    assert.equal(await bad(validAnswers({ respondentRole: "guardian", guardianEmail: "", parentName: "Pat Parent" }), "10.0.0.1"), 400, "guardian email is required for a guardian");
    assert.equal(await bad(validAnswers({ respondentRole: "guardian", guardianEmail: "parent@example.com", parentName: "" }), "10.0.0.17"), 400, "parent name is required for a guardian");
    assert.equal(await bad(validAnswers({ whatsappNational: "123" }), "10.0.0.2"), 400, "phone");
    assert.equal(await bad(validAnswers({ program: "Free" }), "10.0.0.3"), 400, "program");
    assert.equal(await bad(validAnswers({ consent: false }), "10.0.0.4"), 400, "consent");
    assert.equal(await bad({ ...validAnswers(), paymentChannel: "wise" }, "10.0.0.5"), 400, "a payment method is no longer an answer (plan 0067)");
    assert.equal(await bad({ ...validAnswers(), receipt: "x" }, "10.0.0.12"), 400, "the receipt is a file part, not an answer");
    assert.equal(await bad({ ...validAnswers(), birthDate: "2006-04-02" }, "10.0.0.6"), 400, "a removed field is an unknown field");
    const status = async (parts: Parts, ip: string) => (await handleOnboarding(await post(parts, { "cf-connecting-ip": ip }), d)).status;
    assert.equal(await status({ answersRaw: "{}" }, "10.0.0.7"), 400, "no answers");
    assert.equal(await status({ answersRaw: "{broken" }, "10.0.0.8"), 400);
    assert.equal(await status({ answersRaw: "[]" }, "10.0.0.9"), 400);
    assert.equal(await status({ answersRaw: JSON.stringify({ x: "y".repeat(20_000) }) }, "10.0.0.13"), 400, "answers over their own cap");
    assert.equal(await status({ extraParts: { notes: "hello" } }, "10.0.0.14"), 400, "an unknown form part");
    assert.equal(await status({ extraParts: { answers: "{}" } }, "10.0.0.15"), 400, "answers sent as a file part is not the form");
    const json = await postRaw(JSON.stringify({ answers: validAnswers() }), { "content-type": "application/json", "cf-connecting-ip": "10.0.0.10" });
    assert.equal((await handleOnboarding(json, d)).status, 400, "JSON is no longer accepted");
    const garbled = await postRaw("not multipart at all", { "content-type": "multipart/form-data; boundary=x", "cf-connecting-ip": "10.0.0.16" });
    assert.equal((await handleOnboarding(garbled, d)).status, 400, "a broken multipart body");
    assert.equal(await count(database), 0);
    assert.equal((await storedKeys(files)).length, 0);
  } finally { await proxy.dispose(); }
});

test("the form takes no receipt: a file part named receipt is a stray part (400) and nothing is saved; the form needs none", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database);
    const withFile = await handleOnboarding(await post({ extraParts: { receipt: receiptFile() } }, { "cf-connecting-ip": "10.0.5.1" }), d);
    assert.equal(withFile.status, 400, "the player uploads the receipt, not the person filling in the form");
    const withText = await handleOnboarding(await post({ extraParts: { receipt: "just text" } }, { "cf-connecting-ip": "10.0.5.2" }), d);
    assert.equal(withText.status, 400);
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0);
    const none = await handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.5.3" }), d);
    assert.equal(none.status, 200, "valid answers alone are enough");
    assert.doesNotMatch(JSON.stringify(await none.json()), /receipt/i, "no receipt field or message");
  } finally { await proxy.dispose(); }
});

test("413: declared body too large and a body larger than it declared; 411 without a length", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database);
    assert.equal(MAX_REQUEST_BYTES <= 128 * 1024, true, "the cap is small: the form carries no file");
    assert.equal((await handleOnboarding(await post({}, {}, MAX_REQUEST_BYTES + 1), d)).status, 413);
    // The declared length says 100 bytes but the body is larger than the cap: the real bytes are what count.
    const huge = new Uint8Array(MAX_REQUEST_BYTES + 4096).fill(0x41);
    assert.equal((await handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.1.2" }, 100, huge), d)).status, 413, "a lying content-length does not get past the cap");
    const missing = await post(); missing.headers.delete("content-length");
    assert.equal((await handleOnboarding(missing, d)).status, 411);
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0);
  } finally { await proxy.dispose(); }
});

test("429 after the per-admin limit, counted per admin and per hour", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const d = deps(database);
    const send = async (id = "admin-1") => (await handleOnboarding(await post({ answersRaw: "{broken" }), { ...d, session: async () => ({ ...ADMIN, id }) })).status;
    for (let attempt = 0; attempt < RATE_LIMIT; attempt++) assert.equal(await send(), 400);
    const limited = await handleOnboarding(await post({ answersRaw: "{broken" }), d);
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get("retry-after"));
    assert.equal(await send("admin-2"), 400, "another admin is unaffected");
    const now = Date.now();
    for (let attempt = 0; attempt < RATE_LIMIT; attempt++) assert.equal(await withinRateLimit(database, "admin-9", now), true);
    assert.equal(await withinRateLimit(database, "admin-9", now), false);
    assert.equal(await withinRateLimit(database, "admin-9", now + 3600_000), true, "a new hour starts a new count");
  } finally { await proxy.dispose(); }
});

test("only a signed-in admin who has changed the default password may submit: everything else is refused before anything is read or stored", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const attempt = async (session: OnboardingDeps["session"]) => {
      const request = await post(); let read = false;
      const watched = new Proxy(request, { get(target, key) { if (key === "body") read = true; const value = Reflect.get(target, key, target); return typeof value === "function" ? value.bind(target) : value; } });
      const response = await handleOnboarding(watched, deps(database, { session }));
      return { status: response.status, read };
    };
    assert.deepEqual(await attempt(async () => null), { status: 401, read: false }, "signed out");
    assert.deepEqual(await attempt(async () => ({ ...ADMIN, status: "invited" })), { status: 401, read: false }, "an invited account is not active");
    assert.deepEqual(await attempt(async () => ({ ...ADMIN, status: "disabled" })), { status: 401, read: false }, "a disabled account");
    assert.deepEqual(await attempt(async () => ({ ...ADMIN, role: "staff" })), { status: 403, read: false }, "staff, even with a hub");
    assert.deepEqual(await attempt(async () => ({ ...ADMIN, mustChangePassword: true })), { status: 403, read: false }, "an admin who has not changed the default password");
    assert.equal((await quiet(() => attempt(async () => { throw new Error("db down"); }))).status, 500, "a session lookup failure refuses the request");
    assert.equal(await count(database), 0);
    assert.equal((await handleOnboarding(await post(), deps(database))).status, 200, "the same request from an admin is accepted");
  } finally { await proxy.dispose(); }
});

test("closers may onboard like admins (plan 0026): the closer is the recorded submitter; a closer on the default password, or not active, is refused", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const closer: OnboardingActor = { id: "closer-1", email: "closer@example.com", role: "closer", status: "active", mustChangePassword: false };
    assert.equal((await handleOnboarding(await post(), deps(database, { session: async () => closer }))).status, 200, "a closer is accepted");
    assert.equal((await database.prepare("SELECT submitted_by_user_id FROM onboarding_submissions").first<{ submitted_by_user_id: string }>())?.submitted_by_user_id, "closer-1");
    assert.equal((await handleOnboarding(await post(), deps(database, { session: async () => ({ ...closer, mustChangePassword: true }) }))).status, 403, "a closer who has not changed the default password");
    assert.equal((await handleOnboarding(await post(), deps(database, { session: async () => ({ ...closer, status: "invited" }) }))).status, 401, "an invited closer");
    assert.equal(await count(database), 1, "only the accepted submission is stored");
  } finally { await proxy.dispose(); }
});

test("the old public parts are not accepted: a Turnstile token or honeypot field is a stray part (400)", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const d = deps(database);
    assert.equal((await handleOnboarding(await post({ fields: { turnstileToken: "x" } }), d)).status, 400);
    assert.equal((await handleOnboarding(await post({ fields: { website: "" } }), d)).status, 400);
    assert.equal(await count(database), 0);
  } finally { await proxy.dispose(); }
});

test("cross-origin requests are refused and store nothing", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database);
    assert.equal((await handleOnboarding(await post({}, { origin: "https://evil.test" }), d)).status, 403);
    const request = await post(); request.headers.delete("origin");
    assert.equal((await handleOnboarding(request, d)).status, 403);
    assert.equal((await storedKeys(files)).length, 0);
    assert.equal(await count(database), 0);
  } finally { await proxy.dispose(); }
});

test("a failed D1 write leaves no row and returns a generic 500", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    // A row with the same ID makes the insert fail.
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES (?,?,?,?,'pending_review')").bind(FIXED_ID, "x@example.com", "{}", "[]").run();
    const response = await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.4.3" }), deps(database)));
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /UNIQUE|constraint|dup/);
    assert.equal(await count(database), 1, "only the existing row");
  } finally { await proxy.dispose(); }
});

test("wrangler config binds the private PORTAL_FILES bucket in the default, staging and production blocks", async () => {
  const text = (await readFile(resolve("wrangler.jsonc"), "utf8")).replace(/^\s*\/\/.*$/gm, "");
  type Bucket = { binding: string; bucket_name: string };
  const config = JSON.parse(text.replace(/,(\s*[}\]])/g, "$1")) as { r2_buckets?: Bucket[]; env: Record<string, { r2_buckets?: Bucket[] }> };
  assert.deepEqual(config.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files" }], "default (local development and tests)");
  assert.deepEqual(config.env.staging.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files-staging" }]);
  assert.deepEqual(config.env.production.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files-production" }]);
  const types = await readFile(resolve("src/cloudflare.d.ts"), "utf8");
  assert.match(types, /PORTAL_FILES: R2Bucket;/);
  const workflow = await readFile(resolve("../../.github/workflows/deploy-production.yml"), "utf8");
  assert.match(workflow, /portal-files[\s\S]*must already exist/, "the deploy workflow says the bucket has to exist first");
});

test("paid in full on the form (issue #84): saved as Pending Approval and the approvers are told at once; a part payment still waits for its receipt", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const notices: { submissionId: string; closer: string }[] = [];
    const notifier: OnboardingDeps["notifier"] = async notice => { notices.push({ submissionId: notice.submissionId, closer: notice.closer }); };
    const full = validAnswers({ playerEmail: "full@example.com", currency: "USD", totalPrice: "1200", amountPaid: "1200", paymentPlan: "full", paymentDate: "2026-11-12" });
    assert.equal((await handleOnboarding(await post({ answers: full }, { "cf-connecting-ip": "10.9.0.2" }), deps(database, { notifier, newId: () => "full-1" }))).status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='full-1'").first<{ status: string }>())?.status, "pending_review", "no payment link or receipt step");
    assert.deepEqual(notices, [{ submissionId: "full-1", closer: "admin@example.com" }], "the approvers are emailed once");

    const part = validAnswers({ playerEmail: "part@example.com", currency: "USD", totalPrice: "1200", amountPaid: "500", paymentPlan: "full", paymentDate: "2026-11-12" });
    assert.equal((await handleOnboarding(await post({ answers: part }, { "cf-connecting-ip": "10.9.0.3" }), deps(database, { notifier, newId: () => "part-1" }))).status, 200);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='part-1'").first<{ status: string }>())?.status, "awaiting_payment", "a balance left keeps the payment link step");
    assert.equal(notices.length, 1, "no email until the receipt");
  } finally { await proxy.dispose(); }
});
