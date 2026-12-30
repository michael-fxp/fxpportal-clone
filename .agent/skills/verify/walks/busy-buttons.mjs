#!/usr/bin/env node
// features/busy-buttons.md: a button that sends turns off and holds the top bar while it works (#898), on the local server: players at 390 px, staff at 1280 px.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/busy-buttons.mjs [--headed] [--slow <ms>] [--only signin,launch,receipt,paid,cv,video,staff] [--theme light|dark] [--quick]
// Local only. The walk answers every send itself (page.route) after --slow ms (1,200 by default), so no button changes the database; the one real request is a sign-in. --headed shows the
// browser and stops after each state for half of --slow: use --headed --slow 3000 to watch or record. --quick leaves out the 20-second action. By SQL it adds one payment link and one video
// in review (prefix verify898) and removes them, with the CV draft that the form saves by itself.
// Prints the evidence folder and one PASS/FAIL line per expectation. Exit 0 all PASS, 1 a FAIL.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PORTAL, adminPassword, capture, evidenceDir, open, parseArgs, settle } from "../scripts/lib.mjs";

const args = parseArgs(process.argv.slice(2), ["headed", "quick"]), headed = !!args.headed, theme = args.theme === "light" ? "light" : "dark";
const HOLD = Math.max(800, Number(args.slow) || 1200), PAUSE = headed ? Math.round(HOLD / 2) : 0, only = args.only ? String(args.only).split(",") : null;
const out = evidenceDir(`busy-buttons-898-${theme}`), results = [];
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).flatMap(part => part.results ?? []);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const TOKEN = "e8".repeat(32), now = new Date().toISOString(), CV_PLAYER = "skipped-seed-funds-received", VIDEO_PLAYER = "skipped-seed-funds-received-split";
const PDF = { name: "receipt.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n") };
const PNG = { name: "photo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") };
const CLEAN = "DELETE FROM payment_links WHERE id = 'verify898-link'; DELETE FROM player_videos WHERE id = 'verify898-video'";
// The launch mode "everyone" opens /launch (it shows "Opens soon" without it). The walk puts the setting back as it was.
const LAUNCH = "launch_mode", launchBefore = sql(`SELECT value, updated_at FROM portal_settings WHERE key = '${LAUNCH}'`)[0];
const RESTORE = launchBefore ? `UPDATE portal_settings SET value = '${launchBefore.value}', updated_at = '${launchBefore.updated_at}' WHERE key = '${LAUNCH}'` : `DELETE FROM portal_settings WHERE key = '${LAUNCH}'`;
const hadDraft = sql(`SELECT 1 AS found FROM player_cv_answers WHERE contact_id = '${CV_PLAYER}'`).length > 0;

/**
 * In the page: when the bar came and went, in ms after the last press. `sample()` also reads the focused button every 50 ms into sessionStorage, which the next page can read:
 * Playwright answers nothing about a page while its next page is on the way.
 */
const WATCH = () => {
  const log = window.__bar = { press: 0, shown: [], gone: [] }, on = () => !!document.querySelector(".ds-top-loader");
  let timer;
  log.sample = () => {
    const rows = []; clearInterval(timer);
    timer = setInterval(() => {
      const node = document.activeElement;
      rows.push({ t: Math.round(performance.now() - log.press), off: node?.getAttribute("aria-disabled") === "true", busy: node?.getAttribute("aria-busy") === "true", bar: on() });
      try { sessionStorage.setItem("verify898", JSON.stringify(rows)); } catch { /* a full store ends the readings */ }
    }, 50);
  };
  const start = () => { let was = on(); new MutationObserver(() => { const is = on(); if (is !== was) { (is ? log.shown : log.gone).push(Math.round(performance.now() - log.press)); was = is; } }).observe(document.documentElement, { childList: true, subtree: true }); };
  if (document.documentElement) start(); else document.addEventListener("readystatechange", start, { once: true });
};
const sessions = [];
const as = async (who, width = 390) => {
  const session = await open({ width, theme, headed, ...(who ? { as: who } : {}) }); sessions.push(session);
  session.page.setDefaultTimeout(20_000); await session.page.addInitScript(WATCH);
  return session;
};
const go = async (page, path) => { await page.goto(path, { timeout: 60_000 }); await settle(page); };
const json = (status, body = {}) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
/** What a person and a screen reader get from `button` right now. */
const read = button => button.evaluate(node => {
  const bar = document.querySelector(".ds-top-loader"), status = document.querySelector(".ds-top-loader-status");
  return { off: node.getAttribute("aria-disabled") === "true", busy: node.getAttribute("aria-busy") === "true", native: node.disabled === true, focus: document.activeElement === node, words: node.textContent.trim(),
    bar: !!bar, barHidden: bar?.getAttribute("aria-hidden") === "true", status: status?.textContent ?? null, statusRole: status?.getAttribute("role") ?? null };
});
const bar = page => page.evaluate(() => ({ ...window.__bar, on: !!document.querySelector(".ds-top-loader") }));
/** Waits until `node` is not busy (or is gone) and, unless something else still holds it, until the bar is gone. */
const idle = async (page, node, barToo = true) => {
  await page.waitForFunction(element => !element.isConnected || element.getAttribute("aria-busy") !== "true", node, { timeout: 30_000 });
  if (barToo) await page.locator(".ds-top-loader").waitFor({ state: "detached", timeout: 10_000 }).catch(() => undefined);
};

