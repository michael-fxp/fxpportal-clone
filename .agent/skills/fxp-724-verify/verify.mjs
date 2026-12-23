#!/usr/bin/env node
// Issue #724 verification. See SKILL.md. Exit: 0 pass, 1 fail, 2 a row skipped, 3 refused.
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Ardia, PORTAL, REPO, ardiaReachable, cleanupOnSignal, makeD1, playwright, short, sleep } from "../fxp-epic-657-verify/harness.mjs";

const argv = process.argv.slice(2);
const flag = name => argv.includes(`--${name}`);
const value = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const SKILL = join(REPO, ".agent/skills/fxp-724-verify");
const STAGING = "https://portal-staging.futxperform1.workers.dev";
const target = value("target", "local");
const yes = flag("yes") || target === "local";
const out = resolve(value("out", join(tmpdir(), "fxp-724-verify")));
const port = Number(value("port", 3000));
const base = target === "staging" ? STAGING : `http://localhost:${port}`;
const refuse = why => { console.error(`REFUSED: ${why}`); process.exit(3); };
if (!["local", "staging"].includes(target)) refuse(`--target is local or staging, not ${target}`);
if (argv.some(a => /production|portal\.futxperform\.com/i.test(a))) refuse("production is never a target");
if (process.env.DOTENV_PRIVATE_KEY_PRODUCTION || process.env.DOTENV_PRIVATE_KEY || existsSync(join(PORTAL, ".env.keys"))) refuse("a dotenvx key is present");

const IDS = { admin: "e724verify-admin", a: "e724verify-editor-a", b: "e724verify-editor-b", c: "e724verify-staff-c" };
const email = id => `${id}@example.test`;
const GHL_USERS = [
  { id: "g-alex", name: "Alex Stub", email: "alex.stub@example.test" },
  { id: "g-bea", name: "Bea Stub", email: email(IDS.b).toUpperCase() },
  { id: "g-cara", name: "Cara Stub", email: "cara.stub@example.test" },
];

const d1 = makeD1(target, { yes });
const CLEANUP = `
DELETE FROM player_videos WHERE id LIKE 'e724verify-%';
DELETE FROM audit_events WHERE affected_user_id LIKE 'e724verify-%' OR actor_user_id LIKE 'e724verify-%';
DELETE FROM session WHERE userId LIKE 'e724verify-%';
DELETE FROM user_hub_access WHERE user_id LIKE 'e724verify-%';
DELETE FROM credential WHERE userId LIKE 'e724verify-%';
DELETE FROM account WHERE id LIKE 'e724verify-%';`;
if (argv[0] === "cleanup") {
  if (!yes) { console.log(JSON.stringify(d1.read("SELECT id FROM account WHERE id LIKE 'e724verify-%'"))); process.exit(0); }
  d1.write(CLEANUP); console.log("removed"); process.exit(0);
}

// ---------- results ----------
const rows = new Map();
const note = (ac, ok, how) => { const list = rows.get(ac) ?? []; list.push({ ok, how }); rows.set(ac, list); console.log(`${ok === null ? "SKIP" : ok ? "PASS" : "FAIL"} ${ac}: ${how}`); };
const check = async (ac, how, test) => { try { const detail = await test(); note(ac, true, detail ? `${how} (${detail})` : how); } catch (error) { note(ac, false, `${how}: ${short(error)}`); } };
const expect = (condition, message) => { if (!condition) throw new Error(message); };
const user = id => d1.read(`SELECT ghl_user_id FROM account WHERE id='${id}'`)[0]?.ghl_user_id ?? null;

