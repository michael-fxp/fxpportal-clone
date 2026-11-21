import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";
import { fixturePdf } from "./support/fixture-pdf";

// Plan 0104: the CV PDF opens in a modal (react-pdf). Read only: the file routes are answered here with a made-up 3-page PDF, nothing is approved, sent or written to GHL.
const PDF = fixturePdf(3);
const serveFixture = (page: Page, pattern: RegExp, status = 200) => page.route(pattern, route => (route.request().method() === "GET"
  ? route.fulfill(status === 200 ? { status, contentType: "application/pdf", body: PDF } : { status, contentType: "text/plain", body: "Not found" })
  : route.abort()));
/** Every request the page makes to a host other than the portal (acceptance 10). */
const foreignRequests = (page: Page, origin: string) => { const seen: string[] = []; page.on("request", request => { const url = new URL(request.url()); if (!url.protocol.startsWith("data") && !url.protocol.startsWith("blob") && url.origin !== origin) seen.push(url.origin); }); return seen; };

/** The first CV in "Own CV check" with a PDF, or null: its detail page shows Open PDF in the Next step card. */
async function ownCheckWithPdf(page: Page) {
  await page.goto("/cv-review");
  const links = await page.locator('a.player-name-link[href^="/cv-review/"]').evaluateAll(nodes => nodes.map(node => (node as HTMLAnchorElement).getAttribute("href")!));
  for (const href of links.slice(0, 12)) {
    await page.goto(href);
    if (await page.getByRole("link", { name: "Open PDF" }).first().isVisible().catch(() => false)) return href;
  }
  return null;
}

test.describe("admin", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

  test("Open PDF shows every page in a modal; Approve unlocks only once it has loaded; zoom dropdown (Fit to width default), zoom buttons, counter, no footer links, Download of the original (plan 0113), Escape", async ({ page, baseURL }) => {
    await page.addInitScript(() => sessionStorage.clear());
    const href = await ownCheckWithPdf(page);
    test.skip(!href, "no CV in Own CV check with a PDF here");
    await serveFixture(page, /\/api\/cv-review\/[^/]+\/file$/);
    const consoleErrors: string[] = [];
    page.on("console", message => { if (message.type() === "error" && /Content Security Policy|CSP/i.test(message.text())) consoleErrors.push(message.text()); });
    await page.goto(href!);
    await page.waitForLoadState("networkidle");
    const approve = page.getByRole("button", { name: "Approve" });
    await expect(approve).toHaveAttribute("aria-disabled", "true");
    const open = page.getByRole("link", { name: "Open PDF" }).first();
    const foreign = foreignRequests(page, new URL(baseURL!).origin); // from the click on: the page's own web fonts are not the modal's
    await open.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${href}$`), { timeout: 1000 }); // same tab
    await expect(dialog.locator(".ds-pdf-modal__page canvas")).toHaveCount(3);
    await expect(dialog.getByText("Page 1 of 3")).toBeVisible();
    const box = await dialog.locator(".ds-pdf-modal__page canvas").first().boundingBox(), area = await dialog.locator(".ds-pdf-modal__pages").boundingBox();
    expect(Math.abs(box!.width - area!.width)).toBeLessThan(8); // fit width
    const level = dialog.getByRole("combobox", { name: "Zoom level" });
    await expect(level).toHaveText("Fit to width");
    // The dropdown with the keyboard: open it, pick 150%, and the page grows to 1.5 times its own width.
    await level.focus();
    await page.keyboard.press("Enter");
    const list = page.getByRole("listbox");
    await expect(list.getByRole("option", { name: "Fit to width" })).toBeVisible();
    await list.getByRole("option", { name: "150%" }).click();
    await expect(level).toHaveText("150%");
    await expect.poll(async () => Math.round((await dialog.locator(".ds-pdf-modal__page canvas").first().boundingBox())!.width)).toBe(Math.round(612 * 1.5)); // the fixture page is 612pt wide
    await dialog.getByRole("button", { name: "Zoom in" }).click();
    await expect(level).toHaveText("200%");
    await expect(dialog.getByRole("button", { name: "Zoom in" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Zoom out" }).click();
    await dialog.getByRole("button", { name: "Zoom out" }).click();
    await expect(level).toHaveText("125%");
    await level.click();
    await page.getByRole("listbox").getByRole("option", { name: "Fit to width" }).click();
    await expect.poll(async () => Math.abs((await dialog.locator(".ds-pdf-modal__page canvas").first().boundingBox())!.width - area!.width)).toBeLessThan(8);
    await dialog.locator(".ds-pdf-modal__page").nth(2).scrollIntoViewIfNeeded();
    await expect(dialog.getByText("Page 3 of 3")).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Open in new tab" })).toHaveCount(0);
    // Plan 0113: admins get Download of the original, as an attachment.
    await expect(dialog.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", /\/api\/cv-review\/[^/]+\/file\?download=1$/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
    await expect(approve).not.toHaveAttribute("aria-disabled", "true");
    expect(consoleErrors).toEqual([]);
    expect(foreign).toEqual([]);
  });

  test("a PDF that fails to load keeps Approve locked and offers Try again, which loads it once the file is back", async ({ page }) => {
    await page.addInitScript(() => sessionStorage.clear());
    const href = await ownCheckWithPdf(page);
    test.skip(!href, "no CV in Own CV check with a PDF here");
    await serveFixture(page, /\/api\/cv-review\/[^/]+\/file$/, 404);
    await page.goto(href!);
    await page.getByRole("link", { name: "Open PDF" }).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("The PDF could not be shown")).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Open in new tab" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("button", { name: "Approve" })).toHaveAttribute("aria-disabled", "true");
    // Open again while it still fails, then serve the file and Try again loads it in the same modal.
    await page.getByRole("link", { name: "Open PDF" }).first().click();
    await expect(dialog.getByText("The PDF could not be shown")).toBeVisible();
    await page.unrouteAll({ behavior: "wait" });
    await serveFixture(page, /\/api\/cv-review\/[^/]+\/file$/);
    await dialog.getByRole("button", { name: "Try again" }).click();
    await expect(dialog.locator(".ds-pdf-modal__page canvas")).toHaveCount(3);
    await expect(dialog.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", "/api/player/cv/file?download=1");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("button", { name: "Approve" })).not.toHaveAttribute("aria-disabled", "true");
  });

  // Change 2: one toolbar row on desktop (name left and cut with an ellipsis, zoom exactly centred, close right), two rows on a phone; the page counter at the bottom of the pages.
  for (const { name, width, height } of [{ name: "desktop", width: 1440, height: 900 }, { name: "phone", width: 375, height: 812 }]) {
    test(`toolbar layout and page counter at the bottom (${name})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript(() => sessionStorage.clear());
      const href = await ownCheckWithPdf(page);
      test.skip(!href, "no CV in Own CV check with a PDF here");
      await serveFixture(page, /\/api\/cv-review\/[^/]+\/file$/);
      await page.goto(href!);
      await page.getByRole("link", { name: "Open PDF" }).first().click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator(".ds-pdf-modal__page canvas")).toHaveCount(3);
      const header = await dialog.locator(".modal__header").boundingBox(), title = dialog.locator(".modal__title");
      const titleBox = await title.boundingBox(), zoom = await dialog.getByRole("group", { name: "Zoom" }).boundingBox(), close = await dialog.getByRole("button", { name: "Close" }).boundingBox();
      await expect(title).toHaveAttribute("title", (await title.textContent())!);
      expect(await title.evaluate(node => getComputedStyle(node).textOverflow)).toBe("ellipsis");
      const middle = (box: { y: number; height: number }) => box.y + box.height / 2, centre = (box: { x: number; width: number }) => box.x + box.width / 2;
      expect(Math.abs(centre(zoom!) - centre(header!))).toBeLessThan(2); // zoom centred in the toolbar
      expect(Math.abs(middle(titleBox!) - middle(close!))).toBeLessThan(4); // title and close on one row
      if (width > 640) { // desktop: one row, the name stops before the zoom
        expect(Math.abs(middle(zoom!) - middle(close!))).toBeLessThan(4);
        expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(zoom!.x);
      } else expect(zoom!.y).toBeGreaterThanOrEqual(close!.y + close!.height); // phone: zoom on the second row
      // The counter is not in the toolbar; it sits at the bottom of the pages.
      await expect(dialog.locator(".modal__header").getByText(/Page \d of 3/)).toHaveCount(0);
      const counter = dialog.locator(".ds-pdf-modal__counter"), scroll = await dialog.locator(".ds-pdf-modal__scroll").boundingBox();
      await expect(counter).toHaveText("Page 1 of 3");
      const counterBox = await counter.boundingBox();
      expect(counterBox!.y).toBeGreaterThan(scroll!.y + scroll!.height - 60);
      expect(Math.abs(centre(counterBox!) - centre(scroll!))).toBeLessThan(2);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });
  }

  test("a page without a CV does not load the PDF viewer or its worker", async ({ page }) => {
    const pdfjs: string[] = [];
    page.on("request", request => { if (/pdf\.worker|pdfjs|react-pdf/i.test(request.url())) pdfjs.push(request.url()); });
    await page.goto("/players");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(pdfjs).toEqual([]);
  });
});

