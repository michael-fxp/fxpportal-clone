#!/usr/bin/env node
// Is this instance worth driving? Read-only apart from the sign-in session it opens.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/doctor.mjs                       local server from launch.mjs
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/doctor.mjs --target staging [--email-file F --password-file F]
// Prints one line per check and exit 0 when every check passes, 1 otherwise, 3 refused.
import { spawnSync } from "node:child_process";
import { ADMIN_EMAIL, PORTAL, STAGING_URL, adminPassword, gitHead, groupAlive, listenerGroups, parseArgs, readState, refuseOrExit } from "./lib.mjs";

const argv = process.argv.slice(2);
refuseOrExit(argv);
const options = parseArgs(argv);
const target = options.target ?? "local";
const rows = [];
const check = (name, ok, detail) => { rows.push(ok); console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`); };
const signInStatus = async (base, email, password) => fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ email, password }) }).then(res => res.status).catch(() => 0);
const health = async base => fetch(`${base}/api/health`).then(async res => ({ status: res.status, body: await res.json().catch(() => null) })).catch(() => ({ status: 0, body: null }));

if (target === "local") {
  const state = readState();
  if (!state) { check("state", false, "no server from launch.mjs in this worktree: run launch.mjs"); process.exit(1); }
  const base = `http://localhost:${state.port}`;
  check("process", groupAlive(state.pgid), `process group ${state.pgid} ${groupAlive(state.pgid) ? "alive" : "gone"}`);
  const { groups } = listenerGroups(state.port);
  check("port owned", groups.includes(state.pgid), `port ${state.port} listeners in groups [${groups.join(", ")}], ours ${state.pgid}`);
  const head = gitHead();
  check("build", true, head === state.head ? `HEAD ${head.slice(0, 8)} as at launch` : `HEAD moved ${state.head.slice(0, 8)} -> ${head.slice(0, 8)} since launch (next dev hot-reloads code; restart after a migration or env change)`);
  const migrations = spawnSync(`${PORTAL}/node_modules/.bin/wrangler`, ["d1", "migrations", "list", "portal-db-local", "--local"], { cwd: PORTAL, encoding: "utf8" });
  check("migrations", /No migrations to apply/.test(migrations.stdout), /No migrations to apply/.test(migrations.stdout) ? "local D1 has every migration" : "pending migrations: rerun launch.mjs after cleanup.mjs");
  const h = await health(base);
  check("health", h.status === 200 && h.body?.environment === "local", `/api/health ${h.status} ${JSON.stringify(h.body)}`);
  const login = await fetch(`${base}/login`).then(res => res.status).catch(() => 0);
  check("login page", login === 200, `/login ${login}`);
  const signIn = await signInStatus(base, ADMIN_EMAIL, adminPassword());
  check("auth", signIn === 200, `${ADMIN_EMAIL} sign-in ${signIn}${signIn === 500 ? " (server started with a key or without env: see server.log)" : ""}`);
  console.log(`log: ${state.log}`);
} else if (target === "staging") {
  const h = await health(STAGING_URL);
  check("health", h.status === 200 && h.body?.environment === "staging", `/api/health ${h.status} ${JSON.stringify(h.body)}`);
  const login = await fetch(`${STAGING_URL}/login`).then(res => res.status).catch(() => 0);
  check("login page", login === 200, `/login ${login}`);
  if (options["email-file"] && options["password-file"]) {
    const { readFileSync } = await import("node:fs");
    const status = await signInStatus(STAGING_URL, readFileSync(options["email-file"], "utf8").trim(), readFileSync(options["password-file"], "utf8").trim());
    check("auth", status === 200, `staff sign-in ${status}`);
  } else console.log("skip auth: no --email-file/--password-file");
} else { console.error("--target is local or staging"); process.exit(3); }
process.exit(rows.every(Boolean) ? 0 : 1);
