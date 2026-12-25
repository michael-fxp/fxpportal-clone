#!/usr/bin/env node
// Checks the drafts in an extract folder, then creates one GitHub epic with one PRD sub-issue per item of the Lark document.
//   node create-epic.mjs <extract folder>            checks only, creates nothing
//   node create-epic.mjs <extract folder> --create   checks, then creates what is not created yet
// The folder holds items.json and the pictures (extract.mjs), plus plan.json, epic.md and one prd-<index>.md per item. Each issue is recorded in created.json as soon as it
// exists, so a run that stopped halfway goes on where it was.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SECTIONS = ["Summary", "From the Lark document", "Decisions", "Scope", "Acceptance criteria"];
const ITEMS_MARK = "<!-- items -->", MAX_BODY = 60_000;
/** The items that get a PRD: not built yet, and with no open issue that already covers all of it. */
const needsPrd = entry => !entry.built && !entry.existing;
export const prdFile = index => `prd-${String(index).padStart(2, "0")}.md`;

/** The text under a `## ` heading, or undefined without that heading. */
const under = (body, heading) => body.split(/^## /m).slice(1).find(part => part.split("\n", 1)[0].trim() === heading)?.split("\n").slice(1).join("\n").trim();
const cells = row => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim());

/** What any issue body may not hold: a mention that would notify someone, or an AI credit. */
function bodyProblems(name, body) {
  const problems = [], prose = body.replace(/```[\s\S]*?```|`[^`\n]*`/g, "");
  const mention = /(?:^|[^\w.])(@[A-Za-z][\w-]*)/.exec(prose);
  if (mention) problems.push(`${name}: ${mention[1]} would notify a person; name the role instead`);
  if (/generated with|co-authored-by|created with .*(claude|codex)/i.test(prose)) problems.push(`${name}: remove the AI credit`);
  if (body.length > MAX_BODY) problems.push(`${name}: too long for a GitHub issue`);
  return problems;
}

function decisionProblems(name, text) {
  const [head, , ...rows] = (text ?? "").split("\n").filter(line => line.trim().startsWith("|"));
  const by = head ? cells(head).indexOf("By") : -1;
  if (by < 0 || !rows.length) return [`${name}: Decisions needs a table with a By column and at least one row`];
  return rows.flatMap((row, at) => ["Agent", "Human", "Document"].includes(cells(row)[by]) ? [] : [`${name}: decision ${at + 1} does not say who answered (Agent, Human or Document)`]);
}

/** Item indexes with every item after the ones it waits for; undefined when they wait for each other. */
export function buildOrder(entries) {
  const left = [...entries].sort((a, b) => a.index - b.index), done = [];
  while (left.length) {
    const at = left.findIndex(entry => (entry.blockedBy ?? []).every(index => done.includes(index)));
    if (at < 0) return undefined;
    done.push(left.splice(at, 1)[0].index);
  }
  return done;
}

/** What is wrong with the drafts, as plain lines; empty when the epic can be created. `read` gives a draft's text, or undefined when the file is missing. */
export function draftProblems({ items }, plan, read) {
  const problems = [], entries = plan.items ?? [], epic = read("epic.md");
  if (!plan.epic?.title?.startsWith("Epic: ")) problems.push('plan.json: the epic title starts with "Epic: "');
  if (!epic) problems.push("epic.md is missing");
  else {
    if (epic.split(ITEMS_MARK).length !== 2) problems.push(`epic.md: needs ${ITEMS_MARK} once, where the list of items goes`);
    problems.push(...bodyProblems("epic.md", epic));
  }
  for (const entry of entries) if (!items.some(item => item.index === entry.index)) problems.push(`Item ${entry.index}: not in the Lark document`);
  for (const item of items) {
    const name = `Item ${item.index}`, found = entries.filter(entry => entry.index === item.index), [entry] = found;
    if (found.length !== 1) { problems.push(`${name}: ${found.length} entries in plan.json, expected 1`); continue; }
    if (entry.built) { if (!/#\d+|apps\//.test(entry.built)) problems.push(`${name}: "built" needs its proof, an issue, pull request or file`); continue; }
    if (entry.existing) { if (!Number.isInteger(entry.existing)) problems.push(`${name}: "existing" is the number of the open issue`); continue; }
    if (!entry.title?.startsWith("PRD: ")) problems.push(`${name}: the title starts with "PRD: "`);
    for (const other of entry.blockedBy ?? []) if (!entries.some(each => each.index === other && needsPrd(each))) problems.push(`${name}: waits for item ${other}, which has no PRD`);
    const body = read(prdFile(item.index));
    if (!body) { problems.push(`${name}: ${prdFile(item.index)} is missing`); continue; }
    for (const section of SECTIONS) if (!under(body, section)) problems.push(`${name}: "## ${section}" is missing or empty`);
    if (under(body, "Decisions")) problems.push(...decisionProblems(name, under(body, "Decisions")));
    if (!/^\s*(?:1\.|- )/m.test(under(body, "Acceptance criteria") ?? "")) problems.push(`${name}: Acceptance criteria needs a list`);
    for (const image of item.images) {
      const file = image.file.replaceAll(".", "\\.");
      const shown = new RegExp(`!\\[[^\\]\\n]*\\S[^\\]\\n]*\\]\\(\\./${file}\\)`).test(body), leftOut = new RegExp(`^Picture left out \\(${file}\\): \\S`, "m").test(body);
      if (shown === leftOut) problems.push(`${name}: ${image.file} must be shown with alt text, or left out with a reason`);
      else if (shown && image.missing) problems.push(`${name}: ${image.file} was not downloaded, so it can't be shown`);
    }
    if (item.unread.length && !/^Not read: \S/m.test(body)) problems.push(`${name}: does not say that ${item.unread.join(", ")} could not be read`);
    problems.push(...bodyProblems(name, body));
  }
  const titles = entries.filter(needsPrd).map(entry => entry.title);
  if (new Set(titles).size !== titles.length) problems.push("plan.json: two items have the same title");
  const waiting = entries.filter(needsPrd);
  if (!problems.length && !waiting.length) problems.push("Every item is already built or has an open issue, so there is nothing to create");
  if (!problems.length && !buildOrder(waiting)) problems.push("plan.json: some items wait for each other");
  return problems;
}

