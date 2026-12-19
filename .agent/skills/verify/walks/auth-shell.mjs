#!/usr/bin/env node
// features/auth.md: every signed-out screen of the auth shell, at 390 and 1280 (2x), with the answers the real server gives.
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/auth-shell.mjs [--target local|staging]
// Local: run launch.mjs first, then `pnpm --filter @fxp/portal verify:auth-seed` (the launch mode, a player that must change its password, an open invite link). The wrong password,
// the new-link and reset-link answers are the server's own (mail to @example.test is refused by the guard). Staging: reads only. It opens each screen and triggers the errors the browser
// finds itself (empty fields), and sends nothing; the invite, change-password and launch steps need seeded rows, so they are skipped there.
// Prints the evidence folder and one PASS/FAIL line per expectation. Exit 0 all PASS, 1 a FAIL.
import { capture, evidenceDir, open, parseArgs, pngSize } from "../scripts/lib.mjs";

const { target = "local" } = parseArgs(process.argv.slice(2));
const local = target === "local", out = evidenceDir(`auth-shell-${target}`), results = [];
const expect = (name, ok, detail = "") => { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
// TOKEN is the seeded open invite (do not submit it: a good password would use it up); MADE_UP is a well-formed token that no row holds.
const TOKEN = "ab".repeat(32), MADE_UP = "cd".repeat(32), DEAD = "0".repeat(64);
const visible = (page, locator) => locator.waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false);

for (const width of [390, 1280]) {
  const s = await open({ target, width }), { page } = s, tag = `${width}`;
  const go = async path => { await page.goto(path, { waitUntil: "networkidle" }); await page.waitForFunction(() => { const form = document.querySelector("form"); return !!form && Object.keys(form).some(key => key.startsWith("__reactProps")); }); await page.evaluate(() => document.fonts.ready); };
  const shot = async name => pngSize(await capture(s, `${out}/${name}-${tag}`, { fullPage: true }));
  const one = async (name, selector) => expect(name, await page.locator(selector).count() === 1, selector);
  const shell = async name => { for (const slot of [".auth-shell__brand", ".auth-shell__media", ".auth-shell__main", ".auth-shell__footer"]) await one(`${name} has ${slot} at ${tag}`, slot); await one(`${name} has one h1 at ${tag}`, "h1"); };

  await go("/login"); await shell("/login");
  const idle = await shot("login-idle");
  expect(`login idle is 2x at ${tag}`, idle.width === width * 2, `${idle.width}px wide`);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect(`login: empty fields say what is missing at ${tag}`, await visible(page, page.getByText("Enter your email.")) && await visible(page, page.getByText("Enter your password.")));
  await shot("login-field-error");
  if (local) {
    await page.getByLabel("Email address").fill("verify-admin@example.test"); await page.getByLabel("Password", { exact: true }).fill("not-the-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    expect(`login: the real refusal sits under Sign in at ${tag}`, await visible(page, page.getByRole("alert").filter({ hasText: "Check your email and password and try again." })));
    await shot("login-server-error");
  }
  await page.getByLabel("Email address").fill(""); await page.getByRole("button", { name: "Send me a new link" }).click();
  expect(`login: an empty Email is an error on Email for Send me a new link at ${tag}`, await visible(page, page.getByText("Enter your email first.")));
  if (local) {
    await page.getByLabel("Email address").fill("nobody@example.test"); await page.getByRole("button", { name: "Send me a new link" }).click();
    expect(`login: the new-link answer is a status under its button at ${tag}`, await visible(page, page.getByRole("status").filter({ hasText: "If that login exists, a new link is on its way." })));
    await shot("login-link-sent");
  }

  await go("/reset-password"); await shell("/reset-password");
  await shot("forgot-idle");
  await page.getByRole("button", { name: "Send reset link" }).click();
  expect(`forgot password: an empty email is a field error at ${tag}`, await visible(page, page.getByText("Enter your email.")));
  await shot("forgot-field-error");

  await go(`/reset-password?token=${MADE_UP}`); await shell("/reset-password?token");
  await shot("reset-idle");
  await page.getByLabel("New password", { exact: true }).fill("long-enough-1"); await page.getByLabel("Confirm password", { exact: true }).fill("long-enough-2");
  await page.getByRole("button", { name: "Set new password" }).click();
  expect(`set new password: a mismatch is a field error at ${tag}`, await visible(page, page.getByText("The passwords do not match.")));
  await shot("reset-field-error");
  if (local) {
    await page.getByLabel("Confirm password", { exact: true }).fill("long-enough-1"); await page.getByRole("button", { name: "Set new password" }).click();
    expect(`set new password: the real refusal of a made-up token is an alert at ${tag}`, await visible(page, page.getByRole("alert").filter({ hasText: "Use a current link and try again." })));
    await shot("reset-server-error");
  }

  await go(`/accept-invite?token=${DEAD}`); await shell("/accept-invite (expired)");
  expect(`expired link: the notice and Send me a new link, no password form at ${tag}`, await visible(page, page.getByText("Invalid or expired link", { exact: true })) && await page.getByLabel("New password").count() === 0);
  await shot("expired-idle");
  await page.getByRole("button", { name: "Send me a new link" }).click();
  expect(`expired link: an empty email is a field error at ${tag}`, await visible(page, page.getByText("Enter your email first.")));
  await shot("expired-field-error");

  if (local) {
    await go(`/accept-invite?token=${TOKEN}`); await shell("/accept-invite (open)");
    expect(`invitation: the greeting is the h1 at ${tag}`, await visible(page, page.getByRole("heading", { name: "Marcus, welcome to FUTXPERFORM" })));
    await shot("invite-idle");
    await go("/launch"); await shell("/launch");
    expect(`launch: the email step at ${tag}`, await visible(page, page.getByRole("heading", { name: "Activate your account" })));
    await shot("launch-email-idle");
    const signedIn = await s.context.request.post(`${s.base}/api/auth/sign-in/email`, { data: { email: "auth-visual-change@example.test", password: "auth-visual-Password-1" }, headers: { origin: s.base }, failOnStatusCode: false });
    if (signedIn.ok()) {
      await go("/change-password"); await shell("/change-password");
      expect(`change password: the form for an account on its default password at ${tag}`, await visible(page, page.getByRole("heading", { name: "Set your password" })));
      await shot("change-idle");
      await page.getByLabel("New password", { exact: true }).fill("short"); await page.getByLabel("Confirm new password").fill("short");
      await page.getByRole("button", { name: "Save password" }).click();
      expect(`change password: a short password is a field error at ${tag}`, await visible(page, page.getByText("Use a new password of at least 8 characters.")));
      await shot("change-field-error");
    } else expect(`change password: sign-in of the seeded account at ${tag}`, false, `answered ${signedIn.status()}; run verify:auth-seed`);
  }
  expect(`no page error at ${tag}`, s.log.pageErrors.length === 0, s.log.pageErrors.join("; "));
  await s.close();
}
console.log(`evidence: ${out}`);
const failed = results.filter(result => !result.ok);
console.log(`${results.length - failed.length}/${results.length} PASS`);
process.exit(failed.length ? 1 : 0);
