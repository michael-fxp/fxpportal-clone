#!/usr/bin/env node
// Onboard Player (/onboarding, 1280 px), driven like a closer: which ticks the form has (#791: no privacy statement tick, no route confirmation), and what the server answers without them.
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/onboard-player.mjs
// Local only, no-key mode: sends one made-up `verify-791-*@example.test` registration. Prints the evidence folder and one PASS/FAIL line per expectation. Exit 0 all PASS, 1 a FAIL.
import { join } from "node:path";
import { capture, evidenceDir, open } from "../scripts/lib.mjs";

const out = evidenceDir("onboard-player"), results = [];
const expect = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const s = await open({ width: 1280, as: "admin" }), { page } = s;
page.setDefaultTimeout(15_000);
const radio = (group, name) => page.getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click();
const pick = async (combobox, option) => { await page.getByRole("combobox", { name: combobox }).click(); await page.getByRole("option", { name: option }).first().click(); };
const GONE = /agreed to the privacy statement|I confirmed the route and case study/i;
try {
  await page.goto("/onboarding", { waitUntil: "networkidle" });
  const form = page.getByRole("form", { name: "Player Onboarding" });
  await form.waitFor();
  expect("no privacy statement tick on the form", await page.locator('input[name="consent"]').count() === 0 && !GONE.test(await form.innerText()));
  expect("Proven spender and Player is paying stay", await page.getByRole("checkbox", { name: "Proven spender" }).isVisible() && await page.getByRole("checkbox", { name: /^Player is paying/ }).isVisible());

  await page.getByRole("button", { name: "Add player details" }).click();
  await page.getByRole("textbox", { name: "First name *" }).fill("Vera");
  await page.getByRole("textbox", { name: "Last name *" }).fill("Verify");
  await page.getByRole("textbox", { name: "Player's email address *" }).fill(`verify-791-${Date.now()}@example.test`);
  await page.getByRole("textbox", { name: "WhatsApp number *" }).fill("202 555 0147");
  await pick(/^Country \*/, "Ireland");
  await page.getByRole("button", { name: /^Date of birth/ }).click();
  await page.getByRole("combobox", { name: "Choose the Year" }).selectOption("2001");
  await page.getByRole("combobox", { name: "Choose the Month" }).selectOption("April");
  await page.getByRole("button", { name: /April 9(th)?, 2001/ }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: /Choose the countries/ }).click();
  await page.getByRole("checkbox", { name: "Ireland EU" }).check(); await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "ST (Striker)" }).click();
  await radio(/^Program/, "Two Window");
  await pick(/^Price/, /in full/);
  await radio(/permanent home address/, "Yes");
  await pick(/^Currency/, "EUR");
  await radio(/^Verbal commitment/, "Undecided");
  await radio(/^Window 1 \(/, "Early 2027 (Jan to Mar)");
  await radio(/^Window 1 level/, "Semi Pro");
  await radio(/^Current level/, "Semi Pro");
  await radio(/^The move/, "Move abroad for the first time");
  await page.getByRole("checkbox", { name: "Get regular men's minutes", exact: true }).check();
  await page.getByRole("checkbox", { name: "Nordics", exact: true }).check();
  await page.getByRole("button", { name: "Edit copy & route" }).click();
  const letter = page.getByRole("dialog");
  await pick(/^Route/, /\S/);
  await page.waitForTimeout(1500);
  const study = letter.getByRole("combobox", { name: /^Case study/ });
  if (/Choose a case study/.test(await study.innerText())) { await study.click(); await page.getByRole("option").last().click(); }
  expect("no route confirmation tick in Edit copy & route", await letter.getByRole("checkbox").count() === 0 && await letter.locator('input[name="routeConfirmed"]').count() === 0);
  await capture(s, join(out, "2-route-modal"));
  await letter.getByRole("button", { name: "Save changes" }).click();
  await capture(s, join(out, "3-filled"), { fullPage: true });
  const saved = page.waitForResponse(res => /\/api\/onboarding$/.test(res.url()) && res.request().method() === "POST", { timeout: 60_000 });
  await page.getByRole("button", { name: "Save registration" }).click();
  const res = await saved, sent = res.request().postData() ?? "", answer = await res.json().catch(() => ({}));
  expect("the request carries neither tick", !/"consent"|routeConfirmed/.test(sent));
  // The rates are read after every rule of the form has passed (a form error is a 400). Without the key they cannot load.
  const ratesOnly = res.status() === 503 && /exchange rates/.test(answer.error ?? "");
  expect("the server accepts the answers without the ticks", res.ok() || ratesOnly, `HTTP ${res.status()}`);
  if (ratesOnly) console.log("NOT CHECKED the stored registration: external (Airwallex exchange rates need the key); tests/onboarding-api.test.ts covers the save");
  else await page.waitForURL(url => !url.pathname.endsWith("/onboarding"), { timeout: 60_000 });
  await capture(s, join(out, "4-after-save"));
} catch (error) { expect("the walk ran", false, String(error.message).split("\n").slice(0, 3).join(" ")); await capture(s, join(out, "failed"), { fullPage: true }).catch(() => undefined); }
finally { await s.close(); }
console.log(`Evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