/**
 * Holds the answer to `method url` for `hold` ms, then gives `answer` (or passes the request on when `answer` is "real"). Presses `button` once with Enter and twice with the pointer,
 * and reads it while the answer is held. Answers the number of requests, the reading and the button's element. The caller waits for what comes after the answer.
 * The element is found once: a busy button can have other words ("Loading…"), so a locator by name would wait for the old words and press again after the answer.
 */
async function press(session, label, { button, watch, url, method = "POST", answer, hold = HOLD, shot, presses = 3 }) {
  // `watch`: the button that shows the work, when the pressed one is the yes of a confirm window that closes.
  const { page } = session, pressed = await button.elementHandle(), node = watch ?? pressed; let sent = 0, answered;
  const done = new Promise(resolve => { answered = resolve; });
  const handler = async route => {
    if (route.request().method() !== method) return route.fallback();
    sent += 1; await wait(hold);
    await (answer === "real" ? route.continue() : route.fulfill(json(answer.status, answer.body))).catch(() => undefined);
    answered();
  };
  await page.route(url, handler);
  await pressed.focus();
  await page.evaluate(() => { Object.assign(window.__bar, { press: performance.now(), shown: [], gone: [] }); window.__bar.sample(); });
  await page.keyboard.press("Enter");
  // `force`: Playwright waits for a button with aria-disabled to turn on before it clicks, and that click would be a second send.
  for (let n = 1; n < presses; n++) await pressed.click({ force: true });
  await wait(Math.min(hold - 300, 600));
  const working = await read(node);
  expect(`${label}: off and marked busy while it works, not natively disabled`, working.off && working.busy && !working.native, `"${working.words}"`);
  expect(`${label}: the focus ${watch ? "is on the button that works" : "stays on the pressed button"}`, working.focus);
  expect(`${label}: the bar is on and not read; one status line says "Working…"`, working.bar && working.barHidden && working.status === "Working…" && working.statusRole === "status", JSON.stringify({ bar: working.bar, status: working.status }));
  if (shot) await page.screenshot({ path: join(out, `${shot}-working.png`) });
  await wait(PAUSE);
  await done; await page.unroute(url, handler);
  return { sent, working, hold, node, presses };
}
/** After a refusal: one request, the button usable with the focus on it, the message on the screen, and the bar from about 150 ms until the answer. */
async function refused(session, label, pressed, { message, shot }) {
  const { page } = session;
  await idle(page, pressed.node);
  const after = await read(pressed.node), seen = await bar(page), text = await page.getByText(message).first().isVisible().catch(() => false);
  expect(`${label}: one request${pressed.presses === 3 ? " for three presses" : ""}`, pressed.sent === 1, `${pressed.sent} sent`);
  expect(`${label}: after the error the button is usable, with the focus on it`, !after.off && !after.busy && !after.native && after.focus);
  expect(`${label}: the error message shows`, text, String(message));
  expect(`${label}: the bar came about 150 ms after the press and went after the answer`, seen.shown.length === 1 && seen.shown[0] >= 100 && seen.shown[0] <= 600 && !seen.on && seen.gone[0] >= pressed.hold, `shown at ${seen.shown[0]} ms, gone at ${seen.gone[0]} ms, answer after ${pressed.hold} ms`);
  expect(`${label}: the status line is empty again`, after.status === "");
  if (shot) await capture(session, join(out, `${shot}-error`));
  await wait(PAUSE);
}
/** After a yes that opens `next`: while that page is held, the button is still off and the bar still on; then the page shows. */
async function leaves(session, label, { button, next, shot, start }) {
  const { page } = session; let release;
  const held = new Promise(resolve => { release = resolve; });
  const gate = async route => { if (route.request().resourceType() !== "document") return route.fallback(); await held; await route.continue().catch(() => undefined); };
  await page.route(next, gate);
  const pressed = await start();
  await wait(Math.max(600, HOLD / 2));
  if (shot) {
    const picture = await Promise.race([page.context().newCDPSession(page).then(cdp => cdp.send("Page.captureScreenshot", { format: "png" })), wait(5_000).then(() => null)]).catch(() => null);
    if (picture) writeFileSync(join(out, `${shot}-leaving.png`), Buffer.from(picture.data, "base64")); else console.log(`NOT CAPTURED ${shot}-leaving.png`);
  }
  await wait(PAUSE);
  release(); await page.waitForURL(next, { timeout: 60_000 }); await page.unroute(next, gate); await settle(page);
  const rows = JSON.parse(await page.evaluate(() => sessionStorage.getItem("verify898")) ?? "[]").filter(row => row.t > pressed.hold + 250);
  expect(`${label}: one request, and from the answer until the next page shows the button is off and the bar is on`, pressed.sent === 1 && rows.length >= 5 && rows.every(row => row.off && row.busy && row.bar),
    `${rows.length} readings after the answer, the last ${rows.at(-1)?.t} ms after the press`);
  expect(`${label}: the next page shows and the bar is gone`, await page.locator(".ds-top-loader").count() === 0 && await button.count() === 0, new URL(page.url()).pathname);
  await wait(PAUSE);
}
/** A press that sends nothing: no bar, and the button is not turned off. */
async function quiet(session, label, button, after = 500) {
  const { page } = session;
  await page.evaluate(() => Object.assign(window.__bar, { press: performance.now(), shown: [], gone: [] }));
  await button.click(); await wait(after);
  const seen = await bar(page), state = await read(button).catch(() => ({ off: false, native: false }));
  expect(`${label}: no bar, and nothing turns off`, seen.shown.length === 0 && !state.off && !state.native);
}

