#!/usr/bin/env node
// One signed-in page at 2x: PNG, ARIA snapshot and request/console log.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/shot.mjs <path-or-url> <out.png> [--width 390|1280] [--as admin|player:<seed state>]
//        [--target local|staging] [--email-file F --password-file F] [--theme dark|light] [--full] [--blur "<css>"] [--wait-for "<text>"]
// Writes <out>.png, <out>.aria.txt and <out>.log.json. Exit 0 written, 1 failed, 3 refused.
import { baseOf, capture, open, parseArgs, pngSize, refuseOrExit } from "./lib.mjs";

const argv = process.argv.slice(2);
refuseOrExit(argv);
const options = parseArgs(argv, ["full", "headed"]);
const [where, out] = options._;
if (!where || !out) { console.error("usage: shot.mjs <path-or-url> <out.png> [--width 390] [--as admin|player:<state>] [--target local|staging] [--email-file F --password-file F]"); process.exit(3); }
const target = options.target ?? "local";
const base = baseOf(target);
if (/^https?:/.test(where) && new URL(where).origin !== base) { console.error(`Refusing: ${new URL(where).origin} is not the ${target} target ${base}.`); process.exit(3); }

const session = await open({ target, as: options.as, emailFile: options["email-file"], passwordFile: options["password-file"], width: options.width ?? 390, theme: options.theme ?? "dark", headed: options.headed })
  .catch(error => { console.error(`shot failed: ${String(error.message).split("\n")[0]}`); process.exit(1); });
try {
  const res = await session.page.goto(where, { waitUntil: "networkidle", timeout: 120_000 });
  if (options["wait-for"]) await session.page.getByText(options["wait-for"]).first().waitFor({ timeout: 30_000 });
  const png = await capture(session, out, { fullPage: !!options.full, blur: options.blur ?? "" });
  const size = pngSize(png);
  console.log(`${png} ${size.width}x${size.height} (${res?.status() ?? "?"} ${new URL(session.page.url()).pathname}; ${session.log.network.length} failed requests, ${session.log.console.length} console errors/warnings, ${session.log.pageErrors.length} page errors)`);
} catch (error) {
  console.error(`shot failed: ${String(error.message).split("\n")[0]}`);
  process.exitCode = 1;
} finally { await session.close(); }
