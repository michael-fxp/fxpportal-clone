#!/usr/bin/env node
// features/auth.md, sub-feature `auth-invite` (#791): the Privacy Policy tick on the set-password screen, driven like a player, a parent, a staff member and a partner at 390 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/set-password-consent.mjs
// Local only: seeds made-up `verify-791-*` accounts and links in the local D1 (safe to run again), then reads `account_consents` back. Prints the evidence folder and one PASS/FAIL line per
// expectation. Exit 0 all PASS, 1 a FAIL.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PORTAL, capture, evidenceDir, open } from "../scripts/lib.mjs";

const out = evidenceDir("set-password-consent"), results = [], PASSWORD = "verify-791-Password";
const expect = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
function d1(sql) {
  const run = spawnSync("node_modules/.bin/wrangler", ["d1", "execute", "portal-db-local", "--local", "--json", "--command", sql], { cwd: PORTAL, encoding: "utf8", maxBuffer: 1 << 26 });
  if (run.status !== 0) throw new Error(`local D1: ${(run.stderr || run.stdout).split("\n").find(line => /error/i.test(line)) ?? "failed"}`);
  return JSON.parse(run.stdout.slice(run.stdout.indexOf("["))).at(-1).results;
}
const tokenOf = id => createHash("sha256").update(`verify-791-${id}`).digest("hex"), hashOf = token => createHash("sha256").update(token).digest("hex");
const id = name => `verify-791-${name}`, year = new Date().getFullYear();
const day = age => `${year - age}-01-01`; // turned `age` on 1 January of this year

// ---------- seed ----------
const people = [["adult", "Ada", "player", day(20)], ["teen", "Tom", "player", day(17)], ["kid-a", "Kim", "player", day(17)], ["kid-b", "Kai", "player", day(12)], ["grown", "Gus", "player", day(19)],
  ["parent", "Pat", "parent"], ["lone", "Lee", "parent"], ["staff", "Sam", "staff"], ["partner", "Pia", "partner"], ["old", "Olga", "player", day(12)]];
const mine = "LIKE 'verify-791-%'", links = [];
const sql = ["DELETE FROM auth_rate_limits", `DELETE FROM account_consents WHERE account_id ${mine}`, `DELETE FROM session WHERE userId ${mine}`, `DELETE FROM credential WHERE userId ${mine}`,
  `DELETE FROM auth_tokens WHERE account_id ${mine}`, `DELETE FROM invitations WHERE user_id ${mine}`, `DELETE FROM parent_links WHERE player_account_id ${mine}`];
for (const [name, first, role, born] of people) {
  const active = name === "old" ? "active" : "invited";
  sql.push(`INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES ('${id(name)}','${first} Verify','${id(name)}@example.test',${active === "active" ? 1 : 0},'${role}','${active}',0,0)
    ON CONFLICT(id) DO UPDATE SET status=excluded.status, emailVerified=excluded.emailVerified`);
  if (born) sql.push(`INSERT INTO player_profiles(id,user_id,date_of_birth) VALUES ('${id(`profile-${name}`)}','${id(name)}','${born}') ON CONFLICT(user_id) DO UPDATE SET date_of_birth=excluded.date_of_birth`);
  const kind = name === "old" ? "reset" : "invite", hash = hashOf(tokenOf(name));
  if (kind === "invite") links.push(`INSERT INTO invitations(id,user_id,token_hash,expires_at) VALUES ('${id(`invite-${name}`)}','${id(name)}','${hash}',datetime('now','+7 days'))`);
  links.push(`INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES ('${hash}','${id(name)}','${kind}',9999999999,1)`);
}
for (const child of ["kid-a", "kid-b", "grown"]) links.push(`INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('${id("parent")}','${id(child)}')`);
links.push(`INSERT INTO partners(id,name,account_id,created_at,created_by,updated_at,updated_by) VALUES ('${id("org")}','Verify 791 Partner','${id("partner")}','2026-12-01','verify','2026-12-01','verify') ON CONFLICT(id) DO NOTHING`);
const before = d1("SELECT count(*) n FROM privacy_consents")[0].n;
d1([...sql, ...links].join(";\n"));

