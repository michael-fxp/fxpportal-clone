/**
 * Merge gate rules (issue #739, Q1, Q2, Q4, Q22). Pure: text and facts in, a list of blockers out. `merge-gate.mjs` reads GitHub and git and calls this.
 * A blocker is a sentence that says what is wrong and what to do. No blocker = the PR may be squash-merged.
 */
import { createHash } from "node:crypto";

export const CRITERIA_HEADING = "### Acceptance criteria", REPORT_HEADING = "### fxp-qa report", REVIEW_HEADING = "### Risk review";
/** Q4: the QA models in order. Another entry runs only when the one before it failed as a tool. */
export const FIRST_QA_MODEL = "gemini-4-neon";
/** The `QA model:` line starts with that model, with or without a provider prefix. A mention later in the line is not the model. */
const FIRST_QA_LINE = new RegExp(`^(?:\\S*/)?${FIRST_QA_MODEL}(?![\\w-])`, "i");

/** Q22: deployed code that touches sign-in, access, money, migrations or personal data. Tests, docs, skills and the demo apps are not. */
const DEPLOYED = /^(apps|packages)\//, NOT_DEPLOYED = /^apps\/demo-|(^|\/)(tests?|e2e|docs|fixtures|__snapshots__)\/|\.(test|spec)\.[cm]?[jt]sx?$|\.md$/;
const RISKS = [
  ["migrations", /(^|\/)migrations\//i],
  ["sign-in", /auth|sign-?in|login|session|password|credential|token|invit|(^|\/)launch/i],
  ["access", /permission|access|proxy\.|middleware|gate|role|security|secret/i],
  ["money", /payment|price|pricing|invoice|billing|airwallex|zoho|revolut|refund|instal?ment|plan-|card-(link|request)|upgrade|approvals?/i],
  ["personal data", /privacy|retention|purge|guardian|parent|contact|player-(import|detail|accounts?|profile)|onboarding|registration|ghl|redact|export|users?(\/|\.|-)/i],
];
export function risksOf(files) {
  const deployed = files.filter(file => DEPLOYED.test(file) && !NOT_DEPLOYED.test(file));
  return RISKS.filter(([, pattern]) => deployed.some(file => pattern.test(file))).map(([name]) => name);
}

/** Q23, Q24: what the staging release deploys. `shared` is built into the portal. */
const WORKER = /^apps\/(portal|portal-search-engine|portal-chat|welcome-pdf|cv-info-redact|ghl-contact-sync|shared)\//;
export const deploysOf = files => files.some(file => WORKER.test(file) && !NOT_DEPLOYED.test(file));
const higher = (a, b) => { const [x, y] = [a, b].map(version => String(version).split(".").map(Number)); const at = [0, 1, 2].find(i => x[i] !== y[i]); return at !== undefined && x[at] > y[at]; };
const MIGRATION = /^(.*\/migrations)\/(\d+)[^/]*\.sql$/;
/** Q23: the version and the migration numbers are final. landing: { versions: { main, head }, changes: [{ status, file }] against main, mainFiles: every path on main } */
export function landingProblems({ versions, changes, mainFiles }) {
  const problems = [], used = new Map();
  if (deploysOf(changes.map(change => change.file)) && !higher(versions.head, versions.main)) problems.push(`This PR changes deployed code, but the version in apps/portal/package.json is ${versions.head} and main has ${versions.main}. Raise it, then run the check and QA again.`);
  for (const file of mainFiles) { const match = MIGRATION.exec(file); if (match) used.set(match[1], Math.max(used.get(match[1]) ?? 0, Number(match[2]))); }
  const taken = new Set();
  for (const { status, file } of changes) {
    const match = MIGRATION.exec(file);
    if (!match) continue;
    if (status !== "A") { problems.push(`${file} is already on main and may have run on staging. Do not change, rename or delete it; add a new migration.`); continue; }
    const key = `${match[1]}/${Number(match[2])}`, highest = used.get(match[1]) ?? 0;
    if (Number(match[2]) <= highest) problems.push(`${file} must have a number above ${highest}, the highest on main.`);
    if (taken.has(key)) problems.push(`${file} has the same number as another new migration.`);
    taken.add(key);
  }
  return problems;
}

/** The model's maker. Two models of one maker count as one family. */
export function familyOf(model) {
  const name = String(model ?? "").toLowerCase();
  if (/claude|opus|sonnet|haiku|fable/.test(name)) return "anthropic";
  if (/gemini|antigravity/.test(name)) return "google";
  if (/gpt|codex|\bo\d/.test(name)) return "openai";
  if (/grok/.test(name)) return "xai";
  return null;
}

const splitRow = line => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, "|"));
/** The rows of the first Markdown table whose header starts with these names, as objects keyed by the lower-case header. Null when there is no such table. */
export function tableOf(text, headers) {
  const lines = String(text ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].trim().startsWith("|") || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) continue;
    const names = splitRow(lines[i]).map(name => name.toLowerCase());
    if (!headers.every((header, at) => names[at] === header)) continue;
    const rows = [];
    for (let j = i + 2; j < lines.length && lines[j].trim().startsWith("|"); j++) {
      const cells = splitRow(lines[j]);
      rows.push(Object.fromEntries(names.map((name, at) => [name, cells[at] ?? ""])));
    }
    return rows;
  }
  return null;
}
/** `Name: value` on its own line (a list dash and bold or code marks are ignored). */
export function fieldOf(text, name) {
  const line = String(text ?? "").split(/\r?\n/).map(row => row.replace(/[*`]/g, "").replace(/^\s*-\s+/, "").trim()).find(row => row.toLowerCase().startsWith(`${name.toLowerCase()}:`));
  return line === undefined ? null : line.slice(name.length + 1).trim();
}
export const hasHeading = (text, heading) => String(text ?? "").split(/\r?\n/).some(line => line.trim() === heading || line.trim().startsWith(`${heading}:`) || line.trim().startsWith(`${heading} `));

/** The Technical Writer's criteria. The hash covers the table only, so a note under it can change and a criterion cannot. */
export function readCriteria(body) {
  const rows = tableOf(body, ["id", "criterion", "check"]);
  if (!rows?.length) return { rows: [], hash: null, problems: [`The criteria comment has no table "| ID | Criterion | Check |".`] };
  const problems = [], seen = new Set();
  for (const row of rows) {
    if (!/^AC\d+[a-z]?$/.test(row.id)) problems.push(`Criterion "${row.id}" needs an ID such as AC1.`);
    if (seen.has(row.id)) problems.push(`Criterion ${row.id} is in the table twice.`);
    seen.add(row.id);
    if (!row.criterion) problems.push(`Criterion ${row.id} is empty.`);
    if (!/^local$/i.test(row.check) && !/^external:\s*\S+/i.test(row.check)) problems.push(`Criterion ${row.id}: Check must be "local" or "external: <system>", not "${row.check}".`);
  }
  return { rows, hash: createHash("sha256").update(rows.map(row => [row.id, row.criterion, row.check].join("\u0000")).join("\n")).digest("hex").slice(0, 16), problems };
}

const SHA = /^[0-9a-f]{40}$/;
/** A named test or command in backticks, a capture file, or a time in the video. */
const PROOF = /`[^`]{3,}`|[\w-]+\.(png|jpe?g|webp|mp4|webm|txt|json|log)\b|\b\d{1,2}:\d{2}\b/i;
const resultOf = row => row.result.replace(/[*`_]/g, "").trim().toUpperCase();

/**
 * facts: {
 *   head, criteria (comment body), criteriaHash (recorded before the build), files (changed paths),
 *   comments: [{ body, createdAt }] in order, developerModel,
 *   mainMerged: head contains origin/main, landing: see landingProblems,
 *   isAncestor: (sha, of = head) => sha is an ancestor of that commit (or the commit itself),
 *   prFilesAt: (sha) => the paths the PR had changed at its own commit `sha`, or null when the commit is not on the branch or is already on origin/main,
 *   carried: null when the tested SHA is the head, else { samePatch, overlap: string[] } for the commits that came after it
 * }
 */
export function evaluate(facts) {
  const blockers = [], notes = [], external = [];
  const block = text => { blockers.push(text); };
  const criteria = readCriteria(facts.criteria);
  criteria.problems.forEach(block);
  if (criteria.hash && criteria.hash !== facts.criteriaHash) block(`The criteria changed since the build started (recorded ${facts.criteriaHash || "nothing"}, now ${criteria.hash}). Only the Technical Writer corrects them, with the old text and the reason; then record the new hash.`);
  if (!facts.mainMerged) block("The branch does not contain the current origin/main. Merge it, run the check and push.");

  landingProblems(facts.landing).forEach(block);

  const reports = facts.comments.filter(comment => hasHeading(comment.body, REPORT_HEADING));
  const report = reports.at(-1);
  if (!report) block(`No "${REPORT_HEADING}" comment on the PR. Run fxp-qa on ${facts.head}.`);
  else {
    const tested = fieldOf(report.body, "Tested SHA")?.toLowerCase() ?? "", rows = tableOf(report.body, ["id", "result", "evidence"]);
    if (!SHA.test(tested)) block(`The QA report has no "Tested SHA: <40 characters>" line.`);
    else if (tested !== facts.head) {
      if (!facts.isAncestor(tested)) block(`QA tested ${tested.slice(0, 8)}, which is not in this branch. Run fxp-qa on ${facts.head}.`);
      else if (!facts.carried?.samePatch) block(`The PR's own changes differ from what QA tested (${tested.slice(0, 8)}). Run fxp-qa on ${facts.head}.`);
      else if (facts.carried.overlap.length) block(`main changed files this PR also changes since QA: ${facts.carried.overlap.join(", ")}. Run fxp-qa on ${facts.head}.`);
      else notes.push(`QA ran on ${tested.slice(0, 8)}; only main was merged since, in other files. Confirm that the PR relies on none of them.`);
    }

    if (!rows?.length) block(`The QA report has no table "| ID | Result | Evidence |".`);
    else {
      for (const { id, check } of criteria.rows) {
        const found = rows.filter(row => row.id === id), row = found[0];
        if (found.length !== 1) { block(found.length ? `${id} is in the QA table ${found.length} times.` : `${id} is missing from the QA table.`); continue; }
        const result = resultOf(row);
        if (result === "PASS") { if (!PROOF.test(row.evidence)) block(`${id} is PASS without proof. Name the test or command in backticks, the capture file or the video time.`); }
        else if (result === "FAIL") block(`${id} failed: ${row.evidence || "no evidence given"}.`);
        else if (result === "NOT CHECKED") {
          if (/^local$/i.test(check)) block(`${id} is not checked, but it can be checked locally. Check it.`);
          else if (!row.evidence) block(`${id} is not checked and gives no reason.`);
          else external.push(`${id}: ${row.evidence}`);
        } else block(`${id} has the result "${row.result}". Use PASS, FAIL or NOT CHECKED.`);
      }
      const known = new Set(criteria.rows.map(row => row.id));
      for (const row of rows) if (!known.has(row.id)) block(`The QA table has ${row.id || "a row without an ID"}, which is not one of the criteria.`);
    }

    const model = fieldOf(report.body, "QA model");
    if (!model) block(`The QA report has no "QA model:" line.`);
    else if (!FIRST_QA_LINE.test(model) && !fieldOf(report.body, "Model switch")) block(`QA ran on ${model}, not ${FIRST_QA_MODEL}. Add "Model switch: <model> failed as a tool: <error>".`);
    // Q4: a FAIL never changes the model. The same commit judged FAIL by one model and later passed by another is shopping for a verdict.
    for (const earlier of reports.slice(0, -1)) {
      const before = fieldOf(earlier.body, "QA model");
      if (model && before && before.toLowerCase() !== model.toLowerCase() && fieldOf(earlier.body, "Tested SHA")?.toLowerCase() === tested
        && tableOf(earlier.body, ["id", "result", "evidence"])?.some(row => resultOf(row) === "FAIL")) block(`${before} said FAIL on ${tested.slice(0, 8)} and ${model} judged the same commit again. Fix the failure instead.`);
    }
  }

  const risks = risksOf(facts.files);
  if (risks.length) {
    const review = facts.comments.filter(comment => hasHeading(comment.body, REVIEW_HEADING)).at(-1);
    if (!review) block(`This PR touches ${risks.join(", ")}: it needs a "${REVIEW_HEADING}" by a model of another family than the developer's.`);
    else {
      const reviewer = fieldOf(review.body, "Reviewer model"), reviewed = fieldOf(review.body, "Reviewed SHA")?.toLowerCase() ?? "";
      const mine = familyOf(facts.developerModel), theirs = familyOf(reviewer);
      if (!mine) block(`Unknown developer model "${facts.developerModel ?? ""}".`);
      if (!theirs) block(`The risk review names no known "Reviewer model:".`);
      else if (theirs === mine) block(`The risk reviewer (${reviewer}) is of the developer's own model family.`);
      const seen = SHA.test(reviewed) ? facts.prFilesAt(reviewed) : null;
      if (!seen) block(`The risk review has no "Reviewed SHA:" that is one of this PR's own commits.`);
      else {
        const unseen = risks.filter(risk => !risksOf(seen).includes(risk));
        if (unseen.length) block(`The reviewed commit ${reviewed.slice(0, 8)} had no ${unseen.join(", ")} change. Get a risk review of the head.`);
      }
      if (report && review.createdAt > report.createdAt) block("The risk review came after QA. Run fxp-qa again on the reviewed code.");
      const found = tableOf(review.body, ["file", "failing scenario", "resolution"]);
      if (!found?.length && !/^none\.?$/i.test(fieldOf(review.body, "Blockers") ?? "")) block(`The risk review says neither "Blockers: none" nor lists them in "| File | Failing scenario | Resolution |".`);
      for (const row of found ?? []) {
        if (!/:\d+/.test(row.file) || !row["failing scenario"]) { notes.push(`Risk review: "${row.file}" has no line or no failing scenario, so it does not block.`); continue; }
        const fixed = /^fixed in `?([0-9a-f]{40})`?/i.exec(row.resolution)?.[1]?.toLowerCase();
        const fixedAfterReview = () => fixed !== reviewed && facts.isAncestor(reviewed, fixed) && facts.isAncestor(fixed);
        if (fixed ? !fixedAfterReview() : !/^refuted by `[^`]{3,}`/i.test(row.resolution)) block(`Risk review blocker ${row.file} is open. Resolution must be "fixed in <40-character SHA>", a commit of this branch after the reviewed one, or "refuted by \`<test>\`".`);
      }
    }
  }
  return { ok: blockers.length === 0, blockers, notes, external, risks, deploys: deploysOf(facts.files), criteriaHash: criteria.hash };
}
