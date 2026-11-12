import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import test from "node:test";
import { KEY_PATTERN, WELCOME_PREFIX, keyFor, newId } from "../src/generate";
import worker from "../src/index";
import type { Env } from "../src/types";

const GOOD = { recipientName: "Ana Player", portalUrl: "https://portal.example/login", playerEmail: "ana.player@example.com", contact: "help@fut.example / +1 555 0100" };

type Put = { key: string; bytes: Uint8Array; options: R2PutOptions | undefined };
/**
 * A stand-in for the portal's PRIVATE bucket (it holds receipts). Only `put` exists: any read, list, delete or head the Worker tried would throw and fail the test, so "writes only,
 * and only under welcome/" is checked on every call.
 */
function bucket(fail = false) {
  const puts: Put[] = [], touched: string[] = [];
  const files = new Proxy({} as Record<string, unknown>, {
    get: (_target, property) => {
      if (property !== "put") return () => { touched.push(String(property)); throw new Error(`the Worker must only write: ${String(property)}`); };
      return async (key: string, value: Uint8Array, options?: R2PutOptions) => { if (fail) throw new Error("r2 down for ana.player@example.com"); puts.push({ key, bytes: value, options }); return null; };
    },
  }) as unknown as R2Bucket;
  return { puts, touched, files };
}
const env = (files: R2Bucket): Env => ({ WELCOME_FILES: files });
const call = (environment: Env, body: unknown, init: RequestInit & { path?: string } = {}) => worker.fetch(new Request(`https://welcome-pdf.internal${init.path ?? "/generate"}`, {
  method: init.method ?? "POST", headers: { "content-type": "application/json", ...(init.headers as Record<string, string> | undefined) }, body: init.method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
}), environment);
function logs() {
  const lines: string[] = [], log = console.log, error = console.error;
  console.log = (...args: unknown[]) => { lines.push(args.join(" ")); }; console.error = (...args: unknown[]) => { lines.push(args.join(" ")); };
  return { lines, restore: () => { console.log = log; console.error = error; } };
}

test("POST /generate stores a PDF under welcome/<32 hex>.pdf with a PDF content type and answers the id (the portal builds the link)", async () => {
  const { puts, files } = bucket(), quiet = logs();
  let response: Response;
  try { response = await call(env(files), GOOD); } finally { quiet.restore(); }
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json() as { id: string };
  assert.deepEqual(Object.keys(body), ["id"], "no URL: the bucket is private and the Worker does not know a public address");
  assert.match(body.id, /^[0-9a-f]{32}$/);
  assert.equal(puts.length, 1);
  assert.equal(puts[0].key, `welcome/${body.id}.pdf`);
  assert.match(puts[0].key, KEY_PATTERN);
  assert.equal(new TextDecoder().decode(puts[0].bytes.slice(0, 5)), "%PDF-");
  assert.deepEqual(puts[0].options?.httpMetadata, { contentType: "application/pdf", contentDisposition: 'inline; filename="FUTXPERFORM-Welcome-Guide.pdf"' });
});

test("safety invariant: the Worker writes only under welcome/, in the shape welcome/<32 hex>.pdf, and never reads, lists, deletes or heads; receipt keys cannot be produced", async () => {
  const { puts, touched, files } = bucket(), quiet = logs();
  try { for (let i = 0; i < 5; i++) await call(env(files), GOOD); await call(env(files), { ...GOOD, playerEmail: "bad" }); } finally { quiet.restore(); }
  assert.equal(puts.length, 5);
  for (const put of puts) { assert.ok(put.key.startsWith(WELCOME_PREFIX)); assert.match(put.key, /^welcome\/[0-9a-f]{32}\.pdf$/); assert.ok(!put.key.startsWith("submissions/")); }
  assert.equal(new Set(puts.map(put => put.key)).size, 5, "every call gets its own random key");
  assert.deepEqual(touched, [], "nothing but put was used");
  // The key builder refuses everything that is not 32 hex characters, so no other key (a receipt's, a path trick) can be written.
  for (const id of ["", "a", "../submissions/x", "submissions/abc/def.png", "A".repeat(32), "g".repeat(32), "0".repeat(31), "0".repeat(33), "0".repeat(32) + "/../x", `${"0".repeat(32)}.pdf/x`, "welcome/" + "0".repeat(32)]) assert.throws(() => keyFor(id), /not a welcome key/, id);
  assert.equal(keyFor(newId()).length, "welcome/".length + 32 + ".pdf".length);
  // And the source: the Worker's code has exactly one put and no other bucket call.
  const source = readdirSync(resolve("src")).filter(name => name.endsWith(".ts") && name !== "template-text.ts").map(name => readFileSync(join("src", name), "utf8")).join("\n");
  assert.equal([...source.matchAll(/WELCOME_FILES\.(\w+)/g)].map(match => match[1]).join(","), "put", "WELCOME_FILES is only ever used for put");
  assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /PUBLIC_BASE_URL/, "no public address in the code");
});

test("every call gets its own 128-bit random id", () => {
  const ids = new Set(Array.from({ length: 200 }, newId));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^[0-9a-f]{32}$/);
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

test("without the bucket binding nothing is made: 500, the event name in the log", async () => {
  const quiet = logs();
  let response: Response;
  try { response = await call({} as Env, GOOD); } finally { quiet.restore(); }
  assert.equal(response.status, 500);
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

test("the log carries event names only: never the email, the contact, the portal address or the id", async () => {
  const { files } = bucket(), quiet = logs();
  let id = "";
  try {
    id = (await (await call(env(files), GOOD)).json() as { id: string }).id;
    await call(env(files), { ...GOOD, playerEmail: "bad address" }); await call(env(bucket(true).files), GOOD);
  } finally { quiet.restore(); }
  const text = quiet.lines.join("\n");
  assert.ok(text.includes("welcome_pdf_created") && text.includes("welcome_pdf_invalid") && text.includes("welcome_pdf_store_failed"));
  assert.ok(id && !text.includes(id));
  assert.doesNotMatch(text, /ana\.player|help@fut|portal\.example|welcome\/|bad address/, "no personal data and no link in the log");
  for (const line of quiet.lines) assert.deepEqual(Object.keys(JSON.parse(line)), ["event"], line);
});

test("only POST /generate exists: another path is 404, another method 405", async () => {
  const { files } = bucket();
  assert.equal((await call(env(files), GOOD, { path: "/" })).status, 404);
  assert.equal((await call(env(files), GOOD, { path: "/generate/extra" })).status, 404);
  assert.equal((await call(env(files), GOOD, { path: "/welcome/abc.pdf", method: "GET" })).status, 404, "the Worker serves no file: the portal does");
  assert.equal((await call(env(files), GOOD, { method: "GET" })).status, 405);
  assert.equal((await call(env(files), GOOD, { method: "PUT" })).status, 405);
});

test("the Worker entry point exports its default handler and nothing else (workerd refuses other exports at start: found by running it)", async () => {
  assert.deepEqual(Object.keys(await import("../src/index")), ["default"]);
});
