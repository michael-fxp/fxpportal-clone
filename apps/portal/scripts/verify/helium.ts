/**
 * Helper for the `fxp-qa` skill (plan 0058). Starts a separate Helium with a throwaway profile and the DevTools port open, attaches Playwright over CDP,
 * records network requests and console output to a JSON file, then stops Helium and deletes the profile.
 *
 *   pnpm --filter @fxp/portal verify:helium --url http://localhost:3000/closers/onboarding --out /tmp/fxp-verify.json [--seconds 120] [--login] [--video /tmp/fxp-qa.mp4] [--blur "<css selector>"]
 *
 * It records until --seconds elapse (default 120), until the file `<out>.stop` appears, or until it gets SIGINT/SIGTERM. Whoever drives the browser (computer use or --login) acts meanwhile.
 * --login signs in on /login with VERIFY_EMAIL and VERIFY_PASSWORD from the environment: the local throwaway admin only.
 * --video records the page as an MP4 with no audio track (DevTools screencast, needs ffmpeg). It starts after --login, so the sign-in is not filmed. --blur blurs matching elements on every page, from before the first frame.
 *
 * Safety: only localhost URLs are accepted. Request and response headers and cookies are never recorded; URL query values for secret-looking names and secret-looking console
 * text are replaced with [redacted]. Only the Helium process this script starts is stopped. The user's own Helium is never touched.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { redactText, redactUrl } from "./redact";
import { applyBlur, concatList, ffmpegArgs, type VideoFrame } from "./video";

const HELIUM = "/Applications/Helium.app/Contents/MacOS/Helium";
const PORT = 9222;
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

const startUrl = arg("url") ?? "http://localhost:3000/";
const out = resolve(arg("out") ?? join(tmpdir(), "fxp-verify.json"));
const seconds = Number(arg("seconds") ?? 120);
const videoArg = arg("video");
const video = videoArg ? resolve(videoArg) : undefined;
const blur = arg("blur");
const host = new URL(startUrl).hostname;
if (!["localhost", "127.0.0.1"].includes(host)) { console.error(`Refusing ${host}: only localhost is allowed (never production or staging).`); process.exit(2); }

type NetworkEntry = { time: string; method: string; url: string; resourceType: string; status: number | null; failure: string | null };
type ConsoleEntry = { time: string; type: string; text: string; location: string };
const network: NetworkEntry[] = [];
const consoleLog: ConsoleEntry[] = [];
const pageErrors: { time: string; message: string }[] = [];

const watch = (page: Page) => {
  const pending = new Map<unknown, NetworkEntry>();
  page.on("request", request => {
    const entry: NetworkEntry = { time: new Date().toISOString(), method: request.method(), url: redactUrl(request.url()), resourceType: request.resourceType(), status: null, failure: null };
    pending.set(request, entry);
    network.push(entry);
  });
  page.on("response", response => { const entry = pending.get(response.request()); if (entry) entry.status = response.status(); });
  page.on("requestfailed", request => { const entry = pending.get(request); if (entry) entry.failure = redactText(request.failure()?.errorText ?? "failed"); });
  page.on("console", message => {
    const where = message.location();
    consoleLog.push({ time: new Date().toISOString(), type: message.type(), text: redactText(message.text()), location: redactUrl(where.url ?? "") });
  });
  page.on("pageerror", error => pageErrors.push({ time: new Date().toISOString(), message: redactText(error.message) }));
};

const frames: VideoFrame[] = [];
const frameDir = video ? mkdtempSync(join(tmpdir(), "helium-verify-frames-")) : undefined;

const screencast = async (context: BrowserContext, page: Page, dir: string) => {
  const session = await context.newCDPSession(page);
  session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = join(dir, `${String(frames.length).padStart(7, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64"));
    frames.push({ file, seconds: metadata.timestamp ?? Date.now() / 1000 });
    session.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined); // the page closed; its frames are already saved
  });
  await session.send("Page.startScreencast", { format: "jpeg", quality: 80, maxWidth: 1600, maxHeight: 900 });
};

const encodeVideo = (output: string, dir: string, endSeconds: number) => {
  const list = join(dir, "frames.txt");
  writeFileSync(list, concatList(frames, endSeconds));
  const encoded = spawnSync("ffmpeg", ffmpegArgs(list, output), { encoding: "utf8" });
  if (encoded.status !== 0) throw new Error(`ffmpeg failed: ${encoded.stderr || encoded.error?.message}`);
  console.log(`Wrote ${output} (${frames.length} frames, no audio)`);
};

const profile = mkdtempSync(join(tmpdir(), "helium-verify-"));
let helium: ChildProcess | undefined;
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { stopping = true; });

const stopHelium = async () => {
  if (helium?.pid && helium.exitCode === null) {
    try { process.kill(-helium.pid, "SIGTERM"); } catch { /* already gone */ }
    for (let i = 0; i < 50 && helium.exitCode === null; i++) await sleep(100);
    if (helium.exitCode === null) { try { process.kill(-helium.pid, "SIGKILL"); } catch { /* already gone */ } }
  }
  rmSync(profile, { recursive: true, force: true });
  if (frameDir) rmSync(frameDir, { recursive: true, force: true });
};

