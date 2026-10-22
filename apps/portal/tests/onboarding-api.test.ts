import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { MAX_RECEIPT_BYTES, MAX_REQUEST_BYTES } from "../src/lib/onboarding";
import { RATE_LIMIT, handleOnboarding, verifyTurnstile, withinRateLimit } from "../src/server/onboarding";
import type { OnboardingDeps } from "../src/server/onboarding";
import { openPortalDb } from "./portal-db";
import { SIGNATURES, receiptFile, validAnswers } from "./onboarding-fixtures";

const ORIGIN = "https://portal.test", URL_ = `${ORIGIN}/api/onboarding`;
const FIXED_ID = "11111111-2222-3333-4444-555555555555";

/** Builds a multipart submission as the browser sends it. `lengthOverride` and `rawBody` exist to test the cap. */
type Parts = { answers?: unknown; answersRaw?: string; fields?: Record<string, string>; receipt?: File | null; extraParts?: Record<string, string | File> };
async function post(parts: Parts = {}, headers: Record<string, string> = {}, lengthOverride?: number, rawBody?: Uint8Array) {
  const form = new FormData();
  form.set("answers", parts.answersRaw ?? JSON.stringify(parts.answers ?? validAnswers()));
  form.set("website", "");
  for (const [name, value] of Object.entries(parts.fields ?? {})) form.set(name, value);
  const receipt = parts.receipt === undefined ? receiptFile() : parts.receipt;
  if (receipt) form.set("receipt", receipt);
  for (const [name, value] of Object.entries(parts.extraParts ?? {})) form.set(name, value);
  const encoded = new Response(form);
  const contentType = encoded.headers.get("content-type")!;
  const body = rawBody ?? new Uint8Array(await encoded.arrayBuffer());
  return new Request(URL_, { method: "POST", body, headers: { "content-type": contentType, "content-length": String(lengthOverride ?? body.byteLength), origin: ORIGIN, host: "portal.test", ...headers } });
}
async function postRaw(body: string, headers: Record<string, string>) {
  return new Request(URL_, { method: "POST", body, headers: { "content-length": String(new TextEncoder().encode(body).byteLength), origin: ORIGIN, host: "portal.test", ...headers } });
}

/** Options for the handler. Turnstile is off unless a secret and a fetch stub are given. */
function deps(database: D1Database, files: R2Bucket | undefined, extra: Partial<OnboardingDeps> = {}): OnboardingDeps {
  return { database, files, turnstileSecret: undefined, production: false, newId: () => FIXED_ID, ...extra };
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

test("success: stores the receipt, writes one pending_review row listing the file, and makes no request to GHL or anywhere else", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const request = await post({}, { "cf-connecting-ip": "10.9.0.1" });
    const { result: response, calls } = await withoutNetwork(() => handleOnboarding(request, deps(database, files)));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, reference: "FXP-11111111" });
    assert.deepEqual(calls, [], "no outbound request on submit: GHL is only called when a player is approved");
    const row = await database.prepare("SELECT * FROM onboarding_submissions").first<Record<string, string | number | null>>();
    assert.equal(row?.id, FIXED_ID);
    assert.equal(row?.status, "pending_review");
    assert.equal(row?.ghl_contact_id, null, "no GHL contact ID until approval");
    assert.equal(row?.version, 1);
    assert.equal(row?.player_email, "test.player@example.com");
    assert.equal(row?.guardian_email, null);
    assert.equal(row?.submitted_at, row?.created_at, "the submitted date is the time of the submission");
    assert.equal(row?.decided_at, null);
    assert.equal(row?.reviewed_by_user_id, null);
    const keys = await storedKeys(files);
    assert.equal(keys.length, 1);
    assert.match(keys[0], /^submissions\/11111111-2222-3333-4444-555555555555\/[0-9a-f]{32}\.png$/, "private key: submission folder, random name, no original file name");
    assert.deepEqual(JSON.parse(String(row?.files_json)), [{ key: keys[0], name: "receipt.png", size: 1024, type: "image/png" }]);
    assert.equal((await files.get(keys[0]))?.httpMetadata?.contentType, "image/png");
    const answers = JSON.parse(String(row?.answers_json));
    assert.equal(answers.firstName, "Test");
    assert.equal(answers.paymentChannel, "wise");
    assert.deepEqual(Object.keys(answers).sort(), ["consent", "firstName", "guardianEmail", "lastName", "paymentChannel", "phoneCountry", "playerEmail", "program", "respondentRole", "whatsappNational"]);
  } finally { await proxy.dispose(); }
});

