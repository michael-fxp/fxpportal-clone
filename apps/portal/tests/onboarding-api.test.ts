import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";
import { MAX_RECEIPT_BYTES, MAX_REQUEST_BYTES } from "../src/lib/onboarding";
import { resetFieldCache } from "../src/server/ghl";
import { RATE_LIMIT, handleOnboarding, verifyTurnstile, withinRateLimit } from "../src/server/onboarding";
import type { OnboardingDeps } from "../src/server/onboarding";
import { SIGNATURES, receiptFile, validAnswers } from "./onboarding-fixtures";

const ORIGIN = "https://portal.test", URL_ = `${ORIGIN}/api/onboarding`, GHL = "https://services.leadconnectorhq.com";
const customFields = [{ id: "f_prog", name: "Program" }, { id: "f_role", name: "Form Completed By" }, { id: "f_pay", name: "Payment Method" }];

async function setup() {
  const proxy = await getPlatformProxy<{ DB: D1Database; PORTAL_FILES: R2Bucket }>({ configPath: resolve("wrangler.jsonc"), persist: false });
  const database = proxy.env.DB;
  for (const filename of (await readdir(resolve("migrations"))).filter(name => name.endsWith(".sql")).sort()) {
    const sql = await readFile(resolve("migrations", filename), "utf8");
    await database.batch(sql.replace(/--[^\n]*/g, "").split(";").map(s => s.trim()).filter(Boolean).map(s => database.prepare(s)));
  }
  return { proxy, database, files: proxy.env.PORTAL_FILES };
}

type Call = { method: string; path: string; body?: Record<string, unknown> & { customFields?: unknown[]; body?: string } };
/** Mocked GHL: records calls; `fail` can answer any call with an error status. No request leaves the process. */
function mockGhl(fail: (call: Call) => number | undefined = () => undefined, fields: readonly { id: string; name: string }[] = customFields) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const call: Call = { method: init?.method ?? "GET", path: String(input).replace(GHL, ""), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const status = fail(call);
    if (status) return new Response("upstream secret details", { status });
    if (call.path.startsWith("/locations/")) return Response.json({ customFields: fields });
    if (call.path === "/contacts/upsert") return Response.json({ new: true, contact: { id: "c1" } });
    return Response.json({});
  }) as unknown as typeof fetch;
  return { calls, ghl: async () => ({ token: "t0k3n", locationId: "loc", contactType: "customer", fetchImpl }) };
}
const writes = (calls: Call[]) => calls.filter(call => call.method !== "GET").map(call => `${call.method} ${call.path}`);

type Parts = { answers?: unknown; answersRaw?: string; fields?: Record<string, string>; receipt?: File | null; extraParts?: Record<string, string | File> };
/**
 * A multipart submission as the browser sends it: answers (a JSON string), website, optional turnstileToken and the receipt (a small PNG unless `receipt`
 * says otherwise; null leaves it out). `lengthOverride` replaces the declared content-length. `rawBody` replaces the encoded body (the headers stay).
 */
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
/** A request whose body is not multipart at all, or whose content type is changed. */
async function postRaw(body: string, headers: Record<string, string>) {
  return new Request(URL_, { method: "POST", body, headers: { "content-length": String(new TextEncoder().encode(body).byteLength), origin: ORIGIN, host: "portal.test", ...headers } });
}

function deps(database: D1Database, files: R2Bucket | undefined, extra: Partial<OnboardingDeps> = {}) {
  const ghl = mockGhl();
  const base: OnboardingDeps = { database, files, ghl: ghl.ghl, turnstileSecret: undefined, production: false, newId: () => "11111111-2222-3333-4444-555555555555" };
  return { ghl, deps: { ...base, ...extra } as OnboardingDeps };
}
const storedKeys = async (files: R2Bucket) => (await files.list({ prefix: "submissions/" })).objects.map(object => object.key);
const count = async (database: D1Database) => (await database.prepare("SELECT COUNT(*) n FROM onboarding_submissions").first<{ n: number }>())!.n;

const quiet = async <T>(run: () => Promise<T>) => { const original = console.error; console.error = () => undefined; try { return await run(); } finally { console.error = original; } };