/** The epic's text with its list of items, in the document's order, and the build order. */
export function epicBody(text, { items }, plan, created) {
  const entryOf = index => plan.items.find(entry => entry.index === index), link = index => created.items[index] ? `#${created.items[index]}` : `item ${index}`;
  const list = items.map(({ index }) => {
    const entry = entryOf(index);
    if (entry.built) return `- [x] Item ${index}: already built (${entry.built})`;
    if (entry.existing) return `- [ ] Item ${index}: #${entry.existing} (already open before this epic)`;
    const waits = (entry.blockedBy ?? []).map(link);
    return `- [ ] Item ${index}: ${created.items[index] ? `${link(index)} ` : ""}${entry.title}${waits.length ? ` (after ${waits.join(", ")})` : ""}`;
  });
  const order = buildOrder(plan.items.filter(needsPrd)).map((index, at) => `${at + 1}. ${link(index)}`);
  return text.replace(ITEMS_MARK, () => `## Items\n\n${list.join("\n")}\n\n## Suggested order\n\n${order.join("\n")}`);
}

const runGh = cwd => args => {
  const { status, stdout, stderr, error } = spawnSync("gh", args, { cwd, encoding: "utf8" });
  if (error) throw error;
  return { ok: status === 0, out: stdout.trim(), err: stderr.trim() };
};

