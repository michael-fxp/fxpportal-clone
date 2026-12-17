#!/usr/bin/env node
// Controls for lib.mjs: each check must fail on the state it exists to catch. Run after changing a check: node selftest.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { FINGERPRINTS, LINT_ALLOW, LINT_REJECT, SCENARIOS, budgetLine, clientRows, fingerprintCount, lintRows, parseArgs, usageError, verdict, versionRow, workerRows, workerSource } from "./lib.mjs";

const status = (rows, id) => rows.find(row => row.id === id)?.status;
const json = (status, body, log = "", extra = {}) => ({ status, text: JSON.stringify(body), json: body, headers: { "x-route-log": log, ...extra } });

/** The answers a correct bridge gives, one per scenario. */
function goodResponses() {
  const by = {
    "/success": { status: 201, text: "created", json: null, headers: { "x-route-log": "", "x-passthrough": "1" } },
    "/unauthorized": json(401, { error: "Sign in to continue." }),
    "/forbidden": json(403, { error: "You do not have access to this." }),
    "/not-found": json(404, { error: "Not found." }),
    "/conflict": json(409, { error: "This conflicts with the current state." }),
    "/validation": json(400, { error: "Check the form.", issues: [{ path: "email", message: "x" }] }),
    "/upstream-502": json(502, { error: "A connected service is not available." }),
    "/upstream-503": json(503, { error: "A connected service is not available." }),
    "/defect": json(500, { error: "Internal server error." }, JSON.stringify({ event: "verify_defect" })),
    "/zod?email=not-an-email": json(400, { error: "Invalid request.", issues: [{ path: "email", message: "Invalid email address" }] }),
    "/zod?email=a@example.test": json(200, { email: "a@example.test" }),
  };
  assert.deepEqual(Object.keys(by).sort(), SCENARIOS.map(s => s.path).sort());
  return by;
}
const run = (responses = goodResponses(), runtime = "Cloudflare-Workers") => workerRows({ runtime, responses });

test("effect ^4 installed passes; v3, a missing install and a v3 range fail", () => {
  assert.equal(versionRow({ spec: "^4.2.1", installed: "4.2.1" }).status, "PASS");
  assert.equal(versionRow({ spec: "^4.2.1", installed: "3.17.0" }).status, "FAIL");
  assert.equal(versionRow({ spec: "^3.0.0", installed: "4.2.1" }).status, "FAIL");
  assert.equal(versionRow({ spec: undefined, installed: null }).status, "FAIL");
});

test("every Worker row passes on correct answers", () => {
  assert.deepEqual(run().filter(row => row.status !== "PASS"), []);
});

test("Node is not workerd: another runtime fails the runtime row", () => {
  assert.equal(status(run(goodResponses(), "Node.js/24"), "workerd-runtime"), "FAIL");
  assert.equal(status(run(goodResponses(), null), "workerd-runtime"), "FAIL");
});

test("a wrong status, a missing response and a wrong body each fail their own row", () => {
  const wrongStatus = goodResponses(); wrongStatus["/forbidden"] = json(401, { error: "You do not have access to this." });
  assert.equal(status(run(wrongStatus), "workerd-403-forbidden"), "FAIL");
  const missing = goodResponses(); missing["/conflict"] = null;
  assert.equal(status(run(missing), "workerd-409-conflict"), "FAIL");
  const wrongBody = goodResponses(); wrongBody["/not-found"] = json(404, { error: "Something else." });
  assert.equal(status(run(wrongBody), "workerd-404-not-found"), "FAIL");
});

test("a defect that leaks its message, a stack or a wrong log line fails", () => {
  const leakBody = goodResponses(); leakBody["/defect"] = json(500, { error: "Internal server error.", message: "SECRET-MARKER-627 jane@example.test" }, JSON.stringify({ event: "verify_defect" }));
  assert.equal(status(run(leakBody), "workerd-500-defect"), "FAIL");
  const stack = goodResponses(); stack["/defect"] = { status: 500, text: JSON.stringify({ error: "Internal server error." }) + "\n at fn (file.js:1:1)", json: { error: "Internal server error." }, headers: { "x-route-log": JSON.stringify({ event: "verify_defect" }) } };
  assert.equal(status(run(stack), "workerd-500-defect"), "FAIL");
  const leakLog = goodResponses(); leakLog["/defect"] = json(500, { error: "Internal server error." }, JSON.stringify({ event: "verify_defect", message: "SECRET-MARKER-627" }));
  assert.equal(status(run(leakLog), "workerd-500-defect"), "FAIL");
  const noLog = goodResponses(); noLog["/defect"] = json(500, { error: "Internal server error." }, "");
  assert.equal(status(run(noLog), "workerd-500-defect"), "FAIL");
});

test("an upstream body that names the service fails", () => {
  const leaky = goodResponses(); leaky["/upstream-502"] = json(502, { error: "ghl-internal is down" });
  assert.equal(status(run(leaky), "workerd-502-upstream"), "FAIL");
});

