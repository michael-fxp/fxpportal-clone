// Template walk (proven 2026-12-15: sign in -> / -> /users). Copy into apps/portal as qa-walk.tmp.mjs (so @playwright/test and
// scripts/verify/redact.ts resolve; Node 22.18+ strips the .ts types), edit the walk, run:
//   OUT=/tmp/fxp-qa-evidence BLUR="table td" VERIFY_EMAIL=... VERIFY_PASSWORD=... node qa-walk.tmp.mjs && rm qa-walk.tmp.mjs
// Writes screenshots + log.json (failed requests >= 400, console errors/warnings, page errors; all redacted) to $OUT.
// BLUR = comma-separated CSS selectors blurred before every capture (same role as verify:helium --blur).
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { redactText, redactUrl } from "./scripts/verify/redact.ts";
const out = process.env.OUT ?? "/tmp/fxp-qa-evidence"; mkdirSync(out, { recursive: true });
const blur = process.env.BLUR ?? "";
const log = { network: [], console: [], pageErrors: [] };
const TOKEN_SEGMENT = /^[A-Za-z0-9_-]{16,}$/;
const cleanUrl = raw => { const url = new URL(redactUrl(raw)); url.pathname = url.pathname.split("/").map((s, i, all) => TOKEN_SEGMENT.test(s) || ["pay", "accept-invite", "reset-password"].includes(all[i - 1]) && s ? "[redacted]" : s).join("/"); return url.toString().replaceAll("%5Bredacted%5D", "[redacted]"); };
const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
const page = browser.contexts()[0].pages()[0] ?? await browser.contexts()[0].newPage();
page.on("response", r => { if (r.status() >= 400) log.network.push(`${r.request().method()} ${cleanUrl(r.url())} ${r.status()}`); });
page.on("requestfailed", r => log.network.push(`${r.method()} ${cleanUrl(r.url())} failed ${redactText(r.failure()?.errorText ?? "")}`));
page.on("console", m => { if (["error","warning"].includes(m.type())) log.console.push(`${m.type()}: ${redactText(m.text()).slice(0,200)}`); });
page.on("pageerror", e => log.pageErrors.push(redactText(e.message).slice(0,200)));
const shot = async name => { if (blur) await page.addStyleTag({ content: `${blur} { filter: blur(8px) !important; }` }); await page.screenshot({ path: `${out}/${name}.png` }); };
await page.emulateMedia({ colorScheme: "dark" });
await page.goto("http://localhost:3000/login"); await page.waitForLoadState("networkidle");
await shot("1-login");
await page.locator('input[name="email"]').fill(process.env.VERIFY_EMAIL);
await page.locator('input[name="password"]').fill(process.env.VERIFY_PASSWORD);
await page.getByRole("button", { name: "Sign in" }).click();
await page.waitForURL(u => !u.pathname.startsWith("/login"), { timeout: 60000 }); await page.waitForLoadState("networkidle");
log.landed = new URL(page.url()).pathname;
await shot("2-signed-in");
await page.goto("http://localhost:3000/users"); await page.waitForLoadState("networkidle");
log.usersHasAdmin = await page.getByText(process.env.VERIFY_EMAIL).count();
await shot("3-users");
writeFileSync(`${out}/log.json`, JSON.stringify(log, null, 2)); await browser.close();