// The player's own CV. Needs a player sign-in (FUTXPERFORM_PLAYER_EMAIL and FUTXPERFORM_PLAYER_PASSWORD) whose CV tab shows a PDF link; skipped otherwise.
test.describe("player", () => {
  const email = process.env.FUTXPERFORM_PLAYER_EMAIL, password = process.env.FUTXPERFORM_PLAYER_PASSWORD;
  test("Open my CV, Open CV or the PDF link opens the player's CV in the modal", async ({ page }) => {
    test.skip(!email || !password, "no player sign-in in the environment");
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email!);
    await page.locator('input[name="password"]').fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
    await serveFixture(page, /\/api\/player\/cv\/file$/);
    await page.goto("/player?step=cv");
    const trigger = page.getByRole("link", { name: /^(Open my CV|Open CV|The CV you uploaded|Previous version)$/ }).filter({ has: page.locator("svg") }).and(page.locator('[href="/api/player/cv/file"]')).first();
    test.skip(!(await trigger.isVisible().catch(() => false)), "this player has no CV PDF link");
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Your CV" });
    await expect(dialog.locator(".ds-pdf-modal__page canvas")).toHaveCount(3);
    await expect(dialog.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", "/api/player/cv/file?download=1");
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});

test.describe("partner CV page (plan 0113)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("signed out, an old /file link goes to the partner page, which says CV not available without a confirmed copy and has no download or copy link", async ({ page, request }) => {
    const direct = await request.get("/cv/0001/no-such-contact/file", { maxRedirects: 0 });
    expect(direct.status()).toBe(303);
    expect(direct.headers().location).toMatch(/\/cv\/0001\/no-such-contact$/);
    const viewerOnly = await request.get("/cv/0001/no-such-contact/file?viewer=1", { maxRedirects: 0 });
    expect(viewerOnly.status()).toBe(303);
    const response = await page.goto("/cv/0001/no-such-contact");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("link", { name: "Download PDF" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /copy link/i })).toHaveCount(0);
  });
});
