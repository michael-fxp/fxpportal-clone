import assert from "node:assert/strict";
import { test } from "node:test";
import { deploysOf, evaluate, familyOf, landingProblems, readCriteria, risksOf, tableOf } from "./gate.mjs";

const HEAD = "a".repeat(40), TESTED = "b".repeat(40), OTHER = "c".repeat(40), EARLY = "d".repeat(40), MAIN = "e".repeat(40);
/** The branch, oldest first. MAIN was already on origin/main; EARLY, TESTED and HEAD are the PR's own; OTHER is on another branch. */
const BRANCH = [MAIN, EARLY, TESTED, HEAD];
const isAncestor = (sha, of = HEAD) => BRANCH.includes(sha) && BRANCH.indexOf(sha) <= BRANCH.indexOf(of);
const criteria = `### Acceptance criteria
| ID | Criterion | Check |
|---|---|---|
| AC1 | The button saves | local |
| AC2 | GHL gets the link | external: GHL |`;
const hash = readCriteria(criteria).hash;
const report = ({ sha = HEAD, ac1 = "PASS | `saves the form` (portal tests)", ac2 = "NOT CHECKED | external: GHL is off in no-key mode", model = "gemini-4-neon medium", extra = "" } = {}) =>
  `### fxp-qa report\nTested SHA: \`${sha}\`\nQA model: ${model}\n${extra}\n\n| ID | Result | Evidence |\n|---|---|---|\n| AC1 | ${ac1} |\n| AC2 | ${ac2} |`;
const review = ({ sha = HEAD, model = "gpt-6.2-sol", rest = "Blockers: none" } = {}) => `### Risk review\nReviewed SHA: ${sha}\nReviewer model: ${model}\n\n${rest}`;
const comments = (...bodies) => bodies.map((body, at) => ({ body, createdAt: `2026-12-24T00:0${at}:00Z` }));
const landing = (over = {}) => ({ versions: { main: "0.226.0", head: "0.227.0" }, changes: [{ status: "M", file: "apps/portal/src/components/button.tsx" }], mainFiles: ["apps/portal/migrations/0128_a.sql", "apps/portal/migrations/0129_b.sql", "apps/portal-search-engine/migrations/0002_c.sql"], ...over });
const gate = ({ files = ["apps/portal/src/components/button.tsx"], ...over } = {}) => evaluate({ head: HEAD, criteria, criteriaHash: hash, files, comments: comments(report()), developerModel: "claude-opus-5-6",
  isAncestor, prFilesAt: sha => isAncestor(sha) && sha !== MAIN ? files : null, carried: null, mainMerged: true, landing: landing(), ...over });
const blocked = (over, pattern) => { const result = gate(over); assert.equal(result.ok, false); assert.match(result.blockers.join("\n"), pattern); return result; };