const main = async () => {
  if (video && spawnSync("ffmpeg", ["-version"]).status !== 0) throw new Error("--video needs ffmpeg on the PATH (brew install ffmpeg). Nothing was started.");
  if (blur && !video) throw new Error("--blur only applies to --video.");
  const taken = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false);
  if (taken) throw new Error(`Port ${PORT} already answers; stop whatever uses it first. Nothing was started.`);
  // The binary is started directly (not through `open`) so there is a pid to stop and the user's own Helium is untouched.
  helium = spawn(HELIUM, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "about:blank"], { detached: true, stdio: "ignore" });
  console.log(`Helium started (pid ${helium.pid}), profile ${profile}`);
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) { await sleep(200); ready = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(r => r.ok, () => false); }
  if (!ready) throw new Error("Helium did not open the DevTools port in 20 seconds.");

  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
  const context = browser.contexts()[0] ?? await browser.newContext();
  context.on("page", watch);
  const page = context.pages()[0] ?? await context.newPage();
  context.pages().forEach(watch);

  await page.goto(startUrl, { waitUntil: "domcontentloaded" });
  if (flag("login")) {
    const email = process.env.VERIFY_EMAIL, password = process.env.VERIFY_PASSWORD;
    if (!email || !password) throw new Error("--login needs VERIFY_EMAIL and VERIFY_PASSWORD in the environment.");
    if (!page.url().includes("/login")) await page.goto(new URL("/login", startUrl).toString());
    await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => undefined); // let the form hydrate, or it submits as a GET with the password in the URL
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 15000 });
    if (new URL(page.url()).pathname !== new URL(startUrl).pathname) await page.goto(startUrl, { waitUntil: "domcontentloaded" });
  }
  if (blur) {
    await context.addInitScript(applyBlur, blur);
    await Promise.all(context.pages().map(open => open.evaluate(applyBlur, blur)));
  }
  if (frameDir) {
    const dir = frameDir;
    context.on("page", opened => { screencast(context, opened, dir).catch(error => console.error(`No video from a new tab: ${error instanceof Error ? error.message : error}`)); });
    await Promise.all(context.pages().map(open => screencast(context, open, dir)));
  }
  console.log(`Recording until ${seconds}s pass, ${out}.stop appears, or a stop signal arrives.`);

  const deadline = Date.now() + seconds * 1000;
  while (!stopping && Date.now() < deadline && !existsSync(`${out}.stop`)) await sleep(500);
  await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => undefined);

  const finalUrl = redactUrl(page.url());
  writeFileSync(out, JSON.stringify({
    startedFrom: redactUrl(startUrl), finalUrl, recordedAt: new Date().toISOString(),
    note: "Headers and cookies are never recorded. Secret-looking query values and console text are replaced with [redacted].",
    summary: {
      requests: network.length,
      failedOrError: network.filter(n => n.failure || (n.status !== null && n.status >= 400)).length,
      consoleErrors: consoleLog.filter(c => c.type === "error").length,
      consoleWarnings: consoleLog.filter(c => c.type === "warning").length,
      pageErrors: pageErrors.length
    },
    network, console: consoleLog, pageErrors
  }, null, 2));
  console.log(`Wrote ${out}`);
  await browser.close().catch(() => undefined);
  if (video && frameDir) encodeVideo(video, frameDir, Date.now() / 1000);
};

let code = 0;
try { await main(); } catch (error) { console.error(error instanceof Error ? error.message : error); code = 1; }
finally {
  await stopHelium();
  rmSync(`${out}.stop`, { force: true });
  console.log(`Helium stopped, profile ${existsSync(profile) ? "STILL PRESENT" : "deleted"}.`);
}
process.exit(code);