test("success: stores the receipt, upserts the contact, tags it, notes it and writes one D1 row listing the file", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { deps: d, ghl } = deps(database, files);
    const response = await handleOnboarding(await post({ receipt: receiptFile({ name: "Jane's Receipt (March).PNG", size: 2048 }) }), d);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, reference: "FXP-11111111" });
    assert.deepEqual(writes(ghl.calls), ["POST /contacts/upsert", "POST /contacts/c1/tags", "POST /contacts/c1/notes"]);
    const upsert = ghl.calls.find(call => call.path === "/contacts/upsert")!.body!;
    assert.equal(upsert.email, "test.player@example.com");
    assert.equal(upsert.firstName, "Test");
    assert.equal(upsert.phone, "+12025550147");
    assert.equal(upsert.locationId, "loc");
    assert.equal("tags" in upsert, false, "tags are added separately so existing tags are kept");
    assert.deepEqual(upsert.customFields, [{ id: "f_prog", field_value: "Single Window" }, { id: "f_pay", field_value: "Wise" }, { id: "f_role", field_value: "Player" }]);
    assert.deepEqual(ghl.calls.find(call => call.path.endsWith("/tags"))!.body, { tags: ["onboarding_submitted"] });
    const note = ghl.calls.find(call => call.path.endsWith("/notes"))!.body!.body ?? "";
    assert.doesNotMatch(note, /Payment method/, "the channel went to its custom field, so the note does not repeat it");
    assert.match(note, /^Receipt received \(PNG, 2 KB\)$/m);
    assert.doesNotMatch(JSON.stringify(ghl.calls), /https?:|submissions\/|Jane/, "GHL gets no file link, key or file name");
    const row = await database.prepare("SELECT * FROM onboarding_submissions").first<Record<string, string>>();
    assert.equal(row?.id, "11111111-2222-3333-4444-555555555555");
    assert.equal(row?.ghl_contact_id, "c1");
    assert.equal(row?.player_email, "test.player@example.com");
    assert.equal(row?.guardian_email, null);
    const keys = await storedKeys(files);
    assert.equal(keys.length, 1);
    assert.match(keys[0], /^submissions\/11111111-2222-3333-4444-555555555555\/[0-9a-f]{32}\.png$/, "private key: submission folder, random name, no original file name");
    assert.deepEqual(JSON.parse(row!.files_json), [{ key: keys[0], name: "Jane's Receipt (March).PNG", size: 2048, type: "image/png" }]);
    const object = await files.get(keys[0]);
    assert.equal(object?.size, 2048, "the stored object is the uploaded file");
    assert.equal(object?.httpMetadata?.contentType, "image/png");
    assert.equal(new Uint8Array(await object!.arrayBuffer())[1], 0x50, "PNG signature stored");
    const answersStored = JSON.parse(row!.answers_json);
    assert.equal(answersStored.firstName, "Test");
    assert.equal(answersStored.program, "Single Window");
    assert.equal(answersStored.paymentChannel, "wise", "D1 keeps the channel value");
    assert.deepEqual(Object.keys(answersStored).sort(), ["consent", "firstName", "guardianEmail", "lastName", "paymentChannel", "phoneCountry", "playerEmail", "program", "respondentRole", "whatsappNational"]);
  } finally { await proxy.dispose(); }
});

test("without a payment custom field in GHL the channel goes into the note by label", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const ghl = mockGhl(() => undefined, [{ id: "f_prog", name: "Program" }]);
    assert.equal((await handleOnboarding(await post({ answers: validAnswers({ paymentChannel: "bank_transfer" }) }), { database, files, ghl: ghl.ghl, turnstileSecret: undefined, production: false })).status, 200);
    const upsert = ghl.calls.find(call => call.path === "/contacts/upsert")!.body!;
    assert.deepEqual((upsert.customFields as { id: string }[]).map(field => field.id), ["f_prog"]);
    assert.match(ghl.calls.find(call => call.path.endsWith("/notes"))!.body!.body ?? "", /Payment method: Bank transfer/);
    const stored = JSON.parse((await database.prepare("SELECT answers_json FROM onboarding_submissions").first<{ answers_json: string }>())!.answers_json);
    assert.equal(stored.paymentChannel, "bank_transfer");
  } finally { await proxy.dispose(); }
});

test("a guardian submission stores and sends the guardian email", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { deps: d } = deps(database, files);
    assert.equal((await handleOnboarding(await post({ answers: validAnswers({ respondentRole: "guardian", guardianEmail: "Parent@Example.com" }) }), d)).status, 200);
    const row = await database.prepare("SELECT guardian_email FROM onboarding_submissions").first<{ guardian_email: string }>();
    assert.equal(row?.guardian_email, "parent@example.com");
  } finally { await proxy.dispose(); }
});

