#!/usr/bin/env node
// Turns a marked-up source text into items, then checks and creates the epic with the scripts of fxp-lark-to-epic.
//   node to-epic.mjs <folder> --split    source.md to items.json
//   node to-epic.mjs <folder>            checks the drafts only, creates nothing
//   node to-epic.mjs <folder> --create   checks, then creates what is not created yet
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { create, draftProblems } from "../../fxp-lark-to-epic/scripts/create-epic.mjs";
import { checkedOut } from "../../fxp-lark-to-epic/scripts/extract.mjs";

/** The source's text to `{ before, items }`, the shape of the Lark extractor. A mark that comes back adds to the same item; `before` holds the text of no item. */
export function split(source) {
  const blank = () => ({ lines: [], images: [], unread: [] }), before = blank(), items = [];
  let part = before;
  for (const line of source.split(/\r?\n/)) {
    const text = line.trim(), title = /^<!-- item: (.*\S) -->$/.exec(text)?.[1];
    if (title) {
      part = items.find(item => item.title === title);
      if (!part) items.push(part = { index: items.length + 1, title, ...blank() });
    } else if (text === "<!-- no item -->") part = before;
    else if (/^<!--\s*(no\s+)?item\b/i.test(text)) throw new Error(`Write the mark as "<!-- item: Title -->" or "<!-- no item -->": ${text}`);
    else if (text) {
      part.lines.push(line.trimEnd());
      for (const [, target] of text.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
        const file = /^\.\/([\w-][\w.-]*)$/.exec(target)?.[1];
        if (!file) part.unread.push(`picture: ${target}`);
        else if (!part.images.some(image => image.file === file)) part.images.push({ file });
      }
      for (const [, target] of text.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)/gi)) part.unread.push(`picture: ${target}`);
    }
  }
  if (!items.length) throw new Error('source.md has no "<!-- item: Title -->" mark, so there are no items.');
  const empty = items.find(item => !item.lines.length);
  if (empty) throw new Error(`Item ${empty.index} has no text from the source: ${empty.title}`);
  return { before, items };
}

/** The Lark skill's checks, on drafts that quote "the source". Only the text it checks is renamed; the issues get the drafts as they are. */
export const problemsOf = (extracted, plan, read) => draftProblems(extracted, plan, name =>
  read(name)?.replace(/^## From the Lark document[ \t]*$/m, "## Wrong heading").replace(/^## From the source[ \t]*$/m, "## From the Lark document"))
  .map(line => line.replaceAll("From the Lark document", "From the source").replaceAll("the Lark document", "the source"));

const ghHere = args => {
  const { status, stdout, stderr, error } = spawnSync("gh", args, { encoding: "utf8" });
  if (error) throw error;
  return { ok: status === 0, out: stdout.trim(), err: stderr.trim() };
};

export function run([folder, flag, ...rest], { gh = ghHere, createEpic = create, log = console.log } = {}) {
  if (!folder || (flag && !["--split", "--create"].includes(flag)) || rest.length) throw new Error("Usage: node to-epic.mjs <folder> [--split | --create]");
  const read = name => existsSync(join(folder, name)) ? readFileSync(join(folder, name), "utf8") : undefined;
  const need = name => { const text = read(name); if (!text?.trim()) throw new Error(`${name} is missing or empty in ${folder}`); return text; };

  if (flag === "--split") {
    const source = need("source.md");
    // A new folder in it may be used only outside a Git checkout, so the same goes for the folder itself.
    try { checkedOut(join(folder, ".check")); } catch { throw new Error("The folder must be outside the repository: the source can name real people."); }
    if (existsSync(join(folder, "created.json"))) throw new Error("Issues were already created from this folder, so its items can't change. Use a new folder.");
    const extracted = split(source), lost = [extracted.before, ...extracted.items].flatMap(part => part.images).find(({ file }) => !existsSync(join(folder, file)));
    if (lost) throw new Error(`${lost.file} is not in the folder`);
    chmodSync(folder, 0o700);
    writeFileSync(join(folder, "items.json"), `${JSON.stringify(extracted, null, 2)}\n`, { mode: 0o600 });
    for (const item of extracted.items) log(`Item ${item.index}: ${item.title}${item.images.length ? `; pictures: ${item.images.length}` : ""}${item.unread.length ? `; not read: ${item.unread.join(", ")}` : ""}`);
    log(`${extracted.items.length} items, ${extracted.before.lines.length} lines in no item`);
    return;
  }

  const extracted = JSON.parse(need("items.json")), plan = JSON.parse(need("plan.json")), problems = problemsOf(extracted, plan, read);
  if (problems.length) throw new Error(problems.join("\n"));
  if (!flag) {
    const prds = plan.items.filter(entry => !entry.built && !entry.existing).length;
    log(`DRAFTS READY: 1 epic, ${prds} PRDs, ${plan.items.length - prds} already built or open. Nothing was created.`);
    return;
  }
  const { ok, out, err } = gh(["repo", "view", "--json", "nameWithOwner,isPrivate"]);
  if (!ok) throw new Error(`gh repo view failed: ${err}`);
  const { nameWithOwner, isPrivate } = JSON.parse(out);
  if (!isPrivate) throw new Error(`${nameWithOwner} is public. Internal notes and screenshots go to a private repository only.`);
  createEpic(folder, nameWithOwner, extracted, plan);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { run(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
