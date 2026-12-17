#!/usr/bin/env node
// Starts the portal for verification in this worktree, from an empty local D1 if need be: install, migrate, seed, dev server in no-key mode, ready check.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs [--port 3100] [--no-seed]
// Idempotent: a server this script already started here is reused. Prints READY <url> when the admin can sign in. Exit 0 ready, 1 failed, 3 refused.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_EMAIL, DEFAULT_PORT, PORTAL, REPO, adminPassword, gitHead, groupAlive, keyPresent, listenerGroups, parseArgs, readState, refuseOrExit, stateDir, statePath } from "./lib.mjs";

const argv = process.argv.slice(2);
refuseOrExit(argv);
const options = parseArgs(argv, ["no-seed"]);
const port = Number(options.port ?? DEFAULT_PORT);
const fail = (message, code = 1) => { console.error(message); process.exit(code); };
const step = message => console.log(`- ${message}`);

if (keyPresent()) fail("Refusing: a dotenvx key is present (apps/portal/.env.keys or DOTENV_PRIVATE_KEY*). With it the dev server talks to live GHL, mail and payments. Run in a worktree without the key (see .agent/skills/fxp-qa/SKILL.md Rules).", 3);

const existing = readState();
if (existing && groupAlive(existing.pgid)) {
  console.log(`READY http://localhost:${existing.port} (already started by launch.mjs, pgid ${existing.pgid}; run doctor.mjs to check it)`);
  process.exit(0);
}
if (existing) { step("removing the state of a server that is gone"); rmSync(stateDir(), { recursive: true, force: true }); }
if (listenerGroups(port).listening) fail(`Port ${port} is taken by a process this script did not start. Pass --port <free port>; never stop someone else's server.`, 3);

const run = (label, command, args, opts = {}) => {
  step(label);
  const result = spawnSync(command, args, { cwd: REPO, encoding: "utf8", ...opts });
  if (result.status !== 0) fail(`${label} failed (exit ${result.status}):\n${(result.stderr || result.stdout || "").split("\n").slice(-15).join("\n")}`);
  return result.stdout;
};
if (!existsSync(join(REPO, "node_modules")) || !existsSync(join(PORTAL, "node_modules/.bin/wrangler"))) run("pnpm install", "pnpm", ["install", "--frozen-lockfile", "--prefer-offline"]);
run("local D1 migrations (portal-db-local)", "pnpm", ["--filter", "@fxp/portal", "db:migrate:local"]);

mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
const passwordFile = join(stateDir(), "admin.password");
if (!existsSync(passwordFile)) writeFileSync(passwordFile, randomBytes(12).toString("base64url"), { mode: 0o600 });
const cronSecret = randomBytes(16).toString("hex");
writeFileSync(join(stateDir(), "cron.secret"), cronSecret, { mode: 0o600 });
if (!options["no-seed"]) {
  const env = { ...process.env, VERIFY_PASSWORD: adminPassword() };
  run(`seed ${ADMIN_EMAIL}`, "pnpm", ["--filter", "@fxp/portal", "exec", "tsx", join(REPO, ".agent/skills/verify/scripts/seed-admin.mts")], { env });
  // payments:seed prints the password: its output is kept off the terminal.
  run("seed payment-flow players pay-<state>@example.test (same password, admin is funds reviewer)", "pnpm", ["--filter", "@fxp/portal", "payments:seed", "--reviewer", ADMIN_EMAIL, "--password", adminPassword()], { env });
}

const log = join(stateDir(), "server.log"), base = `http://localhost:${port}`;
/** Starts dev-no-key.sh in its own process group (cleanup.mjs stops that group only) and waits for /login. Answers the group id and the last /login status. */
async function start() {
  step(`dev server on port ${port} (no-key mode, MAIL_CAPTURE=text), log ${log}`);
  const out = openSync(log, "a");
  const child = spawn("bash", [join(REPO, ".agent/skills/fxp-qa/scripts/dev-no-key.sh")], {
    cwd: REPO, detached: true, stdio: ["ignore", out, out],
    env: { ...process.env, PORT: String(port), MAIL_CAPTURE: "text", SYNC_CRON_SECRET: cronSecret },
  });
  child.unref();
  writeFileSync(statePath(), JSON.stringify({ port, pgid: child.pid, head: gitHead(), mode: "no-key", startedAt: new Date().toISOString(), log }, null, 2));
  const deadline = Date.now() + 240_000;
  let status = 0;
  while (Date.now() < deadline && groupAlive(child.pid)) {
    status = await fetch(`${base}/login`).then(res => res.status).catch(() => 0);
    if (status === 200) break;
    await new Promise(done => setTimeout(done, 1000));
  }
  return { pgid: child.pid, status };
}
const signInStatus = () => fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ email: ADMIN_EMAIL, password: adminPassword() }) }).then(res => res.status).catch(() => 0);
const NOTICE = /Retry the same command to continue/g, notices = () => existsSync(log) ? (readFileSync(log, "utf8").match(NOTICE) ?? []).length : 0;
let pgid, login = 0, signIn = 0;
for (let attempt = 1; attempt <= 2; attempt++) {
  const before = notices();
  ({ pgid, status: login } = await start());
  if (login === 200) signIn = await signInStatus();
  if (login === 200 && signIn === 200) await new Promise(done => setTimeout(done, 5000)); // the notice can still stop the server right after the first pages
  if (login === 200 && signIn === 200 && groupAlive(pgid) && notices() === before) break;
  // Next 16 stops `next dev` once under a coding agent to show an upgrade notice ("Retry the same command to continue"), sometimes after the first page answered,
  // and lets a retry within 5 minutes through. Retry once when this attempt printed that notice.
  if (attempt === 1 && notices() > before) {
    try { process.kill(-pgid, "SIGTERM"); } catch { /* already gone */ }
    await new Promise(done => setTimeout(done, 1000));
    step("next dev stopped for its upgrade notice; starting it again as the notice allows");
    continue;
  }
  break;
}
if (login !== 200) fail(`Not ready: /login answered ${login || "nothing"} within 240 s. Read ${log}, then run cleanup.mjs.`);
if (signIn !== 200 || !groupAlive(pgid)) fail(`Not usable: admin sign-in answered ${signIn}${groupAlive(pgid) ? "" : " and the server exited"}. ${options["no-seed"] ? "Run without --no-seed. " : ""}Read ${log}, then run cleanup.mjs.`);
console.log(`READY ${base} (admin ${ADMIN_EMAIL}, password in ${passwordFile}; players pay-<state>@example.test share it)`);