test("400: invalid answers, unknown fields, broken or wrong-shaped answers, wrong content type, stray parts", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { deps: d, ghl } = deps(database, files);
    const invalid = await handleOnboarding(await post({ answers: validAnswers({ playerEmail: "nope", firstName: "" }) }), d);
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
    assert.equal(ghl.calls.length, 0, "GHL is never called for invalid submissions");
  } finally { await proxy.dispose(); }
});

test("receipt is required: no file part, an empty file, or a text field named receipt is 400 and nothing is stored", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { deps: d, ghl } = deps(database, files);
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
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0); assert.equal(ghl.calls.length, 0);
  } finally { await proxy.dispose(); }
});

test("receipt types: extension, declared MIME type and first bytes must agree; anything else is 415 and nothing is stored", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { deps: d, ghl } = deps(database, files);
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
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0); assert.equal(ghl.calls.length, 0, "GHL is never called for a rejected receipt");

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
      const { deps: fresh } = deps(database, files, { newId: () => `0000000${index}-2222-3333-4444-555555555555` });
      resetFieldCache();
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
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { deps: d, ghl } = deps(database, files);
    assert.equal(MAX_REQUEST_BYTES > MAX_RECEIPT_BYTES && MAX_REQUEST_BYTES < MAX_RECEIPT_BYTES + 1024 * 1024, true, "the cap is the receipt cap plus a little overhead");
    assert.equal((await handleOnboarding(await post({}, {}, MAX_REQUEST_BYTES + 1), d)).status, 413);
    // The declared length says 100 bytes but the body is larger than the cap: the real bytes are what count.
    const huge = new Uint8Array(MAX_REQUEST_BYTES + 4096).fill(0x41);
    assert.equal((await handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.1.2" }, 100, huge), d)).status, 413, "a lying content-length does not get past the cap");
    const oversize = receiptFile({ size: MAX_RECEIPT_BYTES + 1 });
    const big = await handleOnboarding(await post({ receipt: oversize }, { "cf-connecting-ip": "10.0.1.3" }), d);
    assert.equal(big.status, 413, "one byte over 10 MB");
    assert.match(((await big.json()) as { fields: Record<string, string> }).fields.receipt, /up to 10 MB/);
    const missing = await post(); missing.headers.delete("content-length");
    assert.equal((await handleOnboarding(missing, d)).status, 411);
    assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0);
    assert.equal(ghl.calls.length, 0);
    // Exactly 10 MB is allowed.
    resetFieldCache();
    const exact = await handleOnboarding(await post({ receipt: receiptFile({ size: MAX_RECEIPT_BYTES }) }, { "cf-connecting-ip": "10.0.1.4" }), d);
    assert.equal(exact.status, 200, "a receipt of exactly 10 MB fits under the request cap");
  } finally { await proxy.dispose(); }
});

