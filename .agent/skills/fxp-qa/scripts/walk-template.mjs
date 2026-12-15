// Template walk (proven 2026-12-15: sign in -> / -> /users). Copy into apps/portal as qa-walk.tmp.mjs (so @playwright/test resolves), edit the walk, run:
//   OUT=/tmp/fxp-qa-evidence VERIFY_EMAIL=... VERIFY_PASSWORD=... node qa-walk.tmp.mjs && rm qa-walk.tmp.mjs
// Writes screenshots + log.json (failed requests >= 400, console errors/warnings, page errors) to $OUT.
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
const out = process.env.OUT ?? "/tmp/fxp-qa-evidence"; mkdirSync(out, { recursive: true });
const log = { network: [], console: [], pageErrors: [] };
const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = browser.contexts()[0].pages()[0] ?? await browser.contexts()[0].newPage();
page.on("response", r => { if (r.status() >= 400) log.network.push(`${r.request().method()} ${r.url().split("?")[0]} ${r.status()}`); });
page.on("requestfailed", r => log.network.push(`${r.method()} ${r.url().split("?")[0]} failed ${r.failure()?.errorText}`));
page.on("console", m => { if (["error","warning"].includes(m.type())) log.console.push(`${m.type()}: ${m.text().slice(0,200)}`); });
page.on("pageerror", e => log.pageErrors.push(e.message.slice(0,200)));
await page.emulateMedia({ colorScheme: "dark" });
await page.goto("http://localhost:3000/login"); await page.waitForLoadState("networkidle");
await page.screenshot({ path: `${out}/1-login.png` });
await page.locator('input[name="email"]').fill(process.env.VERIFY_EMAIL);
await page.locator('input[name="password"]').fill(process.env.VERIFY_PASSWORD);
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL(u => !u.pathname.startsWith("/login"), { timeout: 60000 }); await page.waitForLoadState("networkidle");
log.landed = new URL(page.url()).pathname;
await page.screenshot({ path: `${out}/2-signed-in.png` });
await page.goto("http://localhost:3000/users"); await page.waitForLoadState("networkidle");
log.usersHasAdmin = await page.getByText(process.env.VERIFY_EMAIL).count();
await page.screenshot({ path: `${out}/3-users.png` });
writeFileSync(`${out}/log.json`, JSON.stringify(log, null, 2)); await browser.close();