// ---------- drive ----------
const consentsBy = name => d1(`SELECT account_id, kind, version, respondent, accepted_at FROM account_consents WHERE actor_account_id = '${id(name)}' ORDER BY account_id`);
async function journey(name, { page: path = "/accept-invite", tick, button = "Set password", lands, records = [], shots = false }) {
  const s = await open({ width: 390 }), { page } = s, box = page.getByRole("checkbox");
  try {
    await page.goto(`${path}?token=${tokenOf(name)}`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => { const form = document.querySelector("form"); return form && Object.keys(form).some(key => key.startsWith("__reactProps")); });
    if (shots) await capture(s, join(out, `${name}-1-open`), { fullPage: true });
    if (tick) expect(`${name}: the tick is worded for the ${tick.who} and starts empty`, await page.getByRole("checkbox", { name: tick.label }).isVisible() && !await box.isChecked());
    else expect(`${name}: no tick`, await box.count() === 0);
    await page.getByLabel("New password", { exact: true }).fill(PASSWORD); await page.getByLabel("Confirm password", { exact: true }).fill(PASSWORD);
    if (tick) {
      let posts = 0;
      page.on("request", request => { if (request.url().endsWith("/api/auth/reset-password")) posts++; });
      await page.getByRole("button", { name: button }).click();
      expect(`${name}: cannot finish without the tick`, await page.getByText("Tick the box to agree to the Privacy Policy.").isVisible() && posts === 0);
      if (shots) await capture(s, join(out, `${name}-2-not-ticked`), { fullPage: true });
      const refused = await page.evaluate(async body => { const res = await fetch("/api/auth/reset-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return [res.status, await res.json()]; }, { token: tokenOf(name), newPassword: PASSWORD });
      expect(`${name}: the server refuses a request without the tick`, refused[0] === 400 && refused[1].reason === "privacy_tick" && consentsBy(name).length === 0, refused[1].error);
      await page.reload({ waitUntil: "networkidle" });
      expect(`${name}: the link still opens the form after that`, await page.getByLabel("New password", { exact: true }).isVisible());
      await page.getByLabel("New password", { exact: true }).fill(PASSWORD); await page.getByLabel("Confirm password", { exact: true }).fill(PASSWORD);
      await box.check(); await page.waitForTimeout(300); // the mark fades in
      if (shots) await capture(s, join(out, `${name}-3-ticked`), { fullPage: true });
    }
    await page.getByRole("button", { name: button }).click();
    if (lands) { await page.waitForURL(url => url.pathname.startsWith(lands), { timeout: 60_000 }); expect(`${name}: the password is set and ${lands} opens`, true); }
    else expect(`${name}: the password is set`, await page.getByText("Password updated. You can now sign in.").waitFor({ timeout: 30_000 }).then(() => true));
    if (shots) await capture(s, join(out, `${name}-4-done`));
    const rows = consentsBy(name);
    writeFileSync(join(out, `${name}-consents.json`), JSON.stringify(rows, null, 2));
    expect(`${name}: ${records.length} consent record(s)`, JSON.stringify(rows.map(row => [row.account_id, row.kind, row.version, row.respondent])) === JSON.stringify(records.map(([who, respondent]) => [id(who), "set_password_tick", "draft", respondent]))
      && rows.every(row => Date.now() - Date.parse(row.accepted_at) < 120_000), JSON.stringify(rows.map(row => [row.account_id, row.respondent])));
  } catch (error) { expect(`${name}: the journey ran`, false, String(error.message).split("\n")[0]); await capture(s, join(out, `${name}-failed`)).catch(() => undefined); }
  finally { await s.close(); }
}
const GUARDIAN = { who: "parent or guardian", label: /^I am the player’s parent or guardian\./ };
await journey("adult", { tick: { who: "player", label: "I have read and agree to the Privacy Policy." }, lands: "/player", records: [["adult", "player"]], shots: true });
await journey("teen", { tick: GUARDIAN, lands: "/player", records: [["teen", "guardian"]], shots: true });
await journey("kid-b", { page: "/reset-password", tick: GUARDIAN, button: "Set new password", lands: "/player", records: [["kid-b", "guardian"]] });
await journey("parent", { tick: { who: "parent login", label: /^I am the parent or guardian\./ }, lands: "/parent", records: [["kid-a", "guardian"], ["kid-b", "guardian"]], shots: true });
{ // A parent's invite with no linked player: the message in place of the form, on both pages, and the same answer from the server.
  const s = await open({ width: 390 });
  try {
    for (const path of ["/accept-invite", "/reset-password"]) {
      await s.page.goto(`${path}?token=${tokenOf("lone")}`, { waitUntil: "networkidle" });
      expect(`lone parent: ${path} says the link is not connected and has no password form`, await s.page.getByText(/^This link is not connected to a player yet\./).isVisible() && await s.page.getByLabel("New password", { exact: true }).count() === 0);
      await capture(s, join(out, `lone${path.replace("/", "-")}`), { fullPage: true });
    }
    const refused = await s.page.evaluate(async body => { const res = await fetch("/api/auth/reset-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return [res.status, (await res.json()).reason]; }, { token: tokenOf("lone"), newPassword: PASSWORD, privacyTick: "parent" });
    expect("lone parent: the server refuses and the account stays Invited", refused.join() === "400,parent_not_connected" && d1(`SELECT status FROM account WHERE id = '${id("lone")}'`)[0].status === "invited", refused.join(" "));
  } finally { await s.close(); }
}
await journey("staff", { shots: true });
await journey("partner", { lands: "/partner" });
await journey("old", { page: "/reset-password", button: "Set new password", shots: true });
expect("privacy_consents has no new row", d1("SELECT count(*) n FROM privacy_consents")[0].n === before, `${before} rows`);
console.log(`Evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