// ---------- the loopback GHL stub (local): GET /users/ only ----------
let stubFails = false;
const stubWrites = [];
const startStub = () => new Promise(done => {
  const server = createServer((req, res) => {
    if (req.method !== "GET") stubWrites.push(`${req.method} ${req.url}`);
    const ok = req.method === "GET" && req.url.startsWith("/users/") && !stubFails;
    res.writeHead(ok ? 200 : 401, { "content-type": "application/json" });
    res.end(JSON.stringify(ok ? { users: GHL_USERS.map(u => ({ ...u, firstName: u.name.split(" ")[0], lastName: u.name.split(" ")[1] })) } : { message: "stub" }));
  });
  server.listen(0, "127.0.0.1", () => done(server));
});

// ---------- the local dev server: dev-no-key.sh with the GHL base on the stub; GHL_READ_ONLY stays true ----------
async function startServer(stubPort) {
  expect(spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" }).stdout.trim() === "", `port ${port} is taken; pass --port`);
  const original = readFileSync(join(REPO, ".agent/skills/fxp-qa/scripts/dev-no-key.sh"), "utf8"), from = "GHL_API_BASE=http://127.0.0.1:9";
  expect(original.includes(from) && original.includes("GHL_READ_ONLY=true"), "dev-no-key.sh changed");
  const dir = mkdtempSync(join(tmpdir(), "fxp-724-server-")), script = join(dir, "dev.sh"), log = join(out, "server.log");
  writeFileSync(script, original.replace(from, `GHL_API_BASE=http://127.0.0.1:${stubPort}`), { mode: 0o700 });
  // Without the agent variables `next dev` does not stop to print its upgrade notice.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(AI_AGENT|CLAUDE[A-Z_]*|DOTENV_PRIVATE_KEY.*|STAGING_SEED_PASSWORD)$/.test(name)));
  const child = spawn("bash", [script], { cwd: REPO, detached: true, stdio: ["ignore", openSync(log, "w"), openSync(log, "a")], env: { ...env, PORT: String(port), MAIL_CAPTURE: "text" } });
  child.unref();
  const stop = () => { try { process.kill(-child.pid, "SIGTERM"); } catch { /* gone */ } rmSync(dir, { recursive: true, force: true }); };
  for (let i = 0; i < 180; i++) {
    if (await fetch(`${base}/login`).then(r => r.status).catch(() => 0) === 200) return stop;
    await sleep(1000);
  }
  stop(); throw new Error(`the server did not become ready; read ${log}`);
}

async function cookiesFor(address, password) {
  const res = await fetch(`${base}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ email: address, password }) });
  expect(res.status === 200, `sign-in answered ${res.status}`);
  return res.headers.getSetCookie().map(line => {
    const [pair, ...attributes] = line.split(";").map(part => part.trim()), at = pair.indexOf("=");
    return { name: pair.slice(0, at), value: pair.slice(at + 1), path: "/", httpOnly: attributes.some(a => /^httponly$/i.test(a)), secure: attributes.some(a => /^secure$/i.test(a)), sameSite: "Lax" };
  }).filter(cookie => cookie.value);
}

// ---------- the browser: `ardia repl` on one FXP QA tab, or headless Chromium with the same steps ----------
async function ardiaBrowser(cookies) {
  const ardia = new Ardia({ base });
  await ardia.open();
  await ardia.signIn("admin", async () => cookies);
  const dir = mkdtempSync(join(tmpdir(), "fxp-724-repl-"));
  return {
    name: "Ardia (FXP QA), ardia repl",
    navigate: path => ardia.navigate(`${base}${path}`),
    async run(step, args = {}) {
      const script = join(dir, "step.js"), result = join(dir, "result.json");
      rmSync(result, { force: true });
      writeFileSync(script, `return await (${step.toString()})(page, ${JSON.stringify(args)});\n`);
      const done = spawnSync("ardia", ["repl", "-f", script, "--out", result, "--timeout", "90s"], { cwd: REPO, encoding: "utf8", timeout: 120_000 });
      expect(done.status === 0 && existsSync(result), `ardia repl: ${short((done.stdout + done.stderr).split("\n").find(l => l.startsWith("✗")) ?? done.stderr ?? done.stdout)}`);
      const body = JSON.parse(readFileSync(result, "utf8"));
      return body && typeof body === "object" && "result" in body ? body.result : body;
    },
    size: width => ardia.setViewport(width),
    shot: path => ardia.screenshot(path, { full: true }),
    logs: () => ardia.collect(),
    close: () => ardia.close(),
  };
}

async function chromiumBrowser(cookies) {
  const browser = await playwright().chromium.launch(), context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  await context.addCookies(cookies.map(c => ({ ...c, domain: new URL(base).hostname })));
  const page = await context.newPage();
  let log = { network: [], console: [], pageErrors: [] };
  page.on("pageerror", e => log.pageErrors.push(short(e)));
  page.on("console", m => { if (m.type() === "error") log.console.push(`error: ${m.text().slice(0, 220)}`); });
  page.on("response", r => { if (r.status() >= 400) log.network.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
  return {
    name: "headless Chromium (Ardia not used)",
    navigate: path => page.goto(path, { waitUntil: "load" }),
    run: (step, args = {}) => step(page, args),
    size: width => page.setViewportSize({ width, height: width <= 480 ? 844 : 900 }),
    shot: path => page.screenshot({ path, fullPage: true }),
    logs: () => { const seen = log; log = { network: [], console: [], pageErrors: [] }; return seen; },
    close: async () => { await browser.close(); return true; },
  };
}

// ---------- page steps (each runs as is in ardia repl and in Playwright) ----------
const userPage = async page => {
  for (let i = 0; i < 60; i++) {
    const state = await page.evaluate(() => {
      const text = document.body.innerText;
      const select = [...document.querySelectorAll("select")].find(s => [...s.options].some(o => o.textContent.trim() === "No GHL user"));
      return {
        loaded: !text.includes("Loading user") && !text.includes("Loading GHL users") && text.includes("Recent audit events"),
        hasControl: !!select, value: select ? select.value : null, options: select ? [...select.options].map(o => ({ value: o.value, text: o.textContent.trim() })) : [],
        notSaved: text.includes("Not saved yet"), failed: text.includes("GHL users could not be loaded"), text: text.slice(0, 4000),
        sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    });
    if (state.loaded) return state;
    await new Promise(done => setTimeout(done, 500));
  }
  throw new Error("the user page did not finish loading");
};
const pickAndSave = async (page, { value }) => {
  await page.getByRole("combobox", { name: "GHL user" }).selectOption(value);
  await page.getByRole("button", { name: "Save GHL user" }).click();
  await new Promise(done => setTimeout(done, 2500));
  return await page.evaluate(() => document.body.innerText.slice(0, 4000));
};
const clearUser = async page => {
  await page.getByRole("button", { name: "Clear GHL user" }).click();
  await new Promise(done => setTimeout(done, 2500));
  return true;
};
const usersTable = async page => {
  for (let i = 0; i < 40; i++) {
    const state = await page.evaluate(() => {
      const headers = [...document.querySelectorAll("table thead th")].map(th => th.innerText.trim().toLowerCase()), column = headers.indexOf("ghl user");
      const cells = Object.fromEntries([...document.querySelectorAll("table tbody tr")].flatMap(tr => {
        const id = tr.querySelector("a[href^='/users/']")?.getAttribute("href").slice(7);
        return id ? [[id, column < 0 ? null : tr.children[column]?.innerText.trim()]] : [];
      }));
      return { column, cells, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
    });
    if (Object.keys(state.cells).length) return state;
    await new Promise(done => setTimeout(done, 500));
  }
  throw new Error("the Users table did not load");
};
// Staging holds real names and emails: blur every select, the audit list, other people's table rows and the GHL user column.
const blur = async (page, { list }) => await page.evaluate(showList => {
  const hide = el => { el.style.filter = "blur(6px)"; };
  document.querySelectorAll("select, .audit-list").forEach(hide);
  const headers = [...document.querySelectorAll("table thead th")].map(th => th.innerText.trim().toLowerCase()), column = headers.indexOf("ghl user");
  document.querySelectorAll("table tbody tr").forEach(tr => { if (!tr.innerHTML.includes("e724verify")) hide(tr); else if (column >= 0) hide(tr.children[column]); });
  return showList;
}, list);
const showOptions = async page => await page.evaluate(() => {
  const select = [...document.querySelectorAll("select")].find(s => [...s.options].some(o => o.textContent.trim() === "No GHL user"));
  if (select) { select.size = Math.min(select.options.length, 8); select.style.height = "auto"; select.scrollIntoView(); }
  return !!select;
});

// ---------- the run ----------
mkdirSync(join(out, "shots"), { recursive: true });
let stopServer = () => undefined, stub, browser, seeded = false;
const clean = async () => {
  if (browser) await browser.close().catch(() => undefined);
  if (seeded) { try { d1.write(CLEANUP); } catch (error) { console.error(`cleanup failed: ${short(error)}; run verify.mjs cleanup`); } }
  stopServer(); stub?.close();
};
cleanupOnSignal(() => { stopServer(); });

/** No page error, console error or 4xx/5xx since the last call, other than the `allowed` status. */
async function quiet(ac, step, allowed) {
  const log = await browser.logs();
  const network = log.network.filter(line => !(allowed && line.endsWith(` ${allowed}`)) && !/web-vitals|_next\/static|\.map /.test(line));
  const consoleErrors = log.console.filter(line => line.startsWith("error") && !(allowed && line.includes(String(allowed))));
  const bad = [...log.pageErrors, ...consoleErrors, ...network];
  note(ac, bad.length === 0, bad.length ? `${step}: unexpected ${bad.slice(0, 3).join(" | ")}` : `${step}: clean console and network`);
}
const shot = async name => {
  if (target === "staging") await browser.run(blur, { list: false });
  await browser.shot(join(out, "shots", `${name}.png`));
};
const open = async path => { await browser.navigate(path); return await browser.run(userPage); };

async function browserChecks() {
  let password = process.env.STAGING_SEED_PASSWORD, admin = value("staging-email", "seed-admin@example.test");
  if (target === "local") {
    password = randomBytes(18).toString("base64url"); admin = email(IDS.admin);
    stub = await startStub();
    expect(spawnSync("pnpm", ["--filter", "@fxp/portal", "db:migrate:local"], { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).status === 0, "local migrations failed");
  }
  expect(password, "set STAGING_SEED_PASSWORD");
  if (!yes) { for (const ac of [1, 2, 3]) note(`AC${ac}`, null, "needs --yes to create the test editors"); return; }
  const built = spawnSync(join(PORTAL, "node_modules/.bin/tsx"), [join(SKILL, "fixtures.mts")], { cwd: PORTAL, encoding: "utf8", env: { ...process.env, E724_TARGET: target, E724_PASSWORD: password } });
  expect(built.status === 0, `fixtures: ${short(built.stderr)}`);
  d1.write(CLEANUP); seeded = true;
  d1.write(JSON.parse(built.stdout));
  if (target === "local") stopServer = await startServer(stub.address().port);
  const cookies = await cookiesFor(admin, password);
  browser = !flag("no-ardia") && ardiaReachable() ? await ardiaBrowser(cookies) : await chromiumBrowser(cookies);
  console.log(`browser: ${browser.name}`);
  await browser.size(1440);
  await browser.logs();

  // AC8 first: the server has no cached GHL list yet.
  if (target === "local") {
    d1.write(`UPDATE account SET ghl_user_id='g-cara' WHERE id='${IDS.a}';`);
    stubFails = true;
    await check("AC8", "failed list load: page opens, message shown, saved value kept", async () => {
      const state = await open(`/users/${IDS.a}`);
      expect(state.failed, "no 'GHL users could not be loaded' message");
      expect(state.value === "g-cara", `the control shows ${state.value}, not the saved value`);
      await shot("ac8-list-failed-1440");
      expect(user(IDS.a) === "g-cara", "D1 lost the saved value");
    });
    await quiet("AC8", "failed list page", 502);
    stubFails = false;
    d1.write(`UPDATE account SET ghl_user_id=NULL WHERE id='${IDS.a}';`);
  } else note("AC8", null, "a failed list load cannot be forced on staging; local only");

  let first;
  await check("AC1", "editor sees a dropdown with the location's GHL users", async () => {
    const state = await open(`/users/${IDS.a}`);
    expect(state.hasControl, "no GHL user control");
    expect(!state.failed, "the GHL users could not be loaded");
    const listed = state.options.filter(o => o.value);
    expect(listed.length > 0 && listed.every(o => /\(.*\)/.test(o.text) || target === "staging"), "options do not show name and email");
    if (target === "local") expect(GHL_USERS.every(u => listed.some(o => o.value === u.id && o.text.includes(u.name) && o.text.toLowerCase().includes(u.email.toLowerCase()))), "options differ from the GHL list");
    first = listed.find(o => !o.text.includes("linked to"));
    await browser.run(showOptions);
    await shot("ac1-dropdown-1440");
    return `${listed.length} options`;
  });
  if (target === "local") await check("AC1", "staff without the workspace sees no dropdown", async () => {
    const state = await open(`/users/${IDS.c}`);
    expect(!state.hasControl && !state.text.includes("GHL user"), "a GHL user control shows");
    await shot("ac1-no-dropdown-1440");
  });
  await quiet("AC1", "user pages", null);

  if (target === "local") {
    await check("AC2", "email match pre-selected, nothing stored before Save, also after a reload", async () => {
      for (let i = 0; i < 2; i++) {
        const state = await open(`/users/${IDS.b}`);
        expect(state.value === "g-bea", `selected ${state.value || "nothing"}`);
        expect(state.notSaved, "no 'Not saved yet' note");
        expect(user(IDS.b) === null, "D1 has a value before Save");
      }
      await shot("ac2-preselected-1440");
    });
    await quiet("AC2", "pre-select", null);
    // Rows for the re-queue proof (criterion 6): gave up, no match, already set.
    const video = (id, owner, attempts, error, failed) => `INSERT INTO player_videos(id,ghl_contact_id,player_name,status,assigned_editor_id,created_at,updated_at) VALUES ('e724verify-${id}','e724verify-contact-${id}','E724 ${id}','editing','${IDS.a}','2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z');
INSERT INTO video_ghl_writes(video_id,editor_id,with_tags,owner_done_at,attempts,last_error,next_at,queued_at,failed_at) VALUES ('e724verify-${id}','${IDS.a}',0,${owner},${attempts},${error},'2030-01-01T00:00:00.000Z','2026-12-01T00:00:00.000Z',${failed});`;
    d1.write([video("gaveup", "NULL", 5, "'owner:ghl_422'", "'2026-12-02T00:00:00.000Z'"), video("unmatched", "NULL", 2, "'owner:no_ghl_user'", "NULL"), video("set", "'2026-12-02T00:00:00.000Z'", 1, "NULL", "NULL")].join("\n"));
  } else note("AC2", null, "no staging test editor shares an email with a real GHL user; local only");

  const picked = target === "local" ? "g-alex" : first?.value;
  await check("AC3", "save the GHL user for editor A: kept after a reload and in D1", async () => {
    expect(picked, "no free GHL user to pick");
    await open(`/users/${IDS.a}`);
    await browser.run(pickAndSave, { value: picked });
    expect(user(IDS.a) === picked, `D1 has ${user(IDS.a)}`);
    const state = await open(`/users/${IDS.a}`);
    expect(state.value === picked && !state.notSaved, "not selected after a reload");
    await shot("saved-1440");
  });
  await quiet("AC3", "save", null);
  if (target === "local") await check("AC6", "Save re-queued the gave-up and unmatched Owner writes and left the set one (local D1)", async () => {
    const jobs = Object.fromEntries(d1.read("SELECT video_id,owner_done_at,attempts,failed_at,next_at FROM video_ghl_writes WHERE video_id LIKE 'e724verify-%'").map(r => [r.video_id.slice(11), r]));
    for (const name of ["gaveup", "unmatched"]) expect(jobs[name] && !jobs[name].failed_at && jobs[name].attempts === 0 && jobs[name].next_at < "2029", `${name} was not queued again: ${JSON.stringify(jobs[name])}`);
    expect(jobs.set.owner_done_at && jobs.set.next_at.startsWith("2030") && jobs.set.attempts === 1, `the set Owner was touched: ${JSON.stringify(jobs.set)}`);
  });

  await check("AC3", "editor B sees it as taken, saving is refused and names editor A", async () => {
    const state = await open(`/users/${IDS.b}`);
    const option = state.options.find(o => o.value === picked);
    expect(option?.text.includes("linked to E724 Editor A"), `option reads "${option?.text}"`);
    const before = user(IDS.b);
    const text = await browser.run(pickAndSave, { value: picked });
    expect(text.includes("E724 Editor A"), "the error does not name editor A");
    await shot("ac3-refused-1440");
    expect(user(IDS.b) === before, "D1 changed for editor B");
  });
  await quiet("AC3", "refused duplicate", 409);

  await check("AC1", "Users list shows the linked name for editor A and Not linked for editor B", async () => {
    await browser.navigate("/users");
    const table = await browser.run(usersTable);
    expect(table.column >= 0, "no GHL user column");
    const linked = table.cells[IDS.a];
    expect(linked && linked !== "Not linked" && !linked.startsWith("Linked ("), `editor A reads "${linked}"`);
    if (target === "local") expect(linked === "Alex Stub", `editor A reads "${linked}"`);
    expect(table.cells[IDS.b] === "Not linked", `editor B reads "${table.cells[IDS.b]}"`);
    await shot("users-list-1440");
  });
  await quiet("AC1", "Users list", null);

  await check("AC1", "phone width 390: user page and Users list do not scroll sideways", async () => {
    await browser.size(390);
    const state = await open(`/users/${IDS.a}`);
    expect(state.hasControl && !state.sideways, state.sideways ? "the user page scrolls sideways" : "no control");
    await shot("saved-390");
    await browser.navigate("/users");
    const table = await browser.run(usersTable);
    await shot("users-list-390");
    expect(!table.sideways, "the Users list scrolls sideways");
    await browser.size(1440);
  });
  await quiet("AC1", "phone width", null);

  await check("AC3", "Clear sets the saved value to NULL, also after a reload", async () => {
    await open(`/users/${IDS.a}`);
    await browser.run(clearUser);
    expect(user(IDS.a) === null, `D1 still has ${user(IDS.a)}`);
    const state = await open(`/users/${IDS.a}`);
    expect(state.value === "", `the control shows ${state.value}`);
    await shot("cleared-1440");
  });
  await quiet("AC3", "clear", null);
  if (target === "local") note("AC8", stubWrites.length === 0, `the GHL stub got ${stubWrites.length} non-GET requests`);
}

function unitChecks() {
  const file = "tests/editor-ghl-user-724.test.ts";
  const run = existsSync(join(PORTAL, file)) ? spawnSync("pnpm", ["exec", "tsx", "--import", "./tests/setup-env.ts", "--test", "--test-force-exit", "--test-reporter=tap", file], { cwd: PORTAL, encoding: "utf8", env: { ...process.env, NODE_ENV: "test" }, timeout: 600_000, maxBuffer: 64 * 1024 * 1024 }) : null;
  if (run) writeFileSync(join(out, "unit.tap"), run.stdout + run.stderr);
  const lines = run?.stdout.split("\n").map(l => l.trim()) ?? [];
  const named = (ac, prefix) => {
    const hits = lines.filter(l => new RegExp(`^(not )?ok \\d+ - ${prefix}`).test(l));
    note(ac, run?.status === 0 && hits.length > 0 && hits.every(l => l.startsWith("ok") && !l.includes("# SKIP")), `unit tests "${prefix}": ${run ? `${hits.length} found, run exit ${run.status}` : `${file} is missing`}`);
  };
  for (const ac of [4, 5, 6, 7]) named(`AC${ac}`, `AC${ac}:`);
  for (const kind of ["permission", "unknown", "duplicate", "null", "dropdown"]) named("AC9", `AC9 ${kind}:`);
}

function staticChecks() {
  const read = path => readFileSync(join(REPO, path), "utf8");
  const version = JSON.parse(read("apps/portal/package.json")).version.split(".").map(Number);
  const baseVersion = JSON.parse(spawnSync("git", ["show", "origin/main:apps/portal/package.json"], { cwd: REPO, encoding: "utf8" }).stdout || "{}").version ?? "0.224.0";
  const merged = spawnSync("git", ["log", "origin/main", "--grep", "#724", "--oneline"], { cwd: REPO, encoding: "utf8" }).stdout.trim() !== "";
  const newer = version.join(".").localeCompare(baseVersion, undefined, { numeric: true });
  note("AC10", merged ? newer >= 0 : newer > 0, `portal version ${version.join(".")} against origin/main ${baseVersion}`);
  note("AC10", read("apps/portal/src/data/manual/user-management.ts").includes("GHL user"), "the manual names the GHL user setting");
  note("AC10", read("docs/prd/PLAN_STATUS.md").includes("#724"), "PLAN_STATUS.md names #724");
  if (flag("check")) {
    const run = spawnSync("pnpm", ["run", "check"], { cwd: REPO, encoding: "utf8", timeout: 1_800_000, maxBuffer: 256 * 1024 * 1024 });
    writeFileSync(join(out, "check.log"), run.stdout + run.stderr);
    note("AC10", run.status === 0, `pnpm run check exit ${run.status}`);
  } else note("AC10", null, "pnpm run check not run (pass --check)");
}

if (target === "local") { unitChecks(); staticChecks(); }
try { await browserChecks(); }
catch (error) { note("RUN", false, short(error)); }
finally { await clean(); }

const order = [...Array(10).keys()].map(i => `AC${i + 1}`);
if (rows.has("RUN")) order.push("RUN");
const status = ac => { const list = rows.get(ac) ?? []; return list.some(r => r.ok === false) ? "FAIL" : list.some(r => r.ok === true) ? "PASS" : "SKIP"; };
const table = [`# #724 verification, ${target}`, "", `Head: ${spawnSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).stdout.trim()}`, `Browser: ${browser?.name ?? "not started"}`, "", "| AC | Result | How |", "|---|---|---|",
  ...order.map(ac => `| ${ac} | ${status(ac)} | ${(rows.get(ac) ?? [{ how: target === "staging" ? "local only" : "not checked" }]).map(r => `${r.ok === false ? "FAIL: " : r.ok === null ? "skipped: " : ""}${r.how}`).join("<br>").replace(/\|/g, "/")} |`),
  "| AC11 | WAITING | production release and the owner's go-ahead |", ""].join("\n");
writeFileSync(join(out, "report.md"), table);
console.log(`\n${order.map(ac => `${ac} ${status(ac)}`).join(", ")}, AC11 WAITING\nreport: ${join(out, "report.md")}`);
process.exit(order.some(ac => status(ac) === "FAIL") ? 1 : order.some(ac => status(ac) === "SKIP") ? 2 : 0);
