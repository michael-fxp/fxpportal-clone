/** The git facts merge-gate.mjs hands to the rules, on a real repository with a stand-in `gh`. */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readCriteria } from "./gate.mjs";

const script = fileURLToPath(new URL("merge-gate.mjs", import.meta.url));
const criteria = "### Acceptance criteria\n| ID | Criterion | Check |\n|---|---|---|\n| AC1 | A player pays once | local |";

test("the review must be of the PR's own risky commit, and a fix must come after it", t => {
  const root = mkdtempSync(join(tmpdir(), "merge-gate-")), work = join(root, "work"), bin = join(root, "bin");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // A hook runs the check with GIT_DIR set; this repository must not inherit it.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))), PATH: `${bin}:${process.env.PATH}`, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) => execFileSync("git", ["-C", work, "-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const commit = (file, text) => { mkdirSync(join(work, file, ".."), { recursive: true }); writeFileSync(join(work, file), text); git("add", "-A"); git("commit", "-qm", text); return git("rev-parse", "HEAD"); };
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "origin.git")], { env });
  execFileSync("git", ["clone", "-q", join(root, "origin.git"), work], { env, stdio: "ignore" });
  const onMain = commit("apps/portal/package.json", `{"version":"1.0.0"}`);
  git("push", "-q", "origin", "HEAD:refs/heads/main");
  const risky = commit("apps/portal/src/server/payment-flow.ts", "pays twice");
  commit("apps/portal/src/server/payment-flow.ts", "pays once");
  const head = commit("apps/portal/package.json", `{"version":"1.0.1"}`);
  git("push", "-q", "origin", "HEAD:refs/pull/1/head");

  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const { readFileSync } = require("node:fs"), args = process.argv.slice(2).join(" ");
const facts = JSON.parse(readFileSync(${JSON.stringify(join(root, "facts.json"))}, "utf8"));
console.log(JSON.stringify(args.startsWith("pr view") ? facts.pr : args.includes("issues/comments/") ? { body: facts.criteria } : [facts.comments]));
`);
  chmodSync(join(bin, "gh"), 0o755);
  const gate = (reviewed, resolution) => {
    const comment = (body, at) => ({ body, created_at: `2026-12-24T00:0${at}:00Z` });
    writeFileSync(join(root, "facts.json"), JSON.stringify({ criteria, pr: { headRefOid: head, baseRefName: "main", state: "OPEN", isDraft: false, mergeable: "MERGEABLE" }, comments: [
      comment(`### Risk review\nReviewed SHA: ${reviewed}\nReviewer model: gpt-6.2-sol\n\n| File | Failing scenario | Resolution |\n|---|---|---|\n| payment-flow.ts:1 | two clicks pay twice | ${resolution} |`, 1),
      comment(`### fxp-qa report\nTested SHA: ${head}\nQA model: gemini-4-neon\n\n| ID | Result | Evidence |\n|---|---|---|\n| AC1 | PASS | \`pays once\` |`, 2),
    ] }));
    const run = spawnSync(process.execPath, [script, "check", "--pr", "1", "--criteria", "https://github.com/o/r/issues/1#issuecomment-1", "--criteria-hash", readCriteria(criteria).hash, "--developer-model", "claude-opus-5-6"], { cwd: work, env, encoding: "utf8" });
    return `${run.status} ${run.stdout}${run.stderr}`;
  };
  assert.match(gate(risky, `fixed in ${head}`), /^0 GATE OPEN/);
  assert.match(gate(onMain, `fixed in ${head}`), /^1 [\s\S]*this PR's own commits/);
  assert.match(gate(risky, `fixed in ${risky}`), /^1 [\s\S]*payment-flow\.ts:1 is open/);
});
