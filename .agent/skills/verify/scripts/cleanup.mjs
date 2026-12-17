#!/usr/bin/env node
// Stops the dev server launch.mjs started in this worktree (its process group only) and removes the run state. Never touches evidence.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/cleanup.mjs [--unseed]
// --unseed also removes the payment-flow seed players from the local D1 (the verify admin stays; launch resets its password).
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO, groupAlive, listenerGroups, parseArgs, readState, stateDir } from "./lib.mjs";

const options = parseArgs(process.argv.slice(2), ["unseed"]);
const state = readState();
if (state && groupAlive(state.pgid)) {
  process.kill(-state.pgid, "SIGTERM");
  for (let i = 0; i < 50 && groupAlive(state.pgid); i++) await new Promise(done => setTimeout(done, 200));
  if (groupAlive(state.pgid)) process.kill(-state.pgid, "SIGKILL");
  await new Promise(done => setTimeout(done, 500));
  console.log(`Stopped process group ${state.pgid}.`);
} else console.log(state ? "Server already gone." : "Nothing started by launch.mjs in this worktree.");
if (state) {
  const { groups } = listenerGroups(state.port);
  console.log(groups.includes(state.pgid) ? `FAIL port ${state.port} still held by group ${state.pgid}` : `Port ${state.port}: no listener of ours${groups.length ? ` (others: ${groups.join(", ")}, left alone)` : ""}.`);
}
if (options.unseed) {
  const run = spawnSync("pnpm", ["--filter", "@fxp/portal", "payments:seed", "--clear"], { cwd: REPO, encoding: "utf8" });
  console.log(run.status === 0 ? "Removed the payment-flow seed players from the local D1." : `payments:seed --clear failed (exit ${run.status})`);
}
rmSync(stateDir(), { recursive: true, force: true });
console.log(`Removed run state ${stateDir()}.`);
const evidence = process.env.FXP_VERIFY_EVIDENCE ?? join(tmpdir(), "fxp-verify-evidence");
console.log(existsSync(evidence) ? `Evidence kept: ${evidence} (${readdirSync(evidence).length} runs)` : `No evidence at ${evidence}.`);