const SCENES = {
  /** Sign in: the fast answer, the slow error, reduced motion, a long action, the next page and a page restored by Back. */
  async signin() {
    const session = await as(null), { page } = session, button = page.getByRole("button", { name: /^(Sign in|Signing in…)$/ }), URL_ = "**/api/auth/sign-in/email";
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.waitForFunction(() => { const form = document.querySelector("form"); return !!form && Object.keys(form).some(key => key.startsWith("__reactProps")); });
    const rest = await read(button);
    expect("AC13 AC22 at rest: an empty status line, no bar, the button on", rest.status === "" && rest.statusRole === "status" && !rest.bar && !rest.off && !rest.native);
    await page.getByLabel("Email address").fill("pay-funds-received@example.test"); await page.locator('input[name="password"]').fill(adminPassword());
    await capture(session, join(out, "1-signin-rest"));

    let fast = 0;
    const quick = async route => { fast += 1; await route.fulfill(json(401, { message: "Invalid email or password" })); };
    await page.route(URL_, quick);
    await page.evaluate(() => Object.assign(window.__bar, { press: performance.now(), shown: [], gone: [] }));
    await button.click(); await page.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor(); await wait(500); await page.unroute(URL_, quick);
    expect("AC4 an answer in under 150 ms shows no bar", fast === 1 && (await bar(page)).shown.length === 0);

    const refusal = await press(session, "AC1 AC2 AC3 AC12 AC13 Sign in", { button, url: URL_, answer: { status: 500, body: {} }, shot: "1-signin" });
    await refused(session, "AC2 AC3 AC7 Sign in", refusal, { message: /could not sign you in|Try again/i, shot: "1-signin" });

    await page.emulateMedia({ reducedMotion: "reduce" });
    const still = press(session, "AC14 Sign in with reduced motion", { button, url: URL_, answer: { status: 500, body: {} } });
    await page.locator(".ds-top-loader__bar").waitFor();
    const motion = await page.locator(".ds-top-loader__bar").evaluate(node => getComputedStyle(node).transitionDuration);
    expect("AC14 with reduced motion the bar is still (no transition)", /^0s(, 0s)*$/.test(motion) || parseFloat(motion) <= 0.001, motion);
    await idle(page, (await still).node); await page.emulateMedia({ reducedMotion: "no-preference" });

    if (!args.quick) {
      const long = press(session, "AC10 a 20-second action", { button, url: URL_, answer: { status: 500, body: {} }, hold: 20_000, presses: 1 });
      await wait(17_000);
      const late = await read(button);
      expect("AC10 after 17 seconds, past the 15-second limit of a page change, the button is still off and the bar still on", late.off && late.busy && late.bar);
      await idle(page, (await long).node);
    }

    // A yes with the page change stopped (204): the page stays as a page that was left. `pageshow` with `persisted` is what the Back button gives a page it restores.
    const stay = async route => { if (route.request().resourceType() !== "document") return route.fallback(); await route.fulfill({ status: 204 }); };
    await page.route(/\/$/, stay);
    await press(session, "AC15 Sign in, the page left", { button, url: URL_, answer: { status: 200, body: {} }, presses: 1 });
    await wait(600);
    const left = await read(button);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await idle(page, await button.elementHandle()); await page.unroute(/\/$/, stay);
    const back = await read(button);
    expect("AC15 a page restored by Back has a usable button", left.off && !back.off && !back.busy && !back.bar);

    await leaves(session, "AC5 Sign in", { button, next: /\/player\/home|\/$/, shot: "1-signin", start: () => press(session, "AC5 Sign in (real sign-in)", { button, url: URL_, answer: "real", presses: 2 }) });
  },

  /** Account activation: the 6th digit sends the code by itself. After a wrong code the boxes are empty and the first one has the focus. */
  async launch() {
    const session = await as(null), { page } = session, first = page.locator("#launch-code-1");
    await page.goto("/launch", { waitUntil: "networkidle" });
    await page.waitForFunction(() => { const form = document.querySelector("form"); return !!form && Object.keys(form).some(key => key.startsWith("__reactProps")); });
    await page.route("**/api/launch/send-code", route => route.fulfill(json(200, { message: "If this email can be activated, a code is on its way.", cooldownSeconds: 60 })));
    await page.getByLabel("Email address").fill("verify-898@example.test");
    await page.getByRole("button", { name: "Send code", exact: true }).click();
    await first.waitFor();
    let sent = 0;
    await page.route("**/api/launch/verify-code", async route => { sent += 1; await wait(HOLD); await route.fulfill(json(400, {})); });
    await first.click();
    await page.evaluate(() => { Object.assign(window.__bar, { press: performance.now(), shown: [], gone: [] }); });
    await page.keyboard.type("123456", { delay: 80 });
    await wait(Math.min(HOLD - 300, 600));
    const verify = page.getByRole("button", { name: /^(Verify|Checking…)/ }), working = await read(await verify.elementHandle());
    expect("Verify after the 6th digit: off and marked busy, and the bar is on", working.off && working.busy && working.bar, `"${working.words}"`);
    await page.screenshot({ path: join(out, "1-launch-working.png") });
    await page.getByText("That code did not work.").waitFor(); await wait(300);
    const after = await page.evaluate(() => ({ focus: document.activeElement?.id, typed: [...document.querySelectorAll("input[id^=launch-code-]")].map(box => box.value).join("") }));
    expect("a wrong code: one request, the boxes are empty and the first box has the focus", sent === 1 && after.focus === "launch-code-1" && after.typed === "", JSON.stringify({ sent, ...after }));
    await capture(session, join(out, "1-launch-error"));
  },

  /** Send receipt on the payment link page (no sign-in). */
  async receipt() {
    const session = await as(null), { page } = session, button = page.getByRole("button", { name: /^(Send receipt|Sending…)$/ }), URL_ = `**/api/pay/${TOKEN}`;
    await go(page, `/pay/${TOKEN}`);
    await page.locator('input[type="file"]').first().setInputFiles(PDF); await page.getByRole("checkbox", { name: /privacy statement/ }).check();
    await capture(session, join(out, "2-receipt-rest"));
    const refusal = await press(session, "AC1 AC8 Send receipt", { button, url: URL_, answer: { status: 500, body: {} }, shot: "2-receipt" });
    await refused(session, "AC7 AC8 Send receipt (one file)", refusal, { message: "The receipt could not be sent. Try again.", shot: "2-receipt" });
    const sent = await press(session, "AC8 Send receipt, accepted", { button, url: URL_, answer: { status: 200, body: { ok: true } } });
    await page.getByText("Receipt received").waitFor();
    expect("AC8 one receipt for three presses, and never \"Link no longer valid\"", sent.sent === 1 && await page.getByText("Link no longer valid").count() === 0);
    await capture(session, join(out, "2-receipt-done"));
  },

  /** I have paid, on the payment step of a player who has not paid, and the buttons that do not send. */
  async paid() {
    const session = await as("player:awaiting_payment"), { page } = session, URL_ = "**/api/player/payment/**";
    await go(page, "/player/payment");
    await quiet(session, "AC16 Continue between steps", page.getByRole("button", { name: "Continue", exact: true }));
    await page.getByRole("heading", { name: "Pay and upload proof" }).waitFor();
    await quiet(session, "AC16 Copy amount", page.getByRole("button", { name: "Copy amount" }));
    await page.locator('input[type="file"]').first().setInputFiles(PDF);
    await quiet(session, "AC16 Continue after the file chooser", page.getByRole("button", { name: "Continue", exact: true }));
    const button = page.getByRole("button", { name: /^(I have paid|Sending…)/ });
    await button.waitFor();
    for (const box of await page.getByRole("checkbox").all()) if (!await box.isChecked()) await box.check();
    await capture(session, join(out, "3-paid-rest"));
    const refusal = await press(session, "AC1 AC2 I have paid", { button, url: URL_, answer: { status: 500, body: {} }, shot: "3-paid" });
    await refused(session, "AC7 I have paid", refusal, { message: "Your proof could not be sent. Try again.", shot: "3-paid" });
    await leaves(session, "AC5 I have paid", { button, next: /\/player\/(home|payment)/, shot: "3-paid", start: () => press(session, "AC5 I have paid, accepted", { button, url: URL_, answer: { status: 200, body: { ok: true } } }) });
  },

  /** The CV form: a save with no press, Send to team, and a photo upload that ends after it. */
  async cv() {
    const session = await as("player:funds_received"), { page } = session, SUBMIT = "**/api/player/cv/answers/submit", PHOTO = "**/api/player/cv/photo";
    await go(page, "/player/home"); await go(page, "/player/home?step=cv");
    const blank = page.getByRole("button", { name: /^Start blank/ });
    if (await blank.count()) await blank.click();
    const button = page.getByRole("button", { name: /^(Send to team|Sending…)$/ });
    await button.waitFor();

    await page.evaluate(() => Object.assign(window.__bar, { press: performance.now(), shown: [], gone: [] }));
    const saved = page.waitForResponse(response => response.url().endsWith("/api/player/cv/answers") && response.request().method() === "PUT", { timeout: 30_000 });
    await page.getByRole("textbox", { name: /^Place of birth/ }).fill(`Verify ${Date.now() % 1000}`);
    await saved; await wait(400);
    expect("AC17 the form saves itself with no bar, and Send to team stays on", (await bar(page)).shown.length === 0 && !(await read(button)).off);

    const refusal = await press(session, "AC1 AC2 Send to team", { button, url: SUBMIT, answer: { status: 500, body: {} }, shot: "4-cv" });
    await refused(session, "AC7 Send to team", refusal, { message: "Your answers could not be sent.", shot: "4-cv" });

    // The photo upload is held three times as long as Send to team.
    const upload = async route => { await wait(HOLD * 3); await route.fulfill(json(500, {})).catch(() => undefined); };
    await page.route(PHOTO, upload);
    await page.evaluate(() => Object.assign(window.__bar, { press: performance.now(), shown: [], gone: [] }));
    await page.locator('.cv-answers input[type="file"], input[type="file"][accept*="image"]').first().setInputFiles(PNG);
    await wait(300);
    const both = await press(session, "AC11 Send to team with a photo upload running", { button, url: SUBMIT, answer: { status: 500, body: {} }, presses: 1 });
    await idle(page, both.node, false);
    const between = await bar(page);
    expect("AC11 Send to team ended first and the bar is still on for the upload", both.sent === 1 && between.on && between.gone.length === 0);
    await page.locator(".ds-top-loader").waitFor({ state: "detached", timeout: HOLD * 4 + 5_000 });
    const end = await bar(page);
    // The readings start again at the press on Send to team, when the bar was already on: it never came a second time, and it went once.
    expect("AC11 one bar, and it ends when the upload ends", end.shown.length === 0 && end.gone.length === 1 && end.gone[0] > both.hold + 500, `Send to team answered after ${both.hold} ms, the bar went ${end.gone[0]} ms after that press`);
    await page.unroute(PHOTO, upload);

    // A yes: the step is read again from the server, and that answer is held too.
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const redraw = async route => { if (!route.request().headers().rsc) return route.fallback(); await held; await route.continue().catch(() => undefined); };
    await page.route(/\/player\/home/, redraw);
    const yes = await press(session, "AC6 Send to team, accepted", { button, url: SUBMIT, answer: { status: 200, body: { ok: true } } });
    await wait(Math.max(400, HOLD / 2));
    const waiting = await read(yes.node);
    expect("AC6 after the yes the button stays off until the updated step is drawn", yes.sent === 1 && waiting.off && waiting.busy && waiting.bar);
    await page.screenshot({ path: join(out, "4-cv-redraw.png") });
    release(); await idle(page, yes.node); await page.unroute(/\/player\/home/, redraw);
    expect("AC6 once the step is drawn the button is usable again", !(await read(button)).off);
  },

  /** Approve video, which opens the Shortlist form. */
  async video() {
    const session = await as("player:funds_received_split"), { page } = session, URL_ = "**/api/player/video/decision", button = page.getByRole("button", { name: "Approve video", exact: true });
    await go(page, "/player/home"); await go(page, "/player/home?step=video");
    await button.waitFor(); await button.scrollIntoViewIfNeeded();
    await capture(session, join(out, "5-video-rest"));
    const refusal = await press(session, "AC1 AC2 Approve video", { button, url: URL_, answer: { status: 500, body: {} }, shot: "5-video" });
    await refused(session, "AC7 Approve video", refusal, { message: "The video could not be updated. Try again.", shot: "5-video" });
    await leaves(session, "AC5 Approve video opens the Shortlist form", { button, next: /\/player\/(shortlist|home)/, shot: "5-video", start: () => press(session, "AC5 Approve video, accepted", { button, url: URL_, answer: { status: 200, body: { form: true } } }) });
  },

  /** Staff at 1280 px: Save registration, one action of the approval page, and a link. */
  async staff() {
    const session = await as("admin", 1280), { page } = session, URL_ = "**/api/onboarding", button = page.getByRole("button", { name: /^(Save registration|Saving…)$/ });
    const radio = (group, name) => page.getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click();
    const pick = async (combobox, option) => { await page.getByRole("combobox", { name: combobox }).click(); await page.getByRole("option", { name: option }).first().click(); };
    await page.goto("/onboarding", { waitUntil: "networkidle" });
    await page.getByRole("form", { name: "Player Onboarding" }).waitFor();
    await page.getByRole("button", { name: "Add player details" }).click();
    await page.getByRole("textbox", { name: "First name *" }).fill("Vera");
    await page.getByRole("textbox", { name: "Last name *" }).fill("Verify");
    await page.getByRole("textbox", { name: "Player's email address *" }).fill("verify-898@example.test");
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
    await pick(/^Route/, /\S/);
    await wait(1500);
    const study = page.getByRole("dialog").getByRole("combobox", { name: /^Case study/ });
    if (/Choose a case study/.test(await study.innerText())) { await study.click(); await page.getByRole("option").last().click(); }
    await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
    await button.scrollIntoViewIfNeeded();
    await capture(session, join(out, "6-staff-rest"));
    const refusal = await press(session, "AC21 AC1 AC2 Save registration", { button, url: URL_, answer: { status: 500, body: {} }, shot: "6-staff" });
    await refused(session, "AC21 AC7 Save registration", refusal, { message: "The application could not be sent. Try again.", shot: "6-staff" });
    await leaves(session, "AC21 AC5 Save registration", { button, next: /\/approvals\/seed-sub-proof-uploaded/, shot: "6-staff",
      start: () => press(session, "AC5 Save registration, accepted", { button, url: URL_, answer: { status: 200, body: { ok: true, id: "seed-sub-proof-uploaded" } } }) });

    // Funds Received asks first. The yes closes the window, and the button of the page shows the work.
    const funds = page.getByRole("button", { name: "Funds Received", exact: true }), other = page.getByRole("button", { name: "Reject / void", exact: true });
    await funds.scrollIntoViewIfNeeded();
    const watch = await funds.elementHandle();
    await funds.click();
    const yes = page.getByRole("dialog").getByRole("button", { name: "Funds Received", exact: true });
    await yes.waitFor(); await wait(PAUSE);
    const act = press(session, "AC21 Funds Received (approval page)", { button: yes, watch, presses: 1, url: "**/api/approvals/**", answer: { status: 500, body: { error: "The payment could not be recorded. Try again." } }, shot: "6-staff-approval" });
    await wait(500);
    expect("AC21 the other buttons of the page wait while one works", await other.isDisabled());
    await refused(session, "AC21 AC7 Funds Received", await act, { message: "The payment could not be recorded. Try again.", shot: "6-staff-approval" });
    expect("AC21 after the answer the other buttons are on again", await other.isEnabled());

    // A link to another page: the bar of #372, as before.
    const slow = async route => { if (route.request().headers().rsc) await wait(HOLD); await route.continue().catch(() => undefined); };
    await page.route(/\/players(\?|$)/, slow);
    await page.evaluate(() => Object.assign(window.__bar, { press: performance.now(), shown: [], gone: [] }));
    await page.getByRole("navigation").getByRole("link", { name: "Players", exact: true }).click();
    await page.locator(".ds-top-loader").waitFor({ timeout: 10_000 }).catch(() => undefined);
    expect("AC18 a link to another page shows the bar, as before", (await bar(page)).shown.length === 1);
    await page.waitForURL(/\/players/, { timeout: 60_000 }); await page.unroute(/\/players(\?|$)/, slow);
  },
};

