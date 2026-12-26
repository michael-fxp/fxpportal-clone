import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { create } from "../../fxp-lark-to-epic/scripts/create-epic.mjs";
import { run, split } from "./to-epic.mjs";

const SOURCE = `Made-up notes
<!-- item: Faster search -->
1. Search is slow.
![The search page](./search.png)
<!-- item: Export -->
2. Staff want a file.
![Old mock-up](https://example.test/mock.png)
<!-- no item -->
Next call on Friday.
<!-- item: Faster search -->
It must also work on a phone.
`;
const prd = extra => `## Summary\n\nWhy.\n\n## From the source\n\n> Text\n\n${extra}\n\n## Decisions\n\n| # | Topic | Decision | Why | By |\n|---|---|---|---|---|\n| 1 | Order | Newest first | Clear | Agent |\n\n## Scope\n\nIn.\n\n## Acceptance criteria\n\n1. Given, when, then.\n`;
const FILES = {
  "source.md": SOURCE, "search.png": "picture",
  "plan.json": JSON.stringify({ epic: { title: "Epic: Made-up notes" }, items: [{ index: 1, title: "PRD: Faster search", blockedBy: [2] }, { index: 2, title: "PRD: Export" }] }),
  "epic.md": "## Summary\n\nFrom made-up notes.\n\n<!-- items -->\n",
  "prd-01.md": prd("![The search page](./search.png)"), "prd-02.md": prd("Not read: a mock-up."),
};
const drafts = (t, change = {}) => {
  const folder = mkdtempSync(join(tmpdir(), "to-epic-")); t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, text] of Object.entries({ ...FILES, ...change })) if (text !== undefined) writeFileSync(join(folder, name), text);
  return folder;
};
const call = (folder, flag, deps = {}) => { const lines = []; run([folder, ...(flag ? [flag] : [])], { log: line => lines.push(line), ...deps }); return lines.join("\n"); };
const repo = isPrivate => () => ({ ok: true, out: JSON.stringify({ nameWithOwner: "o/r", isPrivate }), err: "" });

test("every line of the source lands in an item or in before; a mark that comes back adds to its item", () => {
  const { before, items } = split(SOURCE);
  assert.deepEqual(before.lines, ["Made-up notes", "Next call on Friday."]);
  assert.deepEqual(items.map(item => [item.index, item.title, item.images, item.unread]), [[1, "Faster search", [{ file: "search.png" }], []], [2, "Export", [], ["picture: https://example.test/mock.png"]]]);
  assert.deepEqual(items[0].lines, ["1. Search is slow.", "![The search page](./search.png)", "It must also work on a phone."]);
});

test("no marks, a mark with a typing error and an item without text are refused", () => {
  assert.throws(() => split("Only text"), /no items/);
  assert.throws(() => split("<!-- item Search -->\nText"), /Write the mark as/);
  assert.throws(() => split("<!-- item: Search -->\n<!-- item: Export -->\nText"), /Item 1 has no text/);
});

test("pictures outside the folder are named as not read, never attached", () => {
  const { items } = split('<!-- item: A -->\n![x](../secret.png) ![y](/etc/z.png) <img width="5" src="https://example.test/a.png">');
  assert.deepEqual(items[0].images, []);
  assert.equal(items[0].unread.length, 3);
});

test("split, then the check without --create, makes nothing on GitHub", t => {
  const folder = drafts(t), gh = () => assert.fail("GitHub was called");
  assert.match(call(folder, "--split", { gh }), /Item 1: Faster search; pictures: 1[\s\S]*2 items, 2 lines in no item/);
  assert.equal(statSync(join(folder, "items.json")).mode & 0o777, 0o600);
  assert.equal(call(folder, undefined, { gh }), "DRAFTS READY: 1 epic, 2 PRDs, 0 already built or open. Nothing was created.");
  assert.equal(existsSync(join(folder, "created.json")), false);
});

test("a gap in a draft is named in this skill's words", t => {
  const folder = drafts(t, { "prd-01.md": FILES["prd-01.md"].replace("## From the source", "## From the Lark document"), "prd-02.md": FILES["prd-02.md"].replace("Why.", "Ask @someone.") });
  call(folder, "--split");
  assert.throws(() => call(folder), error => /Item 1: "## From the source" is missing/.test(error.message) && /@someone would notify/.test(error.message) && !/Lark/.test(error.message));
});

test("split refuses a folder in a Git checkout, a lost picture and a folder that already made issues", t => {
  const folder = drafts(t, { "search.png": undefined });
  assert.throws(() => call(folder, "--split"), /search\.png is not in the folder/);
  writeFileSync(join(folder, "search.png"), "picture"); writeFileSync(join(folder, "created.json"), "{}");
  assert.throws(() => call(folder, "--split"), /already created/);
  mkdirSync(join(folder, ".git"));
  assert.throws(() => call(folder, "--split"), /outside the repository/);
});

test("--create goes through the shared script, keeps the heading, and never reaches a public repository", t => {
  const folder = drafts(t), titles = [];
  call(folder, "--split");
  assert.throws(() => call(folder, "--create", { gh: repo(false), createEpic: () => assert.fail("created") }), /is public/);
  const gh = args => {
    if (args[1] === "list") return { ok: true, out: "[]", err: "" };
    if (args[0] === "api") return { ok: true, out: "[[{\"number\":102},{\"number\":103}]]", err: "" };
    if (args[1] === "create") titles.push(args[args.indexOf("--title") + 1]);
    return { ok: true, out: `https://github.com/o/r/issues/${100 + titles.length}`, err: "" };
  };
  call(folder, "--create", { gh: repo(true), createEpic: (...args) => create(...args, { gh, log: () => {} }) });
  assert.deepEqual(titles, ["Epic: Made-up notes", "PRD: Export", "PRD: Faster search"]);
  assert.match(readFileSync(join(folder, "prd-01.md"), "utf8"), /^## From the source$/m);
});

test("the command reports a problem in one line and exits 1", t => {
  const folder = drafts(t, { "source.md": "" }), result = spawnSync(process.execPath, [fileURLToPath(new URL("to-epic.mjs", import.meta.url)), folder, "--split"], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^source\.md is missing or empty/);
});
