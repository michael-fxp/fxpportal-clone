/**
 * Silent local walkthrough for PR #191. Run the local player auth setup first,
 * then `pnpm --filter @fxp/portal exec tsx e2e/record-player-shell.ts /tmp/player-shell.mp4`.
 * Requires Chromium for Playwright and FFmpeg.
 */
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, devices } from "@playwright/test";

const baseURL = "http://localhost:3000";
const framePath = "/__qa/player-shell-frame";
const phone = { width: 375, height: 812 };
const canvas = { width: 640, height: 960 };

// Titanium bezel, rounded screen and separate status area from the PR #166 demo
// (apps/demo-video/scripts/build.mjs, commit 3dcea717). The island sits above the app.
const frameHtml = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Player portal walkthrough</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #e8e6e3; }
  .bezel {
    padding: 9px;
    border-radius: 49px;
    background: linear-gradient(150deg, #dcd9d3 0%, #9c9891 22%, #cfcbc4 48%, #85827c 74%, #c4c0b9 100%);
    box-shadow: inset 0 0 0 1.5px #ffffff73, inset 0 0 0 4px #0004, 0 18px 36px #0004;
  }
  .screen {
    overflow: hidden;
    border-radius: 40px;
    background: #121214;
    box-shadow: 0 0 0 4px #050506;
  }
  .status { position: relative; height: 50px; color: #f5f5f7; font: 600 15px/1 system-ui; }
  .time { position: absolute; left: 33px; top: 20px; }
  .island {
    position: absolute;
    left: 50%;
    top: 10px;
    width: 112px;
    height: 31px;
    transform: translateX(-50%);
    border-radius: 18px;
    background: #000;
  }
  .battery {
    position: absolute;
    right: 32px;
    top: 21px;
    width: 23px;
    height: 12px;
    padding: 2px;
    border: 1px solid #f5f5f780;
    border-radius: 4px;
  }
  .battery::before { content: ""; display: block; width: 80%; height: 100%; border-radius: 1px; background: #f5f5f7; }
  iframe { display: block; width: ${phone.width}px; height: ${phone.height}px; border: 0; }
</style>
<div class="bezel">
  <div class="screen">
    <div class="status" aria-hidden="true">
      <span class="time">9:41</span><span class="island"></span><span class="battery"></span>
    </div>
    <iframe title="Player portal" src="/player/home"></iframe>
  </div>
</div>`;

async function record(output: string) {
  const recordingDir = await mkdtemp(join(tmpdir(), "fxp-player-shell-"));
  try {
    const browser = await chromium.launch();
    let recordingPath: string;
    let trimStart: number;
    try {
      const context = await browser.newContext({
        ...devices["iPhone 15 Pro"],
        baseURL,
        colorScheme: "dark",
        deviceScaleFactor: 1,
        viewport: canvas,
        screen: canvas,
        storageState: resolve("e2e/.auth/player.json"),
        recordVideo: { dir: recordingDir, size: canvas },
      });
      await context.route(new URL(framePath, baseURL).href, route =>
        route.fulfill({ contentType: "text/html", body: frameHtml }),
      );

      const page = await context.newPage();
      const recordingStarted = performance.now();
      await page.goto(framePath);
      const portal = page.frameLocator('iframe[title="Player portal"]');
      const steps = portal.getByRole("navigation", { name: "Setup steps" });
      // The journey is a disclosure row, closed on a phone: open it before picking a step (picking one folds it again).
      const journey = portal.locator(".ds-player-strip .ds-progress-disclosure__toggle");
      const openJourney = async () => { if (await journey.getAttribute("aria-expanded") === "false") await journey.tap(); };
      await journey.waitFor();
      trimStart = Math.max(0, (performance.now() - recordingStarted) / 1000 - 0.15);
      const viewport = await portal.locator("html").evaluate(node => ({
        width: node.ownerDocument.defaultView?.innerWidth,
        height: node.ownerDocument.defaultView?.innerHeight,
        touchPoints: node.ownerDocument.defaultView?.navigator.maxTouchPoints ?? 0,
      }));
      if (viewport.width !== phone.width || viewport.height !== phone.height || viewport.touchPoints < 1) {
        throw new Error(`Unexpected player viewport: ${JSON.stringify(viewport)}`);
      }

      const pause = () => page.waitForTimeout(2000);
      const scroll = (toBottom: boolean) => portal.locator("html").evaluate((node, bottom) => {
        node.ownerDocument.defaultView?.scrollTo(0, bottom ? node.scrollHeight : 0);
      }, toBottom);

      await pause();
      await openJourney();
      await steps.getByRole("button", { name: /Payment & approval/i }).tap();
      await pause();
      await scroll(true);
      await pause();
      await scroll(false);
      await openJourney();
      await steps.getByRole("button").last().tap();
      await pause();
      await scroll(false);
      await portal.getByRole("button", { name: "Your account" }).tap();
      await pause();
      await portal.getByRole("menuitem", { name: "My profile" }).tap();
      const playerInformation = portal.getByRole("heading", { name: "Player Information" });
      await playerInformation.waitFor();
      await pause();
      await playerInformation.evaluate(heading => heading.scrollIntoView({ block: "center" }));
      await pause();

      await context.close();
      recordingPath = await page.video()!.path();
    } finally {
      await browser.close();
    }

    execFileSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-n", "-i", recordingPath,
      "-ss", trimStart.toFixed(3), "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output,
    ], { stdio: "inherit" });
  } finally {
    await rm(recordingDir, { recursive: true, force: true });
  }
}

const output = process.argv[2];
if (!output || !output.endsWith(".mp4")) {
  throw new Error("Usage: tsx e2e/record-player-shell.ts /path/to/new-video.mp4");
}
record(resolve(output)).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