test("a guardian submission stores the guardian email", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const response = await handleOnboarding(await post({ answers: validAnswers({ respondentRole: "guardian", guardianEmail: "Parent@Example.com" }) }, { "cf-connecting-ip": "10.9.0.2" }), deps(database, files));
    assert.equal(response.status, 200);
    const row = await database.prepare("SELECT guardian_email FROM onboarding_submissions").first<{ guardian_email: string }>();
    assert.equal(row?.guardian_email, "parent@example.com");
  } finally { await proxy.dispose(); }
});

test("400: invalid answers, unknown fields, broken or wrong-shaped answers, wrong content type, stray parts", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database, files);
    const invalid = await handleOnboarding(await post({ answers: validAnswers({ playerEmail: "nope", firstName: "" }) }, { "cf-connecting-ip": "10.0.0.0" }), d);
    assert.equal(invalid.status, 400);
    const body = await invalid.json() as { error: string; fields: Record<string, string> };
    assert.ok(body.fields.playerEmail && body.fields.firstName);
    assert.equal(body.fields.receipt, undefined, "a valid receipt is not reported");
    assert.doesNotMatch(JSON.stringify(body), /nope/, "answers are not echoed");
    const bad = (answers: unknown, ip: string) => post({ answers }, { "cf-connecting-ip": ip }).then(request => handleOnboarding(request, d)).then(response => response.status);
    assert.equal(await bad(validAnswers({ respondentRole: "guardian", guardianEmail: "" }), "10.0.0.1"), 400, "guardian email is required for a guardian");
    assert.equal(await bad(validAnswers({ whatsappNational: "123" }), "10.0.0.2"), 400, "phone");
    assert.equal(await bad(validAnswers({ program: "Free" }), "10.0.0.3"), 400, "program");
    assert.equal(await bad(validAnswers({ consent: false }), "10.0.0.4"), 400, "consent");
    assert.equal(await bad(validAnswers({ paymentChannel: "" }), "10.0.0.5"), 400, "payment method is required");
    assert.equal(await bad(validAnswers({ paymentChannel: "paypal" }), "10.0.0.11"), 400, "unknown payment method");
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

test("receipt is required: no file part, an empty file, or a text field named receipt is 400 and nothing is stored", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database, files);
    const none = await handleOnboarding(await post({ receipt: null }, { "cf-connecting-ip": "10.0.5.1" }), d);
    assert.equal(none.status, 400);
    assert.deepEqual(await none.json(), { error: "Attach your payment receipt.", fields: { receipt: "Attach your payment receipt." } });
    const text = await handleOnboarding(await post({ receipt: null, extraParts: { receipt: "just text" } }, { "cf-connecting-ip": "10.0.5.2" }), d);
    assert.equal(text.status, 400, "a text value is not a file");
    const empty = await handleOnboarding(await post({ receipt: new File([], "receipt.png", { type: "image/png" }) }, { "cf-connecting-ip": "10.0.5.3" }), d);
    assert.equal(empty.status, 400);
    assert.match(((await empty.json()) as { fields: Record<string, string> }).fields.receipt, /not empty/);
    const both = await handleOnboarding(await post({ receipt: null, answers: validAnswers({ firstName: "" }) }, { "cf-connecting-ip": "10.0.5.4" }), d);
    const bothBody = await both.json() as { fields: Record<string, string> };
    assert.equal(both.status, 400);
    assert.ok(bothBody.fields.firstName && bothBody.fields.receipt, "every problem is reported at once");
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0);
  } finally { await proxy.dispose(); }
});