test("opens when every criterion has proof, and lists the external gap for the final report", () => {
  const result = gate();
  assert.deepEqual(result.blockers, []);
  assert.deepEqual(result.external, ["AC2: external: GHL is off in no-key mode"]);
});
test("a failing criterion and a locally checkable gap both block", () => {
  blocked({ comments: comments(report({ ac1: "FAIL | the form stays open, 1-form.png" })) }, /AC1 failed/);
  blocked({ comments: comments(report({ ac1: "NOT CHECKED | ran out of time" })) }, /AC1 is not checked, but it can be checked locally/);
});
test("the tester cannot call a local criterion external, drop it, repeat it or add one", () => {
  blocked({ comments: comments(report({ ac1: "NOT CHECKED | external: GHL" })) }, /can be checked locally/);
  blocked({ comments: comments(report().replace(/\| AC1.*\n/, "")) }, /AC1 is missing/);
  blocked({ comments: comments(`${report()}\n| AC1 | PASS | 2-again.png |`) }, /AC1 is in the QA table 2 times/);
  blocked({ comments: comments(`${report()}\n| AC9 | PASS | 2-more.png |`) }, /AC9, which is not one of the criteria/);
});
test("PASS needs a named proof; an unknown result or an empty reason blocks", () => {
  blocked({ comments: comments(report({ ac1: "PASS | looks good" })) }, /PASS without proof/);
  blocked({ comments: comments(report({ ac1: "PARTIAL | 1-a.png" })) }, /Use PASS, FAIL or NOT CHECKED/);
  blocked({ comments: comments(report({ ac2: "NOT CHECKED | " })) }, /gives no reason/);
  for (const proof of ["1-form.png", "video 0:12", "`pnpm test`"]) assert.equal(gate({ comments: comments(report({ ac1: `PASS | ${proof}` })) }).ok, true);
});
test("changed or malformed criteria block", () => {
  blocked({ criteria: criteria.replace("The button saves", "The button exists") }, /criteria changed since the build started/);
  blocked({ criteria: criteria.replace("| local |", "| maybe |") }, /Check must be/);
  blocked({ criteria: "### Acceptance criteria\nnone" }, /no table/);
  assert.equal(readCriteria(`${criteria}\n\nCorrected AC1: a note below the table.`).hash, hash);
});
test("QA counts only for the code it tested", () => {
  blocked({ comments: comments() }, /No "### fxp-qa report"/);
  blocked({ comments: comments(report({ sha: "abc1234" })) }, /no "Tested SHA/);
  blocked({ comments: comments(report({ sha: OTHER })) }, /not in this branch/);
  const old = comments(report({ sha: TESTED }));
  blocked({ comments: old, carried: { samePatch: false, overlap: [] } }, /own changes differ/);
  blocked({ comments: old, carried: { samePatch: true, overlap: ["apps/portal/package.json"] } }, /main changed files this PR also changes/);
  const carried = gate({ comments: old, carried: { samePatch: true, overlap: [] } });
  assert.equal(carried.ok, true); assert.match(carried.notes.join(), /only main was merged since/);
  blocked({ mainMerged: false }, /does not contain the current origin\/main/);
});
test("the newest report decides", () => {
  assert.equal(gate({ comments: comments(report({ sha: TESTED, ac1: "FAIL | 1-a.png" }), report()) }).ok, true);
  blocked({ comments: comments(report(), report({ ac1: "FAIL | 1-a.png" })) }, /AC1 failed/);
});
test("a fallback QA model needs its tool failure, and never follows a FAIL on the same commit", () => {
  blocked({ comments: comments(report({ model: "gpt-6.2-sol" })) }, /Model switch/);
  const extra = "Model switch: gemini-4-neon failed as a tool twice: 429 quota";
  assert.equal(gate({ comments: comments(report({ model: "gpt-6.2-sol", extra })) }).ok, true);
  blocked({ comments: comments(report({ ac1: "FAIL | 1-a.png" }), report({ model: "gpt-6.2-sol", extra })) }, /said FAIL on aaaaaaaa/);
});
test("the first QA model is read from the start of the line, not from anywhere in it", () => {
  for (const model of ["gemini-4-neon", "gemini-4-neon, medium", "antigravity/gemini-4-neon (medium)", "model:antigravity/gemini-4-neon"]) assert.equal(gate({ comments: comments(report({ model })) }).ok, true, model);
  for (const model of ["gpt-6.2-sol (instead of gemini-4-neon)", "gemini-4-neon-lite", "claude-opus-5-6, not gemini-4-neon"]) blocked({ comments: comments(report({ model })) }, /Model switch/);
});
test("risky deployed code needs a review by another model family, before QA", () => {
  const files = ["apps/portal/src/server/payment-flow.ts", "apps/portal/migrations/0120_x.sql"], qa = report();
  assert.deepEqual(risksOf(files), ["migrations", "money"]);
  assert.deepEqual(risksOf(["apps/portal/tests/payment-flow.test.ts", ".agent/skills/verify/features/auth.md", "docs/prd/payment.md", "apps/demo-slides/src/payment.ts"]), []);
  blocked({ files }, /needs a "### Risk review"/);
  assert.equal(gate({ files, comments: comments(review(), qa) }).ok, true);
  blocked({ files, comments: comments(review({ model: "claude-sonnet-5-6" }), qa) }, /own model family/);
  blocked({ files, comments: comments(review({ model: "someone" }), qa) }, /names no known/);
  blocked({ files, comments: comments(review({ sha: OTHER }), qa) }, /no "Reviewed SHA:"/);
  blocked({ files, comments: comments(qa, review()) }, /came after QA/);
  for (const rest of ["Looks fine.", "Blockers: none of them are fixed", "| File | Failing scenario | Resolution |\n|---|---|---|"])
    blocked({ files, comments: comments(review({ rest }), qa) }, /neither "Blockers: none"/);
});
test("a risk review counts only when the reviewed commit is this PR's own and had its kinds of risk", () => {
  const files = ["apps/portal/src/server/payment-flow.ts", "apps/portal/migrations/0120_x.sql"], qa = report();
  blocked({ files, comments: comments(review({ sha: MAIN }), qa) }, /this PR's own commits/);
  assert.equal(gate({ files, comments: comments(review({ sha: EARLY }), qa) }).ok, true);
  blocked({ files, comments: comments(review({ sha: EARLY }), qa), prFilesAt: () => ["apps/portal/src/server/payment-flow.ts"] }, /had no migrations change/);
});
test("a review blocker stays closed until it is fixed on this branch or refuted by a test", () => {
  const files = ["apps/portal/src/server/payment-flow.ts"];
  const table = (file, scenario, resolution) => review({ sha: EARLY, rest: `| File | Failing scenario | Resolution |\n|---|---|---|\n| ${file} | ${scenario} | ${resolution} |` });
  const run = (...row) => gate({ files, comments: comments(table(...row), report()) });
  assert.equal(run("a.ts:10", "two clicks pay twice", "").ok, false);
  assert.equal(run("a.ts:10", "two clicks pay twice", "will do later").ok, false);
  assert.equal(run("a.ts:10", "two clicks pay twice", `fixed in ${OTHER}`).ok, false);
  assert.equal(run("a.ts:10", "two clicks pay twice", `fixed in ${EARLY}`).ok, false);
  assert.equal(run("a.ts:10", "two clicks pay twice", `fixed in ${MAIN}`).ok, false);
  assert.equal(run("a.ts:10", "two clicks pay twice", `fixed in ${TESTED}`).ok, true);
  assert.equal(run("a.ts:10", "two clicks pay twice", "refuted by `pays once on a double click`").ok, true);
  assert.equal(run("a.ts", "", "").ok, true);
});
test("reads tables with escaped pipes, and model families", () => {
  assert.deepEqual(tableOf("| ID | Result | Evidence |\n| --- | :-: | --- |\n| AC1 | PASS | `a \\| b` |", ["id", "result", "evidence"]), [{ id: "AC1", result: "PASS", evidence: "`a | b`" }]);
  assert.deepEqual(["claude-opus-5-6", "gemini-4-neon", "gpt-6.2-sol", "x"].map(familyOf), ["anthropic", "google", "openai", null]);
});
test("a deployed change needs a version above main's; docs, tests and the demo apps do not", () => {
  blocked({ landing: landing({ versions: { main: "0.226.0", head: "0.226.0" } }) }, /version in apps\/portal\/package.json is 0.226.0 and main has 0.226.0/);
  assert.equal(landingProblems(landing({ versions: { main: "0.226.9", head: "0.226.10" } })).length, 0);
  assert.equal(landingProblems(landing({ versions: { main: "1.0.0", head: "0.300.0" } })).length, 1);
  for (const file of ["AGENTS.md", ".agent/skills/verify/SKILL.md", "apps/portal/tests/a.test.ts", "apps/demo-video/scripts/a.mjs"]) {
    assert.equal(deploysOf([file]), false, file);
    assert.deepEqual(landingProblems(landing({ versions: { main: "0.226.0", head: "0.226.0" }, changes: [{ status: "M", file }] })), [], file);
  }
  for (const file of ["apps/welcome-pdf/src/index.ts", "apps/shared/design-system/src/a.css", "apps/portal/package.json"]) assert.equal(deploysOf([file]), true, file);
});
test("a new migration goes above the highest on main in its own folder, and one on main never changes", () => {
  const problems = (...changes) => landingProblems(landing({ changes: changes.map(([status, file]) => ({ status, file })) })).join("\n");
  assert.equal(problems(["A", "apps/portal/migrations/0130_new.sql"], ["A", "apps/portal-search-engine/migrations/0003_new.sql"]), "");
  assert.match(problems(["A", "apps/portal/migrations/0129_new.sql"]), /number above 129/);
  assert.match(problems(["A", "apps/portal/migrations/0130_x.sql"], ["A", "apps/portal/migrations/0130_y.sql"]), /same number as another new migration/);
  assert.match(problems(["D", "apps/portal/migrations/0129_b.sql"], ["A", "apps/portal/migrations/0130_b.sql"]), /0129_b.sql is already on main/);
  assert.match(problems(["M", "apps/portal/migrations/0128_a.sql"]), /0128_a.sql is already on main/);
});
