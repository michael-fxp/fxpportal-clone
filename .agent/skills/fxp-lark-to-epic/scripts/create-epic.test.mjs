import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildOrder, create, draftProblems, epicBody } from "./create-epic.mjs";

const EXTRACTED = { items: [{ index: 1, images: [{ file: "item-01-image-1.png" }], unread: [] }, { index: 2, images: [{ file: "item-02-image-1.png", missing: "refused" }], unread: ["sheet"] }, { index: 3, images: [], unread: [] }] };
const PLAN = { epic: { title: "Epic: Made-up notes" }, items: [{ index: 1, title: "PRD: First", blockedBy: [2] }, { index: 2, title: "PRD: Second" }, { index: 3, built: "PR #12" }] };
const prd = extra => `## Summary\n\nWhy.\n\n## From the Lark document\n\n> Text\n\n${extra}\n\n## Decisions\n\n| # | Topic | Decision | By |\n|---|---|---|---|\n| 1 | Order | Newest first | Agent |\n\n## Scope\n\nIn.\n\n## Acceptance criteria\n\n1. Given, when, then.\n`;
const FILES = {
  "epic.md": "## Summary\n\nFrom the notes.\n\n<!-- items -->\n",
  "prd-01.md": prd("![The pay screen](./item-01-image-1.png)"),
  "prd-02.md": prd("Picture left out (item-02-image-1.png): could not be downloaded.\n\nNot read: a sheet."),
};
const problems = (change = {}, plan = PLAN) => draftProblems(EXTRACTED, plan, name => ({ ...FILES, ...change })[name]).join("\n");
const edit = (file, from, to) => ({ [file]: FILES[file].replace(from, to) });

test("complete drafts pass; an item already built needs proof, not a PRD", () => {
  assert.equal(problems(), "");
  assert.match(problems({}, { ...PLAN, items: [...PLAN.items.slice(0, 2), { index: 3, built: "yes" }] }), /Item 3: "built" needs its proof/);
});