test("receipt types: extension, declared MIME type and first bytes must agree; anything else is 415 and nothing is stored", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database, files);
    let n = 0;
    const attempt = async (file: File) => handleOnboarding(await post({ receipt: file }, { "cf-connecting-ip": `10.0.6.${++n}` }), d);
    const rejected: [string, File][] = [
      ["a GIF", receiptFile({ name: "receipt.gif", type: "image/gif", head: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] })],
      ["a Word file", receiptFile({ name: "receipt.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", head: [0x50, 0x4b, 0x03, 0x04] })],
      ["an executable renamed to .png", receiptFile({ name: "receipt.png", type: "image/png", head: [0x4d, 0x5a, 0x90, 0x00] })],
      ["text renamed to .pdf", receiptFile({ name: "receipt.pdf", type: "application/pdf", head: [0x68, 0x65, 0x6c, 0x6c, 0x6f] })],
      ["a PDF renamed to .png with an image type", receiptFile({ name: "receipt.png", type: "image/png", head: SIGNATURES.pdf })],
      ["a PNG renamed to .jpg with a JPEG type", receiptFile({ name: "receipt.jpg", type: "image/jpeg", head: SIGNATURES.png })],
      ["a JPEG renamed to .webp with a WebP type", receiptFile({ name: "receipt.webp", type: "image/webp", head: SIGNATURES.jpeg })],
      ["RIFF that is not WebP", receiptFile({ name: "receipt.webp", type: "image/webp", head: [0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x41, 0x56, 0x45] })],
      ["a PNG with the wrong extension", receiptFile({ name: "receipt.pdf", type: "image/png", head: SIGNATURES.png })],
      ["a PNG with the wrong declared type", receiptFile({ name: "receipt.png", type: "application/pdf", head: SIGNATURES.png })],
      ["a PNG with no declared type", receiptFile({ name: "receipt.png", type: "", head: SIGNATURES.png })],
      ["a PNG with no extension", receiptFile({ name: "receipt", type: "image/png", head: SIGNATURES.png })],
      ["a double extension that ends in .exe", receiptFile({ name: "receipt.png.exe", type: "image/png", head: SIGNATURES.png })],
    ];
    for (const [label, file] of rejected) {
      const response = await attempt(file);
      assert.equal(response.status, 415, label);
      const body = await response.json() as { error: string; fields: Record<string, string> };
      assert.ok(body.fields.receipt, label);
      assert.doesNotMatch(JSON.stringify(body), /receipt\.(png|pdf|gif|docx|jpg|webp)/, "the file name is not echoed");
    }
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0);

    const accepted: [File, string, string][] = [
      [receiptFile({ name: "slip.pdf", type: "application/pdf", head: SIGNATURES.pdf }), "pdf", "application/pdf"],
      [receiptFile({ name: "slip.PNG", type: "image/png", head: SIGNATURES.png }), "png", "image/png"],
      [receiptFile({ name: "slip.jpg", type: "image/jpeg", head: SIGNATURES.jpeg }), "jpg", "image/jpeg"],
      [receiptFile({ name: "slip.jpeg", type: "image/jpeg", head: SIGNATURES.jpeg }), "jpg", "image/jpeg"],
      [receiptFile({ name: "slip.webp", type: "image/webp", head: SIGNATURES.webp }), "webp", "image/webp"],
    ];
    for (const [index, [file, ext, type]] of accepted.entries()) {
      await database.prepare("DELETE FROM onboarding_submissions").run();
      for (const key of await storedKeys(files)) await files.delete(key);
      const fresh = deps(database, files, { newId: () => `0000000${index}-2222-3333-4444-555555555555` });
      assert.equal((await handleOnboarding(await post({ receipt: file }, { "cf-connecting-ip": `10.0.7.${index}` }), fresh)).status, 200, file.name);
      const keys = await storedKeys(files);
      assert.equal(keys.length, 1);
      assert.match(keys[0], new RegExp(`\\.${ext}$`), file.name);
      const row = await database.prepare("SELECT files_json FROM onboarding_submissions").first<{ files_json: string }>();
      assert.equal(JSON.parse(row!.files_json)[0].type, type);
    }
  } finally { await proxy.dispose(); }
});