/** Creates the epic, then each PRD after the ones it waits for. An open issue with the same title that this folder did not make stops the run: it is a duplicate, or someone else's. */
export function create(folder, repo, extracted, plan, { gh = runGh(folder), log = console.log } = {}) {
  const text = name => readFileSync(join(folder, name), "utf8"), record = join(folder, "created.json");
  const created = existsSync(record) ? JSON.parse(readFileSync(record, "utf8")) : { items: {} };
  const save = () => writeFileSync(record, `${JSON.stringify(created, null, 2)}\n`, { mode: 0o600 });
  const must = args => { const { ok, out, err } = gh(args); if (!ok) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${err}`); return out; };

  const open = JSON.parse(must(["issue", "list", "--repo", repo, "--state", "open", "--limit", "1000", "--json", "number,title"]));
  const todo = buildOrder(plan.items.filter(needsPrd)).map(index => plan.items.find(entry => entry.index === index)).filter(entry => !created.items[entry.index]);
  for (const title of [...(created.epic ? [] : [plan.epic.title]), ...todo.map(entry => entry.title)]) {
    const same = open.find(issue => issue.title === title);
    if (same) throw new Error(`#${same.number} is already open with the title "${title}". Nothing was created. Use it, or change the title.`);
  }

  const issue = (args, keep) => {
    const { ok, out, err } = gh(["issue", "create", "--repo", repo, ...args]);
    // gh can make the issue and then fail on a picture or a link: keep its number, so a second run does not make it again.
    const number = Number(/\/issues\/(\d+)/.exec(`${out}\n${err}`)?.[1]);
    if (number) { keep(number); save(); }
    if (!ok || !number) throw new Error(`gh issue create failed${number ? ` after making #${number}; finish that issue by hand` : ""}: ${err}`);
    return number;
  };
  const writeEpic = () => writeFileSync(join(folder, "epic-body.md"), epicBody(text("epic.md"), extracted, plan, created), { mode: 0o600 });

  writeEpic();
  if (!created.epic) issue(["--title", plan.epic.title, "--label", "Epic", "--body-file", "epic-body.md"], number => { created.epic = number; });
  for (const entry of todo) {
    const body = text(prdFile(entry.index)), item = extracted.items.find(each => each.index === entry.index);
    const pictures = item.images.filter(image => body.includes(`](./${image.file})`)).flatMap(image => ["--attach", `./${image.file}`]);
    const waits = (entry.blockedBy ?? []).map(index => created.items[index]);
    issue(["--title", entry.title, "--label", "PRD", "--parent", String(created.epic), "--body-file", prdFile(entry.index), ...pictures, ...(waits.length ? ["--blocked-by", waits.join(",")] : [])],
      number => { created.items[entry.index] = number; });
    log(`Item ${entry.index}: #${created.items[entry.index]}`);
  }
  writeEpic();
  must(["issue", "edit", String(created.epic), "--repo", repo, "--body-file", "epic-body.md"]);

  const children = JSON.parse(must(["api", "--paginate", "--slurp", `repos/${repo}/issues/${created.epic}/sub_issues?per_page=100`])).flat().map(child => child.number);
  const loose = Object.values(created.items).filter(number => !children.includes(number));
  if (loose.length) throw new Error(`Not under the epic #${created.epic}: ${loose.map(number => `#${number}`).join(", ")}`);
  log(`EPIC COMPLETE: https://github.com/${repo}/issues/${created.epic} with ${children.length} PRDs`);
  return created;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [folder, flag, ...rest] = process.argv.slice(2);
  try {
    if (!folder || (flag && flag !== "--create") || rest.length) throw new Error("Usage: node create-epic.mjs <extract folder> [--create]");
    const json = name => JSON.parse(readFileSync(join(folder, name), "utf8")), extracted = json("items.json"), plan = json("plan.json");
    const problems = draftProblems(extracted, plan, name => existsSync(join(folder, name)) ? readFileSync(join(folder, name), "utf8") : undefined);
    if (problems.length) throw new Error(problems.join("\n"));
    if (flag) {
      const { ok, out, err } = runGh(process.cwd())(["repo", "view", "--json", "nameWithOwner,isPrivate"]);
      if (!ok) throw new Error(`gh repo view failed: ${err}`);
      const { nameWithOwner, isPrivate } = JSON.parse(out);
      if (!isPrivate) throw new Error(`${nameWithOwner} is public. Internal notes and screenshots go to a private repository only.`);
      create(folder, nameWithOwner, extracted, plan);
    } else console.log(`DRAFTS READY: 1 epic, ${plan.items.filter(needsPrd).length} PRDs, ${plan.items.filter(entry => !needsPrd(entry)).length} already built or open. Nothing was created.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