test("an item that an open issue covers is linked, not ticked off and not created again", () => {
  const plan = { ...PLAN, items: [...PLAN.items.slice(0, 2), { index: 3, existing: 55 }] };
  assert.equal(problems({}, plan), "");
  assert.match(epicBody(FILES["epic.md"], EXTRACTED, plan, { items: {} }), /- \[ \] Item 3: #55 \(already open/);
  assert.match(problems({}, { ...plan, items: [...PLAN.items.slice(0, 2), { index: 3, existing: "#55" }] }), /number of the open issue/);
});

test("each gap in the drafts is named", () => {
  assert.match(problems({ "prd-01.md": undefined }), /Item 1: prd-01\.md is missing/);
  assert.match(problems({}, { ...PLAN, items: PLAN.items.slice(1) }), /Item 1: 0 entries/);
  assert.match(problems(edit("prd-01.md", "## Scope", "## Other")), /"## Scope" is missing/);
  assert.match(problems(edit("prd-01.md", "| Agent |", "| |")), /decision 1 does not say who answered/);
  assert.match(problems(edit("prd-01.md", "The pay screen", "")), /item-01-image-1\.png must be shown with alt text/);
  assert.match(problems(edit("prd-02.md", /Picture left out[^\n]*/, "![x](./item-02-image-1.png)")), /was not downloaded/);
  assert.match(problems(edit("prd-02.md", "Not read: a sheet.", "")), /sheet could not be read/);
  assert.match(problems(edit("epic.md", "<!-- items -->", "")), /needs <!-- items --> once/);
  assert.match(problems({}, { ...PLAN, items: [PLAN.items[0], { ...PLAN.items[1], blockedBy: [1] }, PLAN.items[2]] }), /wait for each other/);
  assert.match(problems({}, { ...PLAN, items: [{ ...PLAN.items[0], blockedBy: [3] }, ...PLAN.items.slice(1)] }), /waits for item 3, which has no PRD/);
});

test("a mention that would notify someone and an AI credit are refused; code and emails are fine", () => {
  assert.match(problems(edit("prd-01.md", "Why.", "Ask @someone.")), /@someone would notify/);
  assert.match(problems(edit("epic.md", "From the notes.", "Generated with a tool")), /AI credit/);
  assert.equal(problems(edit("prd-01.md", "Why.", "Use `@fxp/portal` and player@example.test.")), "");
});

test("the epic lists items in the document's order and builds in dependency order", () => {
  assert.deepEqual(buildOrder(PLAN.items.slice(0, 2)), [2, 1]);
  const body = epicBody(FILES["epic.md"], EXTRACTED, PLAN, { items: { 1: 102, 2: 101 } });
  assert.match(body, /- \[ \] Item 1: #102 PRD: First \(after #101\)\n- \[ \] Item 2: #101 PRD: Second\n- \[x\] Item 3: already built \(PR #12\)/);
  assert.match(body, /1\. #101\n2\. #102/);
});

/** A made-up GitHub. `fail` makes the create of that title fail, before or after the issue exists. */
function github({ open = [], fail } = {}) {
  const calls = [], issues = [];
  const gh = args => {
    calls.push(args);
    const value = name => args[args.indexOf(name) + 1], ok = out => ({ ok: true, out, err: "" });
    if (args[1] === "list") return ok(JSON.stringify(open));
    if (args[0] === "api") return ok(JSON.stringify([issues.filter(issue => issue.parent).map(({ number }) => ({ number }))]));
    if (args[1] === "edit") return ok("");
    const title = value("--title"), broken = fail?.title === title && !fail.used;
    if (broken) fail.used = true;
    if (broken && !fail.after) return { ok: false, out: "", err: "network" };
    const number = 101 + issues.length;
    issues.push({ number, title, parent: args.includes("--parent") });
    return { ok: !broken, out: `https://github.com/o/r/issues/${number}`, err: broken ? "upload failed" : "" };
  };
  return { gh, calls, issues };
}
const drafts = t => {
  const folder = mkdtempSync(join(tmpdir(), "lark-epic-")); t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(FILES)) writeFileSync(join(folder, name), text);
  writeFileSync(join(folder, "items.json"), JSON.stringify(EXTRACTED)); writeFileSync(join(folder, "plan.json"), JSON.stringify(PLAN));
  return folder;
};
const quiet = { log: () => {} };

test("create: the epic first, then each PRD under it with its picture and what it waits for", t => {
  const folder = drafts(t), { gh, calls, issues } = github();
  assert.deepEqual(create(folder, "o/r", EXTRACTED, PLAN, { gh, ...quiet }), { epic: 101, items: { 1: 103, 2: 102 } });
  assert.deepEqual(issues.map(issue => issue.title), ["Epic: Made-up notes", "PRD: Second", "PRD: First"]);
  const first = calls.find(args => args.includes("PRD: First")).join(" ");
  assert.match(first, /--label PRD --parent 101 --body-file prd-01\.md --attach \.\/item-01-image-1\.png --blocked-by 102/);
  assert.doesNotMatch(calls.find(args => args.includes("PRD: Second")).join(" "), /--attach|--blocked-by/);
  assert.match(readFileSync(join(folder, "epic-body.md"), "utf8"), /Item 1: #103/);
});

for (const after of [false, true]) test(`create: a run that stopped ${after ? "just after" : "before"} an issue was made goes on without duplicates`, t => {
  const folder = drafts(t), { gh, issues } = github({ fail: { title: "PRD: First", after } });
  assert.throws(() => create(folder, "o/r", EXTRACTED, PLAN, { gh, ...quiet }), after ? /after making #103/ : /network/);
  create(folder, "o/r", EXTRACTED, PLAN, { gh, ...quiet });
  assert.deepEqual(issues.map(issue => issue.title), ["Epic: Made-up notes", "PRD: Second", "PRD: First"]);
});

test("create: an open issue with the same title stops the run before anything is made", t => {
  const folder = drafts(t), { gh, issues } = github({ open: [{ number: 7, title: "PRD: First" }] });
  assert.throws(() => create(folder, "o/r", EXTRACTED, PLAN, { gh, ...quiet }), /#7 is already open/);
  assert.equal(issues.length, 0);
  assert.equal(existsSync(join(folder, "created.json")), false);
});

test("the command without --create only checks", t => {
  const folder = drafts(t), result = spawnSync(process.execPath, [fileURLToPath(new URL("create-epic.mjs", import.meta.url)), folder], { encoding: "utf8" });
  assert.equal(result.stdout.trim(), "DRAFTS READY: 1 epic, 2 PRDs, 1 already built or open. Nothing was created.");
  assert.equal(existsSync(join(folder, "created.json")), false);
});
