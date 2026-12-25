#!/usr/bin/env node
/**
 * The owner's review page of a fxp-full-send run (issue #739, Q26). One self-contained HTML file made from the evidence on the PRs: nothing is captured again.
 *
 *   node review-page.mjs --run <name> --pr <n>=<criteria comment URL> [--pr ...] [--staging <version>] [--out <folder>]
 *
 * Reads the newest `### fxp-qa report` and every `### fxp-qa screenshots` / `### fxp-qa demo video` comment after it (else captures inside the report), downloads the images and videos and embeds them.
 * Writes `~/Downloads/<run>-qa-review/index.html` and prints its path. It posts nothing. A capture that cannot be read stops it: a page with holes looks like a pass.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { hasHeading, readCriteria, REPORT_HEADING, fieldOf, tableOf } from "./gate.mjs";

const EVIDENCE = ["### fxp-qa screenshots", "### fxp-qa demo video"];
export const escapeHtml = text => String(text ?? "").replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

/** The newest report and its evidence, which fxp-qa posts after it. */
export function evidenceOf(comments) {
  const reports = comments.map((comment, at) => (hasHeading(comment.body, REPORT_HEADING) ? at : -1)).filter(at => at >= 0);
  if (!reports.length) return { report: null, evidence: [] };
  const report = comments[reports.at(-1)], evidence = comments.slice(reports.at(-1) + 1).filter(comment => EVIDENCE.some(heading => hasHeading(comment.body, heading)));
  // A QA that put its captures in the report itself still has them: without this the page says the change has no screen.
  return { report, evidence: evidence.length || !/user-attachments/.test(report.body) ? evidence : [report] };
}

