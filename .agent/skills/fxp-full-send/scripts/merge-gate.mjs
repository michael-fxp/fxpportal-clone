#!/usr/bin/env node
/**
 * The merge gate of fxp-full-send (issue #739). Read only: it never merges, comments or pushes.
 *
 *   node merge-gate.mjs hash  --criteria <issue comment URL>
 *   node merge-gate.mjs check --pr <n> --criteria <issue comment URL> --criteria-hash <hash> --developer-model <model>
 *
 * Exit 0: `GATE OPEN` and the SHA to merge with `--match-head-commit`. Exit 1: `GATE CLOSED` and every blocker. Exit 2: it could not decide; treat it as closed.
 */
import { execFileSync } from "node:child_process";
import { evaluate, fieldOf, hasHeading, readCriteria, REPORT_HEADING } from "./gate.mjs";

const [mode, ...rest] = process.argv.slice(2), options = {};
for (let i = 0; i < rest.length; i += 2) options[rest[i].replace(/^--/, "")] = rest[i + 1];
const run = (command, args, input) => execFileSync(command, args, { encoding: "utf8", input, maxBuffer: 256 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
const git = (...args) => run("git", args).trim();
const ok = (...args) => { try { run("git", args); return true; } catch (error) { if (error.status === 1) return false; throw error; } };
const need = name => { if (!options[name]) throw new Error(`--${name} is required`); return options[name]; };

function criteriaBody() {
  const match = /github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/\d+#issuecomment-(\d+)$/.exec(need("criteria"));
  if (!match) throw new Error("--criteria must be the URL of an issue comment (…/issues/<n>#issuecomment-<id>)");
  return JSON.parse(run("gh", ["api", `repos/${match[1]}/issues/comments/${match[2]}`])).body;
}
/** The PR's own change, whatever main it sits on. */
const patchOf = (base, sha) => run("git", ["patch-id", "--stable"], run("git", ["diff", "--no-ext-diff", "--no-textconv", "--full-index", "--binary", base, sha])).split(" ")[0];
const namesOf = (from, to) => git("diff", "--name-only", "--no-renames", from, to).split("\n").filter(Boolean);

try {
  if (mode === "hash") {
    const { hash, problems, rows } = readCriteria(criteriaBody());
    if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
    console.log(`${hash} (${rows.length} criteria)`);
  } else if (mode === "check") {
    const number = need("pr"), hash = need("criteria-hash"), developerModel = need("developer-model"), criteria = criteriaBody();
    const pr = JSON.parse(run("gh", ["pr", "view", number, "--json", "headRefOid,baseRefName,state,isDraft,mergeable"]));
    if (pr.state !== "OPEN" || pr.isDraft) throw new Error(`PR #${number} is ${pr.isDraft ? "a draft" : pr.state.toLowerCase()}`);
    if (pr.baseRefName !== "main") throw new Error(`PR #${number} does not target main`);
    const head = pr.headRefOid;
    run("git", ["fetch", "--quiet", "origin", "+refs/heads/main:refs/remotes/origin/main", `refs/pull/${number}/head`]);
    const comments = JSON.parse(run("gh", ["api", "--paginate", "--slurp", `repos/{owner}/{repo}/issues/${number}/comments?per_page=100`])).flat()
      .map(comment => ({ body: comment.body, createdAt: comment.created_at })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const known = sha => { try { run("git", ["cat-file", "-e", `${sha}^{commit}`]); return true; } catch { return false; } };
    const isAncestor = (sha, of = head) => known(sha) && known(of) && ok("merge-base", "--is-ancestor", sha, of);
    const prFilesAt = sha => isAncestor(sha) && !isAncestor(sha, "origin/main") ? namesOf(git("merge-base", "origin/main", sha), sha) : null;
    const base = git("merge-base", "origin/main", head), files = namesOf(base, head);
    const tested = fieldOf(comments.filter(comment => hasHeading(comment.body, REPORT_HEADING)).at(-1)?.body, "Tested SHA")?.toLowerCase();
    let carried = null;
    if (tested && /^[0-9a-f]{40}$/.test(tested) && tested !== head && isAncestor(tested)) {
      const testedBase = git("merge-base", "origin/main", tested), fromMain = new Set(namesOf(testedBase, base));
      carried = { samePatch: patchOf(testedBase, tested) === patchOf(base, head), overlap: files.filter(file => fromMain.has(file)) };
    }
    const versionAt = ref => JSON.parse(git("show", `${ref}:apps/portal/package.json`)).version;
    const landing = {
      versions: { main: versionAt("origin/main"), head: versionAt(head) },
      changes: git("diff", "--name-status", "--no-renames", base, head).split("\n").filter(Boolean).map(line => { const [status, file] = line.split("\t"); return { status, file }; }),
      mainFiles: git("ls-tree", "-r", "--name-only", "origin/main", "--", "apps").split("\n"),
    };
    const result = evaluate({ head, landing, criteria, criteriaHash: hash, files, comments, developerModel, isAncestor, prFilesAt, carried, mainMerged: ok("merge-base", "--is-ancestor", "origin/main", head) });
    if (pr.mergeable === "CONFLICTING") { result.ok = false; result.blockers.push("GitHub reports a merge conflict."); }
    console.log(`${result.ok ? "GATE OPEN" : "GATE CLOSED"}  PR #${number}  ${head}`);
    if (result.risks.length) console.log(`Risk: ${result.risks.join(", ")}`);
    result.blockers.forEach(text => console.log(`BLOCK  ${text}`));
    result.notes.forEach(text => console.log(`NOTE   ${text}`));
    result.external.forEach(text => console.log(`UNCHECKED (put in the final report)  ${text}`));
    console.log(`DEPLOY ${result.deploys ? "yes: deploy staging after the merge" : "no: nothing deployed changes"}`);
    if (result.ok) console.log(`Merge: gh pr merge ${number} --squash --match-head-commit ${head}`);
    process.exitCode = result.ok ? 0 : 1;
  } else throw new Error("use: hash | check");
} catch (error) {
  console.error(`GATE UNDECIDED (treat as closed): ${String(error.stderr || error.message).trim()}`);
  process.exitCode = 2;
}