try {
  sql(`${CLEAN}; INSERT INTO portal_settings(key, value, updated_at) VALUES ('${LAUNCH}', 'everyone', '${now}') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;
    INSERT INTO payment_links(id, submission_id, token_hash, payment_url, created_by_user_id, created_at, expires_at)
    VALUES ('verify898-link', 'seed-sub-awaiting-payment', '${createHash("sha256").update(TOKEN).digest("hex")}', NULL, (SELECT id FROM account WHERE email = 'verify-admin@example.test'), '${now}', '2099-01-01T00:00:00.000Z');
    INSERT INTO player_videos(id, ghl_contact_id, player_name, status, review_sent_at, created_at, updated_at) VALUES ('verify898-video', '${VIDEO_PLAYER}', 'Verify Player', 'player_review', '${now}', '${now}', '${now}')`);
  for (const [name, scene] of Object.entries(SCENES)) {
    if (only && !only.includes(name)) continue;
    console.log(`--- ${name}`);
    try { await scene(); }
    catch (error) { expect(`${name}: the scene ran`, false, String(error.message).split("\n").slice(0, 3).join(" ")); await sessions.at(-1)?.page.screenshot({ path: join(out, `${name}-failed.png`), fullPage: true }).catch(() => undefined); }
    await sessions.pop()?.close();
  }
} finally {
  for (const session of sessions) await session.close().catch(() => undefined);
  sql(`${CLEAN}; ${RESTORE}${hadDraft ? "" : `; DELETE FROM player_cv_answers WHERE contact_id = '${CV_PLAYER}'`}`);
}
console.log(`Evidence: ${out}`);
process.exit(results.length && results.every(Boolean) ? 0 : 1);
