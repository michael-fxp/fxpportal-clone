// Run: pnpm test (node --test). The pure parts of the capture: the staging and demo-API guards, the allow-list, the teardown SQL and the Airwallex client against a fake fetch.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { airwallexSandbox, majorOf, parseEnv, readSandboxCredentials } from "./airwallex.mjs";
import { AIRWALLEX_DEMO_BASE, STAGING_ORIGIN, airwallexRefusal, classify, generatorLeaks, ghlRefusal, healthRefusal, isReadOnlySql, isTestAddress, stagingRefusal } from "./guards.mjs";
import { pdfContentDigest } from "./pdf.mjs";
import { cleanupSql, preexistingQueries, r2Prefixes, targetsOf } from "./teardown.mjs";

test("only the staging portal origin passes", () => {
  assert.equal(stagingRefusal(STAGING_ORIGIN), null);
  assert.equal(stagingRefusal(`${STAGING_ORIGIN}/onboarding`), null);
  for (const url of ["https://portal.futxperform.com", "http://localhost:3000", "https://portal-staging.futxperform1.workers.dev.evil.test", "https://user:pw@portal-staging.futxperform1.workers.dev", "http://portal-staging.futxperform1.workers.dev", "not a url"]) assert.notEqual(stagingRefusal(url), null, url);
});

test("only the Airwallex demo API passes", () => {
  assert.equal(airwallexRefusal(AIRWALLEX_DEMO_BASE), null);
  for (const url of ["https://api.airwallex.com", "https://www.airwallex.com", "https://api-demo.airwallex.com.evil.test", "https://api.sandbox.airwallex.com"]) assert.notEqual(airwallexRefusal(url), null, url);
  assert.throws(() => airwallexSandbox({ clientId: "x", apiKey: "y", base: "https://api.airwallex.com" }), /demo API/);
});

test("health must be staging, ready and the version of main", () => {
  assert.equal(healthRefusal({ ready: true, environment: "staging", version: "0.212.0" }, "0.212.0"), null);
  assert.match(healthRefusal({ ready: true, environment: "production", version: "0.212.0" }, "0.212.0"), /not staging/);
  assert.match(healthRefusal({ ready: false, environment: "staging", version: "0.212.0" }, "0.212.0"), /not ready/);
  assert.match(healthRefusal({ ready: true, environment: "staging", version: "0.211.0" }, "0.212.0"), /0\.211\.0/);
});

test("GHL sync must be off", () => {
  assert.equal(ghlRefusal({ settingRows: [], apiSync: { on: false } }), null);
  assert.match(ghlRefusal({ settingRows: [{ key: "ghl_staging_writes" }], apiSync: { on: false } }), /switch is on/);
  assert.match(ghlRefusal({ settingRows: [], apiSync: { on: true } }), /GHL sync is on/);
  assert.match(ghlRefusal({ settingRows: [], apiSync: undefined }), /could not be read/);
});

test("only test players pass: @example.test or the owner's chpecson+ address", () => {
  for (const ok of ["demo-player-1a2b@example.test", "Demo-Player-202612060114@EXAMPLE.TEST", "chpecson+demo_player3@gmail.com", "chpecson+fxp-player@gmail.com"]) assert.equal(isTestAddress(ok), true, ok);
  for (const no of ["player@gmail.com", "chpecson@gmail.com", "someone+chpecson@gmail.com", "x@example.test.evil.com", "x@sub.example.test", "", undefined, null]) assert.equal(isTestAddress(no), false, String(no));
});

test("the reader refuses anything that writes", () => {
  assert.equal(isReadOnlySql("SELECT 1"), true);
  assert.equal(isReadOnlySql("SELECT 'DELETE' AS x"), true);
  for (const sql of ["DELETE FROM account", "SELECT 1; DELETE FROM account", "UPDATE x SET y = 1", "INSERT INTO t VALUES (1)", "WITH a AS (SELECT 1) DELETE FROM t", "PRAGMA foreign_keys = OFF", "PRAGMA journal_mode"]) assert.equal(isReadOnlySql(sql), false, sql);
});

