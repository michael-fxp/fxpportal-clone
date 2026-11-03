import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { KEY_PATTERN, keyFor, newId } from "../../welcome-pdf/src/generate";
import { GET as welcomeRoute } from "../src/app/welcome/[file]/route";
import { WELCOME_DAYS, WELCOME_FILE, WELCOME_MAX_AGE_MS, welcomeKey, welcomeUrl } from "../src/lib/welcome-link";
import { serveWelcome } from "../src/server/welcome-files";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0067 (changed at gate 2): the Welcome PDF is served by the portal from its PRIVATE bucket (the one that holds payment receipts). Public, no sign-in, GET only, only
 * `welcome/<32 hex>.pdf`. Real local R2 (wrangler's simulator); the receipts sit in the same bucket in these tests, to prove they cannot be reached.
 */
const CONTEXT = Symbol.for("__cloudflare-context__");
const ID = "0123456789abcdef0123456789abcdef", FILE = `${ID}.pdf`;
const PDF = new TextEncoder().encode("%PDF-1.7\nWelcome");
const DAY = 24 * 60 * 60 * 1000;

async function withBindings<T>(env: { DB?: D1Database; PORTAL_FILES: R2Bucket }, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
const putWelcome = (files: R2Bucket, id = ID, contentType = "application/pdf") => files.put(`welcome/${id}.pdf`, PDF, { httpMetadata: { contentType } });
const get = (file: string, headers: Record<string, string> = {}) => welcomeRoute(new Request(`https://portal.test/welcome/${file}`, { headers }), { params: Promise.resolve({ file }) });

test("a valid id answers 200 with the PDF, inline under a fixed name, private/no-store, noindex, nosniff and no referrer; no sign-in, cookie or header is needed", async () => {
  const { proxy, files } = await openPortalDb();
  try {
    await putWelcome(files);
    await withBindings({ PORTAL_FILES: files }, async () => {
      const response = await get(FILE);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "application/pdf");
      assert.equal(response.headers.get("content-disposition"), 'inline; filename="FUTXPERFORM-Welcome-Guide.pdf"');
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.match(response.headers.get("x-robots-tag")!, /noindex/);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.equal(response.headers.get("referrer-policy"), "no-referrer");
      assert.equal(response.headers.get("content-length"), String(PDF.byteLength));
      assert.deepEqual(new Uint8Array(await response.arrayBuffer()), PDF);
      // A signed-in player, a stale cookie or no cookie at all: the same answer (nothing here looks at a session).
      for (const headers of [{ cookie: "session=whatever" }, { authorization: "Bearer x" }, {}]) assert.equal((await get(FILE, headers)).status, 200);
    });
  } finally { await proxy.dispose(); }
});

test("a receipt key can never be served: submissions/... names, a receipt's own file name, path tricks and every other shape are the same bare 404 and the bucket is not even asked", async () => {
  const { proxy, files } = await openPortalDb();
  try {
    // Receipts as the portal stores them, in the very bucket the PDFs are in.
    const receiptKey = `submissions/${crypto.randomUUID()}/${crypto.randomUUID().replaceAll("-", "")}.png`;
    await files.put(receiptKey, new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { httpMetadata: { contentType: "image/png" } });
    await files.put(`${ID}.pdf`, PDF, { httpMetadata: { contentType: "application/pdf" } }); // the right name but NOT under welcome/
    await files.put(`welcome/extra/${ID}.pdf`, PDF, { httpMetadata: { contentType: "application/pdf" } });
    await putWelcome(files);
    const asked: string[] = [];
    const spy = { get: (key: string) => { asked.push(key); return files.get(key); } };
    const receiptFile = receiptKey.split("/").pop()!;
    const bad = [
      receiptKey, receiptKey.replaceAll("/", "%2F"), `../${receiptKey}`, `welcome/../${receiptKey}`, `..%2Fsubmissions%2F${receiptFile}`, receiptFile,
      "", ".", "..", "welcome", "welcome/", ID, `${ID}.PDF`, `${ID.toUpperCase()}.pdf`, `${ID}.pdf/`, `${ID}.pdf/x`, `/${FILE}`, `${FILE}%00`, `${FILE}\n`, ` ${FILE}`, `${FILE} `,
      `${ID.slice(1)}.pdf`, `${ID}0.pdf`, `g${ID.slice(1)}.pdf`, `${ID}.png`, `${ID}.pdf.png`, `extra/${FILE}`, `welcome/${FILE}`, "*", "%2e%2e%2f", "list", "?prefix=welcome/",
    ];
    for (const file of bad) {
      const response = await serveWelcome(spy, file);
      assert.equal(response.status, 404, JSON.stringify(file));
      assert.equal(await response.text(), "Not found", "the same bare answer whatever was asked");
    }
    assert.deepEqual(asked, [], "none of these reached the bucket");
    // A receipt's random name with .pdf is the right shape, so it asks for welcome/<that>.pdf, which does not exist: 404, and the receipt itself is never touched.
    assert.equal((await serveWelcome(spy, receiptFile.replace(".png", ".pdf"))).status, 404);
    assert.deepEqual(asked, [`welcome/${receiptFile.replace(".png", ".pdf")}`]);
    asked.length = 0;
    assert.equal((await serveWelcome(spy, FILE)).status, 200);
    assert.deepEqual(asked, [`welcome/${FILE}`], "a valid id asks for exactly the welcome/ key");
    // Through the real route too.
    await withBindings({ PORTAL_FILES: files }, async () => { for (const file of [receiptKey, receiptFile, "welcome", FILE.toUpperCase()]) assert.equal((await get(file)).status, 404, file); });
  } finally { await proxy.dispose(); }
});

test("an id that was never written is 404; so is an object that is not a PDF, and a missing bucket binding", async () => {
  const { proxy, files } = await openPortalDb();
  try {
    await putWelcome(files, "f".repeat(32), "text/html");
    await withBindings({ PORTAL_FILES: files }, async () => {
      assert.equal((await get(`${"a".repeat(32)}.pdf`)).status, 404);
      assert.equal((await get(`${"f".repeat(32)}.pdf`)).status, 404, "only application/pdf under welcome/ is served");
    });
    assert.equal((await serveWelcome(undefined, FILE)).status, 404);
    const broken = { get: async () => { throw new Error("r2 down"); } };
    const quiet = console.error, lines: string[] = []; console.error = (...args: unknown[]) => { lines.push(args.join(" ")); };
    try { assert.equal((await serveWelcome(broken, FILE)).status, 404); } finally { console.error = quiet; }
    assert.ok(lines.join("").includes("welcome_file_read_failed") && !lines.join("").includes(ID), "the log names the event only, never the id");
  } finally { await proxy.dispose(); }
});

test("the link dies after 30 days even before the bucket's lifecycle rule has removed the file: 29 days is 200, 30 days is 404", async () => {
  const { proxy, files } = await openPortalDb();
  try {
    await putWelcome(files);
    const uploaded = (await files.head(`welcome/${FILE}`))!.uploaded.getTime();
    assert.equal(WELCOME_DAYS, 30); assert.equal(WELCOME_MAX_AGE_MS, 30 * DAY);
    assert.equal((await serveWelcome(files, FILE, () => uploaded + 29 * DAY + 23 * 3_600_000)).status, 200);
    assert.equal((await serveWelcome(files, FILE, () => uploaded + 30 * DAY - 1)).status, 200);
    assert.equal((await serveWelcome(files, FILE, () => uploaded + 30 * DAY)).status, 404, "exactly 30 days");
    assert.equal((await serveWelcome(files, FILE, () => uploaded + 90 * DAY)).status, 404);
  } finally { await proxy.dispose(); }
});

test("GET only and public by construction: the route exports GET and nothing else, imports no session code, and there is no middleware or proxy to ask for one", () => {
  const route = readFileSync(resolve("src/app/welcome/[file]/route.ts"), "utf8");
  assert.match(route, /export async function GET\b/);
  assert.doesNotMatch(route, /export (async )?function (POST|PUT|PATCH|DELETE|OPTIONS)\b/);
  const code = (route + readFileSync(resolve("src/server/welcome-files.ts"), "utf8")).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.doesNotMatch(code, /server\/auth|getAuth|session\(|@\/server\/db|\.list\(|\.put\(|\.delete\(|submissions/, "no session, no database, no listing or writing, no receipt key");
  for (const file of ["middleware.ts", "proxy.ts", "src/middleware.ts", "src/proxy.ts"]) assert.equal(existsSync(resolve(file)), false, `${file} would sit in front of the route`);
  // It is outside /api (the player-role scan in player-access.test.ts) and outside the signed-in groups, like /pay and /accept-invite.
  assert.equal(existsSync(resolve("src/app/(app)/welcome")), false); assert.equal(existsSync(resolve("src/app/api/welcome")), false);
});

test("the portal and the welcome-pdf Worker agree on the key: what the Worker writes is exactly what the route serves, and the receipt prefix cannot collide", () => {
  for (let i = 0; i < 50; i++) {
    const id = newId(), key = keyFor(id);
    assert.match(key, KEY_PATTERN);
    assert.equal(welcomeKey(`${id}.pdf`), key, "the route reads the key the Worker wrote");
    assert.ok(WELCOME_FILE.test(`${id}.pdf`));
    assert.ok(!key.startsWith("submissions/"));
  }
  // Receipts are submissions/<id>/<random>.<ext> (src/server/onboarding.ts and payment-links.ts): never the welcome/ prefix.
  for (const file of ["src/server/payment-links.ts", "src/server/onboarding.ts"]) { const source = readFileSync(resolve(file), "utf8"); for (const match of source.matchAll(/`(submissions\/[^`]*)`/g)) assert.ok(!match[1].startsWith("welcome/"), match[1]); }
  assert.equal(welcomeUrl("https://portal.example/", ID), `https://portal.example/welcome/${ID}.pdf`, "the link is APP_URL plus the route");
  assert.equal(welcomeKey("../x.pdf"), undefined);
});