/** GitHub's own rendered HTML with each signed media URL replaced by embedded data. Signed URLs hold a short-lived token, so none may stay in the file. */
export async function embed(html, load) {
  const sources = [...new Set([...html.matchAll(/https:\/\/private-user-images\.githubusercontent\.com\/[^"'\s<>]+/g)].map(match => match[0]))];
  const data = new Map(await Promise.all(sources.map(async url => [url, await load(url.replaceAll("&amp;", "&"))])));
  let out = html.replace(/<a\b[^>]*href="https:\/\/private-user-images[^"]*"[^>]*>([\s\S]*?)<\/a>/g, "$1");
  for (const [url, value] of data) out = out.replaceAll(url, value);
  if (/private-user-images|[?&]jwt=/.test(out)) throw new Error("a signed URL is still in the page");
  return out;
}

export function page({ run, staging, prs }) {
  const items = prs.flatMap(pr => pr.criteria.map(row => ({ pr: pr.number, issue: pr.issue, id: row.id, criterion: row.criterion })));
  const sections = prs.map(pr => `<section><h2>#${pr.issue} ${escapeHtml(pr.title)}</h2>
<p class="meta"><a href="${escapeHtml(pr.url)}">PR #${pr.number}</a> · tested ${escapeHtml(pr.sha.slice(0, 8))} · ${escapeHtml(pr.model)}</p>
${pr.criteria.map(row => `<article data-key="${pr.number}-${escapeHtml(row.id)}"><div class="row"><div><b>${escapeHtml(row.id)}</b> ${escapeHtml(row.criterion)}
<p class="meta"><span class="result ${row.result === "PASS" ? "pass" : "open"}">QA: ${escapeHtml(row.result)}</span> ${escapeHtml(row.evidence)}</p></div>
<div class="choice" role="group" aria-label="${escapeHtml(row.id)} of PR ${pr.number}"><button type="button" data-verdict="pass" aria-pressed="false">Pass</button><button type="button" data-verdict="fix" aria-pressed="false">Needs Fix</button></div></div>
<textarea hidden rows="3" aria-label="What to fix in ${escapeHtml(row.id)} of PR ${pr.number}" placeholder="What is wrong, and what do you want instead?"></textarea></article>`).join("\n")}
<details open><summary>Evidence</summary>${pr.evidence.join("\n") || "<p>No screenshots or video: this change has no UI.</p>"}</details></section>`).join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(run)} review</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--ink:#171717;--muted:#5c5c5c;--line:#dcdcdc;--card:#f7f7f7;--pass:#116b3a;--fix:#a32a1c}
@media(prefers-color-scheme:dark){:root{--bg:#121212;--ink:#ededed;--muted:#a6a6a6;--line:#353535;--card:#1c1c1c;--pass:#5fd394;--fix:#ff9384}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:1100px;margin:auto;padding:24px 16px 120px}
h1{font-size:26px;margin:0}h2{font-size:20px;margin:40px 0 4px}.meta{color:var(--muted);font-size:14px;margin:4px 0;overflow-wrap:anywhere}a{color:inherit}
article{border-top:1px solid var(--line);padding:12px 0}.row{display:flex;gap:16px;justify-content:space-between;align-items:flex-start}.row>div:first-child{min-width:0}.choice{display:flex;gap:8px;flex:none}
button{font:inherit;min-height:44px;padding:8px 14px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:inherit;cursor:pointer}button:focus-visible,textarea:focus-visible{outline:3px solid #4c8dff;outline-offset:2px}
[data-verdict=pass][aria-pressed=true]{border-color:var(--pass);color:var(--pass);font-weight:600}[data-verdict=fix][aria-pressed=true]{border-color:var(--fix);color:var(--fix);font-weight:600}.result.pass{color:var(--pass)}.result.open{color:var(--fix)}
textarea{width:100%;margin-top:8px;padding:10px;font:inherit;background:var(--card);color:inherit;border:1px solid var(--line);border-radius:8px}
details{margin-top:12px;overflow-x:auto}summary{cursor:pointer;min-height:32px}details img,details video{max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px}details table{border-collapse:collapse}details td,details th{border:1px solid var(--line);padding:6px;vertical-align:top}
footer{position:fixed;inset:auto 0 0;background:var(--bg);border-top:1px solid var(--line);padding:12px 16px;display:flex;gap:16px;justify-content:center;align-items:center}
@media(max-width:640px){.row{flex-direction:column}footer{justify-content:space-between}}
</style></head><body><main><h1>${escapeHtml(run)} review</h1><p class="meta">${prs.length} PR${prs.length === 1 ? "" : "s"}${staging ? ` · staging ${escapeHtml(staging)}` : ""}</p>
${sections}</main><footer><span id="count" role="status"></span><button type="button" id="copy" disabled>Copy Prompt</button></footer>
<script type="application/json" id="items">${JSON.stringify(items).replace(/</g, "\\u003c")}</script>
<script>
const items=JSON.parse(document.getElementById("items").textContent),KEY="fxp-review:"+document.title,count=document.getElementById("count"),copy=document.getElementById("copy");
let state={};try{state=JSON.parse(localStorage.getItem(KEY))||{}}catch{}
const keyOf=item=>item.pr+"-"+item.id;
function prompt(){const fixes=items.filter(item=>state[keyOf(item)]?.verdict==="fix"),lines=["/fxp-full-send fixes",""];
for(const issue of new Set(fixes.map(item=>item.issue))){lines.push("Issue #"+issue);for(const item of fixes.filter(row=>row.issue===issue))lines.push("- PR #"+item.pr+" "+item.id+" ("+item.criterion+"): "+state[keyOf(item)].note.trim().replace(/\\s*\\n\\s*/g," / "));lines.push("")}return lines.join("\\n").trim()}
function draw(){for(const card of document.querySelectorAll("article")){const saved=state[card.dataset.key]||{};for(const button of card.querySelectorAll("button"))button.setAttribute("aria-pressed",String(button.dataset.verdict===saved.verdict));const note=card.querySelector("textarea");note.hidden=saved.verdict!=="fix";if(note.value!==(saved.note||""))note.value=saved.note||""}
const all=items.map(item=>state[keyOf(item)]||{}),fixes=all.filter(item=>item.verdict==="fix"),empty=fixes.filter(item=>!(item.note||"").trim()).length;
count.textContent=all.filter(item=>item.verdict==="pass").length+" pass, "+fixes.length+" to fix, "+all.filter(item=>!item.verdict).length+" open"+(empty?". Say what to fix in "+empty+".":"");copy.disabled=!fixes.length||empty>0;
try{localStorage.setItem(KEY,JSON.stringify(state))}catch{}}
document.addEventListener("click",event=>{const button=event.target.closest("[data-verdict]");if(!button)return;const card=button.closest("article"),saved=state[card.dataset.key]||{};state[card.dataset.key]={note:saved.note||"",verdict:saved.verdict===button.dataset.verdict?undefined:button.dataset.verdict};draw();if(button.dataset.verdict==="fix"&&state[card.dataset.key].verdict)card.querySelector("textarea").focus()});
document.addEventListener("input",event=>{const card=event.target.closest("article");if(card){state[card.dataset.key]={...state[card.dataset.key],note:event.target.value};draw()}});
copy.addEventListener("click",async()=>{const text=prompt();let done=false;try{await navigator.clipboard.writeText(text);done=true}catch{const area=document.createElement("textarea");area.value=text;document.body.append(area);area.select();done=document.execCommand("copy");area.remove()}copy.textContent=done?"Copied":"Copy failed";setTimeout(()=>{copy.textContent="Copy Prompt"},2000)});
draw();
</script></body></html>`;
}

async function main(args) {
  const options = { pr: [] };
  for (let i = 0; i < args.length; i += 2) { const name = args[i].replace(/^--/, ""); if (name === "pr") options.pr.push(args[i + 1]); else options[name] = args[i + 1]; }
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(options.run ?? "") || !options.pr.length) throw new Error("use: --run <letters-digits-hyphens> --pr <n>=<criteria comment URL>");
  const gh = (...rest) => JSON.parse(execFileSync("gh", ["api", ...rest], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));
  const load = async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`a capture could not be downloaded (${response.status})`);
    return `data:${(response.headers.get("content-type") ?? "application/octet-stream").split(";")[0]};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
  };
  const prs = [];
  for (const entry of options.pr) {
    const match = /^(\d+)=https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)#issuecomment-(\d+)$/.exec(entry);
    if (!match) throw new Error(`--pr ${entry}: use <n>=<criteria comment URL>`);
    const [, number, repo, issue, comment] = match, pr = gh(`repos/${repo}/pulls/${number}`), criteria = readCriteria(gh(`repos/${repo}/issues/comments/${comment}`).body);
    if (criteria.problems.length) throw new Error(criteria.problems.join(" "));
    const comments = gh("--paginate", "--slurp", "-H", "Accept: application/vnd.github.full+json", `repos/${repo}/issues/${number}/comments?per_page=100`).flat();
    const { report, evidence } = evidenceOf(comments), rows = tableOf(report?.body, ["id", "result", "evidence"]);
    if (!rows) throw new Error(`PR #${number} has no QA report with a criteria table`);
    const embedded = [];
    for (const item of evidence) {
      const html = await embed(item.body_html, load);
      if (/user-attachments/.test(item.body) && !html.includes("data:")) throw new Error(`PR #${number}: the captures could not be embedded`);
      embedded.push(html);
    }
    prs.push({ number: Number(number), issue: Number(issue), title: pr.title, url: pr.html_url, sha: fieldOf(report.body, "Tested SHA") ?? "", model: fieldOf(report.body, "QA model") ?? "", evidence: embedded,
      criteria: criteria.rows.map(row => { const found = rows.find(other => other.id === row.id); return { ...row, result: found?.result.replace(/[*`_]/g, "") ?? "MISSING", evidence: found?.evidence ?? "" }; }) });
  }
  const folder = options.out ?? join(homedir(), "Downloads", `${options.run}-qa-review`), file = join(folder, "index.html");
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, page({ run: options.run, staging: options.staging, prs }));
  console.log(file);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch(error => { console.error(`No review page: ${error.message}`); process.exitCode = 1; });