test("429 after the per-IP limit, counted per IP and per hour", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { deps: d } = deps(database, files);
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
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const seen: string[] = [];
    const turnstile = (success: boolean) => (async (input: string, init?: RequestInit) => { seen.push(`${input} ${String(init?.body)}`); return Response.json({ success }); }) as unknown as typeof fetch;
    let { deps: d, ghl } = deps(database, files, { turnstileSecret: "secret", fetchImpl: turnstile(false) });
    assert.equal((await handleOnboarding(await post({ fields: { turnstileToken: "bad" } }, { "cf-connecting-ip": "10.0.2.1" }), d)).status, 403);
    assert.equal((await handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.2.2" }), d)).status, 403, "no token");
    assert.equal((await handleOnboarding(await post({ extraParts: { turnstileToken: receiptFile() } }, { "cf-connecting-ip": "10.0.2.6" }), d)).status, 403, "a token that is a file, not text");
    assert.match(seen[0], /secret=secret&response=bad&remoteip=10.0.2.1/);
    assert.equal(ghl.calls.length, 0); assert.equal(await count(database), 0); assert.equal((await storedKeys(files)).length, 0, "no receipt is stored before Turnstile passes");
    ({ deps: d, ghl } = deps(database, files, { turnstileSecret: "secret", fetchImpl: turnstile(true) }));
    assert.equal((await handleOnboarding(await post({ fields: { turnstileToken: "good" } }, { "cf-connecting-ip": "10.0.2.3" }), d)).status, 200);
    assert.equal(await count(database), 1);
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    assert.equal(await verifyTurnstile("s", "t", undefined, down), false, "an unreachable verifier counts as failed");
    assert.equal(await verifyTurnstile("s", "", undefined, turnstile(true)), false);
    ({ deps: d, ghl } = deps(database, files, { turnstileSecret: undefined, production: true }));
    const closed = await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.2.4" }), d));
    assert.equal(closed.status, 503, "fails closed in production");
    assert.equal(ghl.calls.length, 0);
    await database.prepare("DELETE FROM onboarding_submissions").run();
    for (const key of await storedKeys(files)) await files.delete(key);
    ({ deps: d } = deps(database, files, { turnstileSecret: undefined, production: false }));
    assert.equal((await handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.2.5" }), d)).status, 200, "allowed in development");
  } finally { await proxy.dispose(); }
});

test("honeypot: a filled hidden field looks like success but stores and sends nothing", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { deps: d, ghl } = deps(database, files);
    const response = await handleOnboarding(await post({ fields: { website: "https://spam.example" } }), d);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, reference: "FXP-00000000" });
    assert.equal(ghl.calls.length, 0); assert.equal(await count(database), 0);
    assert.equal((await storedKeys(files)).length, 0, "the receipt is not stored");
    const bare = await handleOnboarding(await post({ receipt: null, fields: { website: "x" } }, { "cf-connecting-ip": "10.0.8.1" }), d);
    assert.equal(bare.status, 200, "a bot that sent no file gets the same answer");
  } finally { await proxy.dispose(); }
});

test("cross-origin requests are refused", async () => {
  const { proxy, database, files } = await setup();
  try {
    const { deps: d, ghl } = deps(database, files);
    assert.equal((await handleOnboarding(await post({}, { origin: "https://evil.test" }), d)).status, 403);
    const request = await post(); request.headers.delete("origin");
    assert.equal((await handleOnboarding(request, d)).status, 403);
    assert.equal(ghl.calls.length, 0);
    assert.equal((await storedKeys(files)).length, 0);
  } finally { await proxy.dispose(); }
});

test("a GHL failure deletes the stored receipt and leaves no D1 row, and the client only sees a generic message", async () => {
  const { proxy, database, files } = await setup();
  const logs: string[] = [], original = console.error;
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  try {
    for (const failing of [(call: Call) => (call.path === "/contacts/upsert" ? 401 : undefined), (call: Call) => (call.path.endsWith("/tags") ? 403 : undefined)]) {
      resetFieldCache();
      const ghl = mockGhl(failing);
      const uploads: string[] = [], put = files.put.bind(files);
      const spy = Object.assign(Object.create(files), { put: async (key: string, ...rest: Parameters<R2Bucket["put"]> extends [string, ...infer R] ? R : never) => { uploads.push(key); return put(key, ...rest); } }) as R2Bucket;
      const response = await handleOnboarding(await post({ receipt: receiptFile({ name: "Jane-Private-Slip.png" }) }, { "cf-connecting-ip": `10.0.3.${logs.length + 1}` }), { database, files: spy, ghl: ghl.ghl, turnstileSecret: undefined, production: false });
      assert.equal(response.status, 502);
      assert.equal(uploads.length, 1, "the file was stored before GHL was called");
      assert.equal((await storedKeys(files)).length, 0, "and deleted again when GHL failed");
      const text = await response.text();
      assert.doesNotMatch(text, /upstream|secret|t0k3n|401|403/);
      assert.equal(await count(database), 0, "no partial row");
    }
    const all = logs.join("\n");
    assert.doesNotMatch(all, /example\.com|Test|Player|t0k3n|Jane|Slip|submissions\//, "no answers, personal data, file names, storage keys or token in logs");
    assert.match(all, /onboarding_failed/);
  } finally { console.error = original; await proxy.dispose(); }
});

test("GHL unconfigured gives a generic 503 and writes nothing", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const { GhlError } = await import("../src/server/ghl");
    const response = await quiet(async () => handleOnboarding(await post(), { database, files, ghl: async () => { throw new GhlError("Player data is not configured.", 503); }, turnstileSecret: undefined, production: false }));
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /configured|Player data/);
    assert.equal(await count(database), 0);
    assert.equal((await storedKeys(files)).length, 0);
  } finally { await proxy.dispose(); }
});

