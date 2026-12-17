#!/usr/bin/env node
// features/payment-recording.md, sub-feature `pay-second-topup` (#633): staff record a short second payment on a split plan, then the rest.
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/payment-recording.mjs [--state funds_received_split|overdue] [--cron] [--short 1000] [--rest 250]
// Local only: seed plan seed-sub-<state> (both states: split, €1,250.00 second payment; `overdue` has its due date passed). --cron first runs the payment-flow job once,
// which sets the "Second payment overdue" flag on `overdue` (the #633 report had it). Needs launch.mjs with seeding. Mutates the seed plan: launch.mjs reseeds it.
// Prints the evidence folder and one PASS/FAIL line per expectation. Exit 0 all PASS, 1 a FAIL.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PORTAL, capture, evidenceDir, open, parseArgs, readState, stateDir } from "../scripts/lib.mjs";

const options = parseArgs(process.argv.slice(2), ["cron"]);
const short = options.short ?? "1000", rest = options.rest ?? "250", state = options.state ?? "funds_received_split";
const SUBMISSION = `seed-sub-${state.replaceAll("_", "-")}`, PATH = `/approvals/${SUBMISSION}`, FORM = "Record second payment";
if (options.cron) {
  const res = await fetch(`http://localhost:${readState().port}/api/payment-flow/cron`, { method: "POST", headers: { "x-fxp-cron": readFileSync(join(stateDir(), "cron.secret"), "utf8").trim() } });
  console.log(`payment-flow cron answered ${res.status}`);
}
const out = evidenceDir(`payment-recording-${state}`), results = [];
const expect = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
// The date picker names a day "Thursday, December 17th, 2026" in the browser's (the host's) time zone.
const now = new Date(), d = now.getDate(), suffix = [11, 12, 13].includes(d) ? "th" : ["th", "st", "nd", "rd"][d % 10] ?? "th";
const dayName = `${now.toLocaleDateString("en-US", { month: "long" })} ${d}${suffix}, ${now.getFullYear()}`;
const logBefore = readFileSync(readState().log, "utf8").length;

const s = await open({ as: "admin", width: 1280 });
const { page } = s;
async function record(amount) {
  const form = page.getByRole("form", { name: FORM });
  await form.getByRole("textbox", { name: "Amount received" }).fill(amount);
  await form.getByRole("button", { name: "Date received" }).click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(dayName) }).click();
  const answer = page.waitForResponse(res => res.request().method() !== "GET" && res.url().includes("/api/"), { timeout: 60_000 });
  await form.getByRole("button", { name: /Record second payment|Accept as paid in full/ }).click();
  const res = await answer;
  await page.waitForLoadState("networkidle");
  return res.status();
}
try {
  await page.goto(PATH, { waitUntil: "networkidle" });
  expect("form shown", await page.getByRole("form", { name: FORM }).isVisible(), `${FORM} on ${PATH}`);
  if (options.cron) expect("overdue flag shown", await page.getByText("Second payment overdue").first().isVisible().catch(() => false), `"Second payment overdue" on ${PATH}`);
  await capture(s, join(out, "1-before"), { fullPage: true });

  const first = await record(short);
  await page.reload({ waitUntil: "networkidle" });
  const shortAlert = page.getByText("Short transfer").first();
  expect(`short €${short} recorded`, first < 400 && await shortAlert.isVisible().catch(() => false), `POST ${first}; "Short transfer" ${await shortAlert.isVisible().catch(() => false) ? "shown" : "missing"} after reload`);
  await capture(s, join(out, "2-after-short"), { fullPage: true });

  const second = await record(rest);
  const errorText = await page.getByText("could not be saved").first().isVisible().catch(() => false);
  await capture(s, join(out, "3-after-rest-action"), { fullPage: true });
  await page.reload({ waitUntil: "networkidle" });
  const formGone = !(await page.getByRole("form", { name: FORM }).isVisible().catch(() => false));
  const stillShort = await page.getByText("Short transfer").first().isVisible().catch(() => false);
  expect(`rest €${rest} completes the second payment`, second < 400 && !errorText && formGone && !stillShort, `POST ${second}; error notice ${errorText ? "shown" : "none"}; after reload form ${formGone ? "gone" : "still open"}, "Short transfer" ${stillShort ? "still shown" : "gone"}`);
  await capture(s, join(out, "4-after-rest-reload"), { fullPage: true });
} catch (error) {
  expect("walk ran", false, String(error.message).split("\n")[0]);
  await capture(s, join(out, "x-error"), { fullPage: true }).catch(() => undefined);
} finally { await s.close(); }

// Side effects: the mails MAIL_CAPTURE=text printed while the walk ran (subjects only), and the stored payments.
const mails = readFileSync(readState().log, "utf8").slice(logBefore).split("\n").filter(line => /^\{"event":"[a-z_]*mail/.test(line.trim())).slice(0, 20);
writeFileSync(join(out, "server-mail.txt"), mails.join("\n") + "\n");
const rows = spawnSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command",
  `SELECT seq, method, amount_minor, received_on, rejected_at FROM plan_payments WHERE submission_id = '${SUBMISSION}' ORDER BY seq, received_on`], { cwd: PORTAL, encoding: "utf8" });
writeFileSync(join(out, "plan-payments.json"), rows.status === 0 ? JSON.stringify(JSON.parse(rows.stdout)[0]?.results ?? [], null, 2) : `query failed: ${rows.stderr}`);
writeFileSync(join(out, "result.json"), JSON.stringify(results, null, 2));
console.log(`evidence: ${out}`);
process.exit(results.every(row => row.ok) ? 0 : 1);
