import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { buildDeck, PKG_ROOT } from "./build";
import { startStaticServer } from "./server-util";

async function launchBrowser() {
  const args = ["--disable-gpu-sandbox", "--font-render-hinting=none"];
  try {
    return await chromium.launch({ headless: true, args });
  } catch {
    return await chromium.launch({ channel: "chrome", headless: true, args });
  }
}

export async function exportPdf(rootDir = PKG_ROOT): Promise<{ pdfPath: string; slideCount: number }> {
  const distDir = buildDeck(rootDir);
  const outDir = path.join(rootDir, "out");
  mkdirSync(outDir, { recursive: true });
  const pdfPath = path.join(outDir, "onboarding.pdf");

  const { url, close } = await startStaticServer({ rootDir: distDir, host: "127.0.0.1", port: 0 });
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, colorScheme: "dark" });
    const page = await context.newPage();
    await page.goto(`${url}/index.html?print-pdf`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => {
      const reveal = (window as unknown as { Reveal?: { isReady?: () => boolean } }).Reveal;
      return Boolean(reveal?.isReady?.()) && document.querySelectorAll(".pdf-page").length > 0;
    }, { timeout: 20_000 });
    await page.evaluate(() => document.fonts?.ready);

    const slideCount = await page.locator(".pdf-page").count();
    await page.pdf({
      path: pdfPath,
      width: "1600px",
      height: "900px",
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: "0px", right: "0px", bottom: "0px", left: "0px" },
    });
    return { pdfPath, slideCount };
  } finally {
    await browser.close();
    await close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { pdfPath, slideCount } = await exportPdf();
  console.log(`Exported ${slideCount} slides to ${pdfPath}`);
}