test("the allow-list excuses only listed responses, and a console echo of one", () => {
  const ok = classify({ network: ["GET /api/auth/get-session 401"], console: ["error: [p] Failed to load resource: the server responded with a status of 401 ()"], pageErrors: [] });
  assert.equal(ok.clean, true);
  assert.equal(ok.expected.length, 2);
  const bad = classify({ network: ["GET /api/auth/get-session 401", "POST /api/player/cv/answers 500"], console: ["error: [p] Failed to load resource: the server responded with a status of 500 ()"], pageErrors: ["[p] boom"] });
  assert.equal(bad.clean, false);
  assert.deepEqual(bad.unexpected.network, ["POST /api/player/cv/answers 500"]);
  assert.equal(bad.unexpected.console.length, 1);
  assert.deepEqual(bad.unexpected.pageErrors, ["[p] boom"]);
  assert.equal(classify({ network: ["POST /api/opportunities/requests failed net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, false);
  // A save the server answered before the page reloaded is excused for the few forms that reload or navigate on success, and only for them.
  assert.equal(classify({ network: ["POST /api/player/payment/proof answered 200 then net::ERR_ABORTED", "POST /api/player/invoice-details answered 201 then net::ERR_ABORTED", "POST /api/player/tasks answered 200 then net::ERR_ABORTED", "POST /api/player/cv/decision answered 200 then net::ERR_ABORTED", "POST /api/player/cv/answers/submit answered 200 then net::ERR_ABORTED", "POST /api/player/video answered 200 then net::ERR_ABORTED", "POST /api/notifications/read answered 200 then net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, true);
  assert.equal(classify({ network: ["POST /api/player/payment/proof failed net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, false);
  assert.equal(classify({ network: ["POST /api/player/cv/answers/submit answered 500 then net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, false);
  assert.equal(classify({ network: ["POST /api/player/video failed net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, false);
  assert.equal(classify({ network: ["PATCH /api/opportunity-requests/70cc64d7-2cd7 answered 200 then net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, true);
  assert.equal(classify({ network: ["PATCH /api/opportunity-requests/70cc64d7-2cd7 failed net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, false);
  assert.equal(classify({ network: ["PATCH /api/player/video answered 200 then net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, false);
  assert.equal(classify({ network: ["POST /api/player/opportunities/requests answered 200 then net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, true);
  assert.equal(classify({ network: ["POST /api/opportunities/requests answered 200 then net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, false);
  assert.equal(classify({ network: ["POST /api/videos/5403a937-16fb/assign answered 200 then net::ERR_ABORTED", "PUT /api/videos/5403a937-16fb/items/ig_reel answered 200 then net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, true);
  assert.equal(classify({ network: ["PUT /api/videos/5403a937-16fb/items/ig_reel answered 500 then net::ERR_ABORTED"], console: [], pageErrors: [] }).clean, false);
});

const COLUMNS = [{ t: "onboarding_submissions", c: "id" }, { t: "payment_plans", c: "submission_id" }, { t: "payments", c: "submission_id" }, { t: "player_contacts", c: "contact_id" }, { t: "account", c: "id" },
  { t: "credential", c: "userId" }, { t: "audit_events", c: "actor_user_id" }, { t: "letter_files", c: "file_key" }];
const FKS = [{ t: "payment_plans", c: "submission_id", r: "onboarding_submissions", rc: "id" }, { t: "payments", c: "submission_id", r: "onboarding_submissions", rc: "id" },
  { t: "credential", c: "userId", r: "account", rc: "id" }, { t: "payments", c: "payment_id", r: "payments", rc: "id" }];

test("teardown SQL deletes children before parents, accounts last, and only by the run's ids", () => {
  const targets = targetsOf({ submissions: ["sub-1-0000000000"], contacts: ["contact-1abcdefgh"], accounts: ["acct-1-000000000"], extra: ["dep-1-0000000000"] });
  const sql = cleanupSql(COLUMNS, FKS, targets);
  const lines = sql.trim().split(";\n").map(line => line.replace(/;$/, ""));
  const at = table => lines.findIndex(line => line.startsWith(`DELETE FROM "${table}" `));
  assert.ok(at("payments") < at("onboarding_submissions"), "payments before submissions");
  assert.ok(at("payment_plans") < at("onboarding_submissions"));
  assert.ok(at("credential") < at("account"));
  assert.equal(lines.at(-1).startsWith('DELETE FROM "account"'), true);
  assert.ok(lines.every(line => line.includes("'sub-1-0000000000'") || line.includes("'acct-1-000000000'") || line.includes("'contact-1abcdefgh'") || line.includes("IN (SELECT")), "every statement names a run id or a parent row");
  assert.ok(at("player_contacts") >= 0, "a table that also holds the lead's rows is still cleaned of the run's own rows (only by run ids)");
  assert.ok(lines.find(line => line.startsWith('DELETE FROM "audit_events"')).includes("LIKE"), "audit rows are found by the ids in their metadata, not by actor");
  assert.ok(lines.find(line => line.startsWith('DELETE FROM "letter_files"')).includes("LIKE"), "key columns match by id text");
});

test("an id that is not id-shaped is never a target, and an empty run tears nothing down", () => {
  const objects = targetsOf({ objects: ["cv-photos/0b6f4c2e-8f53-4c5e-9d1a-2f3b4c5d6e7f.png", "cv-photos/../letters/x.pdf", "letters/abc.pdf"] }).objects;
  assert.deepEqual(objects, ["cv-photos/0b6f4c2e-8f53-4c5e-9d1a-2f3b4c5d6e7f.png"], "only an exact public CV photo key is an object target");
  assert.ok(r2Prefixes({ ...targetsOf({}), objects }).includes(objects[0]));
  assert.deepEqual(targetsOf({ submissions: ["ok-1-00000000000", "x'; DROP TABLE account;--", "", 5, "short-1"] }).submissions, ["ok-1-00000000000"]);
  assert.throws(() => cleanupSql(COLUMNS, FKS, targetsOf({})), /no targets/);
});

test("preexisting rows of the real lead are looked for before the run", () => {
  const queries = preexistingQueries(COLUMNS, ["lead-contact-1"]);
  assert.ok(queries.some(q => q.table === "player_contacts" && /contact_id" IN \('lead-contact-1'\)/.test(q.sql)));
  assert.ok(!queries.some(q => q.table === "account"));
});

test("R2 folders belong to the run's ids only", () => {
  const prefixes = r2Prefixes(targetsOf({ submissions: ["0123456789abcdef"], contacts: ["short"] }));
  assert.ok(prefixes.includes("letters/0123456789abcdef/") && prefixes.includes("plans/0123456789abcdef/"));
  assert.ok(prefixes.every(prefix => !prefix.includes("short")), "an id too short to be one is not a folder");
});

test("Airwallex: credentials are read from the file and never named in an error", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const file = path.join(dir, "aw.env");
  fs.writeFileSync(file, "AIRWALLEX_SANDBOX_CLIENT_ID=client\nexport AIRWALLEX_SANDBOX_API_KEY='secret-key'\n", { mode: 0o600 });
  fs.chmodSync(file, 0o644);
  assert.throws(() => readSandboxCredentials(file), /chmod 600/);
  fs.chmodSync(file, 0o600);
  assert.deepEqual(readSandboxCredentials(file), { clientId: "client", apiKey: "secret-key" });
  fs.writeFileSync(file, "AIRWALLEX_SANDBOX_CLIENT_ID=client\n");
  assert.throws(() => readSandboxCredentials(file), error => /AIRWALLEX_SANDBOX_API_KEY/.test(error.message) && !/client/.test(error.message.replace(file, "")));
  assert.throws(() => readSandboxCredentials(path.join(dir, "missing.env")), /step 0/);
  assert.throws(() => readSandboxCredentials(""), /AIRWALLEX_SANDBOX_ENV_FILE is required/);
  assert.deepEqual(parseEnv("A=1\n# c\nB=\"two\""), { A: "1", B: "two" });
  assert.equal(majorOf(160000), 1600);
});

test("Airwallex: login, then a settled EUR deposit with the plan's reference", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, method: init.method, headers: init.headers, body: init.body });
    if (url.endsWith("/authentication/login")) return Response.json({ token: "t0" });
    if (url.endsWith("/simulation/deposit/create")) return Response.json({ id: "dep_1", status: "settled" });
    return Response.json({ id: "dep_1", status: "PENDING", currency: "EUR", amount: 1600, reference: "FXP-ABC123" });
  };
  const api = airwallexSandbox({ clientId: "c", apiKey: "k", fetchImpl });
  const made = await api.simulateDeposit({ globalAccountId: "ga_1", amountMinor: 160000, reference: "FXP-ABC123", payerName: "Demo Payer" });
  assert.deepEqual(made, { id: "dep_1", status: "SETTLED" });
  const call = seen.find(entry => entry.url.endsWith("/simulation/deposit/create"));
  assert.ok(call.url.startsWith(`${AIRWALLEX_DEMO_BASE}/`));
  assert.equal(call.headers.authorization, "Bearer t0");
  assert.deepEqual(JSON.parse(call.body), { global_account_id: "ga_1", amount: 1600, payer_name: "Demo Payer", reference: "FXP-ABC123", status: "SETTLED" });
  assert.equal((await api.readDeposit("dep_1")).reference.includes("FXP-ABC123"), true);
});

test("script.md: every [[anchor]] is a label the capture records, and every step has its label", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const script = fs.readFileSync(path.join(here, "..", "script.md"), "utf8"), source = fs.readFileSync(path.join(here, "capture.mjs"), "utf8");
  const body = script.slice(script.indexOf("| Step | Role | Line |"));
  const anchors = [...body.matchAll(/\[\[([^\]]+)\]\]/g)].map(match => match[1]);
  const dynamic = [/^Admin tracker: /];
  const missing = anchors.filter(label => !source.includes(`"${label}"`) && !source.includes(`\`${label}\``) && !dynamic.some(rule => rule.test(label)));
  assert.deepEqual(missing, []);
  const rows = [...body.matchAll(/^\| (\d+) ([^|]+?) \|/gm)].map(match => [Number(match[1]), match[2]]);
  const labels = Object.fromEntries([...source.matchAll(/(\d+): "([^"]+)"/g)].filter(match => Number(match[1]) <= 19).map(match => [Number(match[1]), match[2]]));
  assert.equal(rows.length, 19);
  for (const [n, label] of rows) assert.equal(labels[n], label, `step ${n}`);
});

test("the generator tab may send the name only to the store's own analytics", () => {
  const own = { host: "futxperform.com", method: "POST", path: "/.well-known/shopify/monorail/unstable/produce_batch" };
  assert.deepEqual(generatorLeaks([own, { ...own, path: "/api/event/collect" }]), []);
  assert.equal(generatorLeaks([{ ...own, host: "www.clarity.ms" }]).length, 1, "another host");
  assert.equal(generatorLeaks([{ ...own, path: "/cart/add.js" }]).length, 1, "another path");
  assert.equal(generatorLeaks([{ ...own, method: "GET" }]).length, 1, "a GET is not the beacon");
});

test("script.md: a [[marker]] only opens a voice part (after the step's cell or a ' // ')", () => {
  const script = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "script.md"), "utf8").split("\n").filter(line => line.startsWith("| ")).join("\n");
  const inline = [...script.matchAll(/\[\[/g)].filter(m => !/(\| |\/\/ )$/.test(script.slice(Math.max(0, m.index - 3), m.index)));
  assert.ok(/\[\[/.test(script), "the table has markers");
  assert.deepEqual(inline.map(m => script.slice(m.index, m.index + 40)), []);
});

test("two exports of the same CV hash the same; a changed CV does not", () => {
  const pdf = (body, date, id) => `%PDF-1.3\n${body}\n/CreationDate (D:${date}+08'00')\n/ID [ <${id}> <${id}> ]\n%%EOF`;
  assert.equal(pdfContentDigest(pdf("About me: long", "20261223101500", "aa11")), pdfContentDigest(pdf("About me: long", "20261223113000", "bb22")));
  assert.notEqual(pdfContentDigest(pdf("About me: long", "20261223101500", "aa11")), pdfContentDigest(pdf("About me: short", "20261223101500", "aa11")));
});
