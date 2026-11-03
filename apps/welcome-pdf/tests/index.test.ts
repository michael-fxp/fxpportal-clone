import assert from "node:assert/strict";
import test from "node:test";
import { KEY_PATTERN, newKey, publicUrl } from "../src/generate";
import worker from "../src/index";
import type { Env } from "../src/types";

const GOOD = { portalUrl: "https://portal.example/login", playerEmail: "ana.player@example.com", contact: "help@fut.example / +1 555 0100" };
const BASE = "https://files.example";

type Put = { key: string; bytes: Uint8Array; options: R2PutOptions | undefined };
function bucket(fail = false) {
  const puts: Put[] = [];
  const files = { put: async (key: string, value: Uint8Array, options?: R2PutOptions) => { if (fail) throw new Error("r2 down for ana.player@example.com"); puts.push({ key, bytes: value, options }); return null; } } as unknown as R2Bucket;
  return { puts, files };
}
const env = (files: R2Bucket, ...base: [string | undefined] | []): Env => ({ WELCOME_FILES: files, PUBLIC_BASE_URL: base.length ? base[0] : BASE });
const call = (environment: Env, body: unknown, init: RequestInit & { path?: string } = {}) => worker.fetch(new Request(`https://welcome-pdf.internal${init.path ?? "/generate"}`, {
  method: init.method ?? "POST", headers: { "content-type": "application/json", ...(init.headers as Record<string, string> | undefined) }, body: init.method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
}), environment);
function logs() {
  const lines: string[] = [], log = console.log, error = console.error;
  console.log = (...args: unknown[]) => { lines.push(args.join(" ")); }; console.error = (...args: unknown[]) => { lines.push(args.join(" ")); };
  return { lines, restore: () => { console.log = log; console.error = error; } };
}

test("POST /generate stores a PDF under welcome/<32 hex>/FUTXPERFORM-Welcome-Guide.pdf with a PDF content type and answers the public URL", async () => {
  const { puts, files } = bucket(), quiet = logs();
  let response: Response;
  try { response = await call(env(files), GOOD); } finally { quiet.restore(); }
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { url } = await response.json() as { url: string };
  assert.equal(puts.length, 1);
  assert.match(puts[0].key, KEY_PATTERN);
  assert.equal(url, `${BASE}/${puts[0].key}`, "the public base plus the key");
  assert.equal(new TextDecoder().decode(puts[0].bytes.slice(0, 5)), "%PDF-");
  assert.deepEqual(puts[0].options?.httpMetadata, { contentType: "application/pdf", contentDisposition: 'inline; filename="FUTXPERFORM-Welcome-Guide.pdf"', cacheControl: "public, max-age=3600" });
});

test("every call gets its own random key; a trailing slash or a path on the base address is handled; http, credentials and an empty base give no link", async () => {
  const keys = new Set(Array.from({ length: 50 }, newKey));
  assert.equal(keys.size, 50);
  for (const key of keys) assert.match(key, KEY_PATTERN);
  assert.equal(publicUrl("https://files.example/", "k"), "https://files.example/k");
  assert.equal(publicUrl("https://files.example/pdfs/", "k"), "https://files.example/pdfs/k");
  assert.equal(publicUrl("https://pub-123.r2.dev", "welcome/a"), "https://pub-123.r2.dev/welcome/a");
  for (const base of [undefined, "", "   ", "http://files.example", "https://u:p@files.example", "files.example", "https://files.example/?x=1"]) assert.equal(publicUrl(base, "k"), undefined, String(base));
});

test("an invalid request is a 400 and stores nothing; so is a body that is not JSON, the wrong content type or too big", async () => {
  const { puts, files } = bucket(), quiet = logs();
  try {
    for (const body of [{ ...GOOD, portalUrl: "http://portal.example" }, { ...GOOD, playerEmail: "nope" }, { ...GOOD, contact: "" }, { ...GOOD, extra: 1 }, { ...GOOD, contact: "中文" }, "not json", "[]"]) {
      const response = await call(env(files), body);
      assert.equal(response.status, 400, JSON.stringify(body).slice(0, 60));
      assert.deepEqual(await response.json(), { error: "Invalid request." }, "no detail about what was wrong");
    }
    assert.equal((await call(env(files), "x", { headers: { "content-type": "text/plain" } })).status, 400);
    assert.equal((await call(env(files), { ...GOOD, contact: "a".repeat(5000) })).status, 400, "a body over 4 KB");
    assert.equal((await call(env(files), GOOD, { headers: { "content-length": "99999" } })).status, 413);
  } finally { quiet.restore(); }
  assert.equal(puts.length, 0);
});

test("without a public address (or without the bucket) nothing is made: 500, the event name in the log, and nothing stored", async () => {
  const { puts, files } = bucket(), quiet = logs();
  try {
    for (const base of [undefined, "", "http://files.example"]) assert.equal((await call(env(files, base), GOOD)).status, 500, String(base));
    assert.equal((await call({ PUBLIC_BASE_URL: BASE } as Env, GOOD)).status, 500, "no bucket binding");
  } finally { quiet.restore(); }
  assert.equal(puts.length, 0);
  assert.ok(quiet.lines.every(line => line.includes("welcome_pdf_unconfigured")));
});

test("a storage failure is a generic 500 that leaks nothing", async () => {
  const { files } = bucket(true), quiet = logs();
  let response: Response;
  try { response = await call(env(files), GOOD); } finally { quiet.restore(); }
  assert.equal(response.status, 500);
  const text = await response.text();
  assert.doesNotMatch(text, /r2|ana\.player|down/i);
  assert.ok(quiet.lines.join("\n").includes("welcome_pdf_store_failed"));
});

test("the log carries event names only: never the email, the contact, the portal address or the link", async () => {
  const { files } = bucket(), quiet = logs();
  try { await call(env(files), GOOD); await call(env(files), { ...GOOD, playerEmail: "bad address" }); await call(bucket(true).files && env(bucket(true).files), GOOD); } finally { quiet.restore(); }
  const text = quiet.lines.join("\n");
  assert.ok(text.includes("welcome_pdf_created") && text.includes("welcome_pdf_invalid") && text.includes("welcome_pdf_store_failed"));
  assert.doesNotMatch(text, /ana\.player|help@fut|portal\.example|files\.example|welcome\/[0-9a-f]{8}|bad address/, "no personal data and no link in the log");
  for (const line of quiet.lines) assert.deepEqual(Object.keys(JSON.parse(line)), ["event"], line);
});

test("only POST /generate exists: another path is 404, another method 405", async () => {
  const { files } = bucket();
  assert.equal((await call(env(files), GOOD, { path: "/" })).status, 404);
  assert.equal((await call(env(files), GOOD, { path: "/generate/extra" })).status, 404);
  assert.equal((await call(env(files), GOOD, { method: "GET" })).status, 405);
  assert.equal((await call(env(files), GOOD, { method: "PUT" })).status, 405);
});

test("the Worker entry point exports its default handler and nothing else (workerd refuses other exports at start: found by running it)", async () => {
  assert.deepEqual(Object.keys(await import("../src/index")), ["default"]);
});