test("storage failure: nothing is sent to GHL and no row is written; storage unconfigured is a generic 503", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const broken = Object.assign(Object.create(files), { put: async () => { throw new Error("r2 down"); } }) as R2Bucket;
    const { deps: d, ghl } = deps(database, broken);
    const response = await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.9.1" }), d));
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /r2|down/i);
    assert.equal(ghl.calls.length, 0); assert.equal(await count(database), 0);
    const { deps: none, ghl: untouched } = deps(database, undefined);
    assert.equal((await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.9.2" }), none))).status, 503);
    assert.equal(untouched.calls.length, 0); assert.equal(await count(database), 0);
  } finally { await proxy.dispose(); }
});

test("a custom field GHL refuses does not lose the application: retried with every answer in the note", async () => {
  const { proxy, database, files } = await setup(); resetFieldCache();
  try {
    const ghl = mockGhl(call => (call.path === "/contacts/upsert" && call.body?.customFields?.length ? 422 : undefined));
    const response = await quiet(async () => handleOnboarding(await post(), { database, files, ghl: ghl.ghl, turnstileSecret: undefined, production: false }));
    assert.equal(response.status, 200);
    const upserts = ghl.calls.filter(call => call.path === "/contacts/upsert");
    assert.equal(upserts.length, 2);
    assert.deepEqual(upserts[1].body!.customFields, []);
    assert.match(ghl.calls.find(call => call.path.endsWith("/notes"))!.body!.body ?? "", /Receipt received \(PNG, 1 KB\)[\s\S]*Program: Single Window[\s\S]*Payment method: Wise/);
    assert.equal(await count(database), 1);
    assert.equal((await storedKeys(files)).length, 1, "the receipt stays");
  } finally { await proxy.dispose(); }
});

test("a failed note does not fail the submission; a database failure after GHL succeeded returns a generic 500", async () => {
  const { proxy, database, files } = await setup();
  try {
    resetFieldCache();
    let ghl = mockGhl(call => (call.path.endsWith("/notes") ? 500 : undefined));
    assert.equal((await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.4.1" }), { database, files, ghl: ghl.ghl, turnstileSecret: undefined, production: false }))).status, 200);
    assert.equal(await count(database), 1);
    assert.equal((await storedKeys(files)).length, 1, "a failed note keeps the receipt");
    await database.prepare("DELETE FROM onboarding_submissions").run();
    for (const key of await storedKeys(files)) await files.delete(key);

    // A duplicate submission id makes the D1 insert fail after GHL succeeded: no second row.
    resetFieldCache();
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json) VALUES ('dup','x@example.com','c0','{}','[]')").run();
    ghl = mockGhl();
    const response = await quiet(async () => handleOnboarding(await post({}, { "cf-connecting-ip": "10.0.4.3" }), { database, files, ghl: ghl.ghl, turnstileSecret: undefined, production: false, newId: () => "dup" }));
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /UNIQUE|constraint|dup/);
    assert.equal(await count(database), 1);
    assert.equal((await storedKeys(files)).length, 0, "the receipt is deleted when the row could not be written");
  } finally { await proxy.dispose(); }
});

test("migration 0007 is additive and creates the submissions table with its indexes", async () => {
  const { proxy, database } = await setup();
  try {
    const sql = await readFile(resolve("migrations/0007_onboarding_submissions.sql"), "utf8");
    assert.doesNotMatch(sql.replace(/--[^\n]*/g, ""), /\b(DROP|ALTER|DELETE|UPDATE)\b/i);
    const names = (await database.prepare("SELECT name FROM sqlite_master WHERE tbl_name='onboarding_submissions'").all<{ name: string }>()).results.map(row => row.name);
    assert.ok(names.includes("onboarding_submissions") && names.includes("idx_onboarding_submissions_email") && names.includes("idx_onboarding_submissions_created"));
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json) VALUES ('a','p@example.com','c1','{}','[]')").run();
    const row = await database.prepare("SELECT status, created_at FROM onboarding_submissions WHERE id='a'").first<{ status: string; created_at: string }>();
    assert.equal(row?.status, "received");
    assert.ok(row?.created_at);
    await assert.rejects(database.prepare("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json) VALUES ('a','p@example.com','c1','{}','[]')").run(), "ids are unique");
    await assert.rejects(database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json) VALUES ('b','p@example.com','{}','[]')").run(), "a contact id is required");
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