test("413: declared body too large, a body larger than it declared, a receipt over 10 MB; 411 without a length", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database, files);
    assert.equal(MAX_REQUEST_BYTES > MAX_RECEIPT_BYTES && MAX_REQUEST_BYTES < MAX_RECEIPT_BYTES + 1024 * 1024, true, "the cap is the receipt cap plus a little overhead");
    assert.equal((await handleOnboarding(await post({}, {}, MAX_REQUEST_BYTES + 1), d)).status, 413);
    // The declared length says 100 bytes but the body is larger than the cap: the real bytes are what count.
    const huge = new Uint8Array(MAX_REQUEST_BYTES + 4096).fill(0x41);
    assert.equal((await handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.1.2" }, 100, huge), d)).status, 413, "a lying content-length does not get past the cap");
    const big = await handleOnboarding(await post({ receipt: receiptFile({ size: MAX_RECEIPT_BYTES + 1 }) }, { "cf-connecting-ip": "10.0.1.3" }), d);
    assert.equal(big.status, 413, "one byte over 10 MB");
    assert.match(((await big.json()) as { fields: Record<string, string> }).fields.receipt, /up to 10 MB/);
    const missing = await post(); missing.headers.delete("content-length");
    assert.equal((await handleOnboarding(missing, d)).status, 411);
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0);
    const exact = await handleOnboarding(await post({ receipt: receiptFile({ size: MAX_RECEIPT_BYTES }) }, { "cf-connecting-ip": "10.0.1.4" }), d);
    assert.equal(exact.status, 200, "a receipt of exactly 10 MB fits under the request cap");
  } finally { await proxy.dispose(); }
});

test("429 after the per-IP limit, counted per IP and per hour", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database, files);
    const send = async (ip: string) => (await handleOnboarding(await post({ answersRaw: "{broken" }, { "cf-connecting-ip": ip }), d)).status;
    for (let attempt = 0; attempt < RATE_LIMIT; attempt++) assert.equal(await send("203.0.113.9"), 400);
    const limited = await handleOnboarding(await post({ answersRaw: "{broken" }, { "cf-connecting-ip": "203.0.113.9" }), d);
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get("retry-after"));
    assert.equal(await send("203.0.113.10"), 400, "another IP is unaffected");
    const now = Date.now();
    for (let attempt = 0; attempt < RATE_LIMIT; attempt++) assert.equal(await withinRateLimit(database, "198.51.100.1", now), true);
    assert.equal(await withinRateLimit(database, "198.51.100.1", now), false);
    assert.equal(await withinRateLimit(database, "198.51.100.1", now + 3600_000), true, "a new hour starts a new count");
  } finally { await proxy.dispose(); }
});

test("403 when Turnstile fails or is missing; passes when it verifies; unconfigured: closed in production, open in development", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const seen: string[] = [];
    const turnstile = (success: boolean) => (async (input: string, init?: RequestInit) => { seen.push(`${input} ${String(init?.body)}`); return Response.json({ success }); }) as unknown as typeof fetch;
    let d = deps(database, files, { turnstileSecret: "secret", fetchImpl: turnstile(false) });
    assert.equal((await handleOnboarding(await post({ fields: { turnstileToken: "bad" } }, { "cf-connecting-ip": "10.0.2.1" }), d)).status, 403);
    assert.equal((await handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.2.2" }), d)).status, 403, "no token");
    assert.equal((await handleOnboarding(await post({ extraParts: { turnstileToken: receiptFile() } }, { "cf-connecting-ip": "10.0.2.6" }), d)).status, 403, "a token that is a file, not text");
    assert.match(seen[0], /secret=secret&response=bad&remoteip=10.0.2.1/);
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0, "no receipt is stored before Turnstile passes");
    d = deps(database, files, { turnstileSecret: "secret", fetchImpl: turnstile(true) });
    assert.equal((await handleOnboarding(await post({ fields: { turnstileToken: "good" } }, { "cf-connecting-ip": "10.0.2.3" }), d)).status, 200);
    assert.equal(await count(database), 1);
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    assert.equal(await verifyTurnstile("s", "t", undefined, down), false, "an unreachable verifier counts as failed");
    assert.equal(await verifyTurnstile("s", "", undefined, turnstile(true)), false);
    d = deps(database, files, { turnstileSecret: undefined, production: true });
    assert.equal((await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.2.4" }), d))).status, 503, "fails closed in production");
    await database.prepare("DELETE FROM onboarding_submissions").run();
    for (const key of await storedKeys(files)) await files.delete(key);
    d = deps(database, files, { turnstileSecret: undefined, production: false });
    assert.equal((await handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.2.5" }), d)).status, 200, "allowed in development");
  } finally { await proxy.dispose(); }
});

test("honeypot: a filled hidden field looks like success but stores nothing", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database, files);
    const filled = await handleOnboarding(await post({ fields: { website: "https://spam.example" } }, { "cf-connecting-ip": "10.0.8.3" }), d);
    assert.equal(filled.status, 200);
    assert.deepEqual(await filled.json(), { ok: true, reference: "FXP-00000000" });
    assert.equal(await count(database), 0);
    assert.equal((await storedKeys(files)).length, 0, "the receipt is not stored");
    const bare = await handleOnboarding(await post({ receipt: null, fields: { website: "x" } }, { "cf-connecting-ip": "10.0.8.1" }), d);
    assert.equal(bare.status, 200, "a bot that sent no file gets the same answer");
  } finally { await proxy.dispose(); }
});

