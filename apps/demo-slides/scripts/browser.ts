/**
 * Browser launcher for capture.ts and pdf.ts. Prefers the installed Helium (or DEMO_BROWSER_PATH), launched by Playwright
 * over a pipe with its own temporary profile: no DevTools port, so a Helium the user runs with --remote-debugging-port is never touched,
 * and Playwright deletes the profile on close. Falls back to Playwright's Chromium, then the Chrome channel, only when no Helium is installed.
 */
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright-core";

export const HELIUM_PATH = "/Applications/Helium.app/Contents/MacOS/Helium";

/** The browser binary to use: DEMO_BROWSER_PATH, else Helium when installed, else undefined (Playwright's own). */
export function browserExecutable(env: NodeJS.ProcessEnv = process.env, exists: (file: string) => boolean = existsSync): string | undefined {
  const override = env.DEMO_BROWSER_PATH?.trim();
  if (override) return override;
  return exists(HELIUM_PATH) ? HELIUM_PATH : undefined;
}

export async function launchBrowser(): Promise<Browser> {
  const args = ["--disable-gpu-sandbox", "--font-render-hinting=none"];
  const executablePath = browserExecutable();
  if (executablePath) {
    console.log(`Browser: ${executablePath} (headless, temporary profile)`);
    return chromium.launch({ executablePath, headless: true, args });
  }
  try {
    return await chromium.launch({ headless: true, args });
  } catch {
    return await chromium.launch({ channel: "chrome", headless: true, args });
  }
}