test("a Zod failure that echoes the input or loses the path fails", () => {
  const echo = goodResponses(); echo["/zod?email=not-an-email"] = json(400, { error: "not-an-email is bad", issues: [{ path: "email", message: "m" }] });
  assert.equal(status(run(echo), "workerd-zod-failure"), "FAIL");
  const noPath = goodResponses(); noPath["/zod?email=not-an-email"] = json(400, { error: "Invalid request.", issues: [{ path: "", message: "m" }] });
  assert.equal(status(run(noPath), "workerd-zod-failure"), "FAIL");
});

test("the Worker source answers every scenario path and imports the bridge it is given", () => {
  const source = workerSource("/repo/apps/portal/src/server/effect-http.ts");
  assert.match(source, /from "\/repo\/apps\/portal\/src\/server\/effect-http\.ts"/);
  for (const { path } of SCENARIOS) {
    const route = path.split("?")[0];
    assert.ok(source.includes(`"${route}"`), `${route} is not routed in the scratch Worker`);
  }
});

test("the fingerprint is found in Effect code and not in plain code", () => {
  assert.equal(fingerprintCount('const a = "~effect/Fiber";'), 1);
  assert.equal(fingerprintCount(`${FINGERPRINTS[1]} ${FINGERPRINTS[2]}`), 2);
  assert.equal(fingerprintCount("export const x = 1; // an effect hook"), 0);
});

const budget = { exit: 0, line: "handler.mjs 21.2 MB (budget 25.0 MB); 122 server chunks." };
const clean = { scanned: 40, hits: [], control: 4, budget };

test("client rows pass with files scanned, no hits, a live control and a budget pass", () => {
  assert.deepEqual(clientRows(clean).filter(row => row.status !== "PASS"), []);
});

test("an Effect fingerprint in a client file fails", () => {
  assert.equal(status(clientRows({ ...clean, hits: [".next/static/chunks/a.js"] }), "client-no-effect"), "FAIL");
});

test("scanning no files is a failure, not a pass", () => {
  assert.equal(status(clientRows({ ...clean, scanned: 0 }), "client-no-effect"), "FAIL");
  assert.equal(status(clientRows({ ...clean, scanned: 0 }), "client-chunks-scanned"), "FAIL");
});

test("a blind scan (the control bundle has no fingerprint) fails", () => {
  assert.equal(status(clientRows({ ...clean, control: 0 }), "fingerprint-control"), "FAIL");
});

test("a failing bundle budget fails; no build is a SKIP and the verdict INCOMPLETE", () => {
  assert.equal(status(clientRows({ ...clean, budget: { exit: 1, line: null } }), "bundle-budget"), "FAIL");
  const skipped = clientRows({ scanned: null, hits: [], control: 4, budget: { exit: null } });
  assert.equal(status(skipped, "client-no-effect"), "SKIP");
  assert.equal(verdict(skipped).verdict, "INCOMPLETE");
  assert.equal(verdict(skipped).code, 2);
});

test("budgetLine reads the numbers of the summary line", () => {
  assert.deepEqual(budgetLine("x\nhandler.mjs 21.2 MB (budget 25.0 MB); 122 server chunks.\n"), { line: "handler.mjs 21.2 MB (budget 25.0 MB); 122 server chunks.", handlerMb: 21.2, budgetMb: 25, chunks: 122 });
  assert.equal(budgetLine("nothing"), null);
});

const restricted = count => Array.from({ length: count }, () => ({ ruleId: "no-restricted-imports" }));
const lintResults = ({ reject = 2, allow = 0 } = {}) => ({ ...Object.fromEntries(LINT_REJECT.map(path => [path, restricted(reject)])), ...Object.fromEntries(LINT_ALLOW.map(path => [path, restricted(allow)])) });

test("lint rows pass when every outside path is rejected twice and every server path is clean", () => {
  assert.deepEqual(lintRows(lintResults()).filter(row => row.status !== "PASS"), []);
});

test("a path that lets the import through, or a server path that is blocked, fails", () => {
  assert.equal(status(lintRows({ ...lintResults(), [LINT_REJECT[0]]: [] }), `lint-rejects-${LINT_REJECT[0]}`), "FAIL");
  assert.equal(status(lintRows({ ...lintResults(), [LINT_ALLOW[1]]: restricted(2) }), `lint-allows-${LINT_ALLOW[1]}`), "FAIL");
  assert.equal(status(lintRows({ ...lintResults(), [LINT_ALLOW[0]]: undefined }), `lint-allows-${LINT_ALLOW[0]}`), "FAIL");
});

test("one FAIL fails the run with exit 1; only PASS rows pass with exit 0", () => {
  assert.deepEqual(verdict([{ status: "PASS" }, { status: "FAIL" }, { status: "SKIP" }]), { verdict: "FAIL", code: 1 });
  assert.deepEqual(verdict([{ status: "PASS" }]), { verdict: "PASS", code: 0 });
});

test("parseArgs reads the flags and refuses the unknown", () => {
  assert.deepEqual(parseArgs(["--skip-build", "--out", "/tmp/x"]), { unknown: [], skipBuild: true, out: "/tmp/x" });
  assert.match(usageError(parseArgs(["--nope"])), /unknown argument/);
  assert.equal(usageError(parseArgs([])), null);
});