test("cross-origin requests are refused and store nothing", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const d = deps(database, files);
    assert.equal((await handleOnboarding(await post({}, { origin: "https://evil.test" }), d)).status, 403);
    const request = await post(); request.headers.delete("origin");
    assert.equal((await handleOnboarding(request, d)).status, 403);
    assert.equal((await storedKeys(files)).length, 0);
    assert.equal(await count(database), 0);
  } finally { await proxy.dispose(); }
});

test("a failed D1 write deletes the stored receipt, leaves no row and returns a generic 500", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    // A row with the same ID makes the insert fail after the file was stored.
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status) VALUES (?,?,?,?,'pending_review')").bind(FIXED_ID, "x@example.com", "{}", "[]").run();
    const uploads: string[] = [], put = files.put.bind(files);
    const spy = Object.assign(Object.create(files), { put: async (key: string, ...rest: Parameters<R2Bucket["put"]> extends [string, ...infer R] ? R : never) => { uploads.push(key); return put(key, ...rest); } }) as R2Bucket;
    const response = await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.4.3" }), deps(database, spy)));
    assert.equal(response.status, 500);
    assert.equal(uploads.length, 1, "the file was stored first");
    assert.equal((await storedKeys(files)).length, 0, "and deleted again");
    assert.doesNotMatch(await response.text(), /UNIQUE|constraint|dup/);
    assert.equal(await count(database), 1, "only the existing row");
  } finally { await proxy.dispose(); }
});

test("storage failure: no row is written; storage unconfigured is a generic 503", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const broken = Object.assign(Object.create(files), { put: async () => { throw new Error("r2 down"); } }) as R2Bucket;
    const response = await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.9.1" }), deps(database, broken)));
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /r2|down/i);
    assert.equal(await count(database), 0);
    assert.equal((await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.9.2" }), deps(database, undefined)))).status, 503);
    assert.equal(await count(database), 0);
  } finally { await proxy.dispose(); }
});

test("wrangler config binds the private PORTAL_FILES bucket in the default, staging and production blocks", async () => {
  const text = (await readFile(resolve("wrangler.jsonc"), "utf8")).replace(/^\s*\/\/.*$/gm, "");
  type Bucket = { binding: string; bucket_name: string };
  const config = JSON.parse(text.replace(/,(\s*[}\]])/g, "$1")) as { r2_buckets?: Bucket[]; env: Record<string, { r2_buckets?: Bucket[] }> };
  assert.deepEqual(config.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files" }], "default (local development and tests)");
  assert.deepEqual(config.env.staging.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files-staging" }]);
  assert.deepEqual(config.env.production.r2_buckets, [{ binding: "PORTAL_FILES", bucket_name: "portal-files" }]);
  const types = await readFile(resolve("src/cloudflare.d.ts"), "utf8");
  assert.match(types, /PORTAL_FILES: R2Bucket;/);
  const workflow = await readFile(resolve("../../.github/workflows/deploy-portal.yml"), "utf8");
  assert.match(workflow, /portal-files[\s\S]*must already exist/, "the deploy workflow says the bucket has to exist first");
});
