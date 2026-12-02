import { test, expect } from "@playwright/test";
import { ready, statePath } from "./support/accounts";

// Issue #372: the top loading bar. A slow page change shows the gold bar at the top until the page is shown; a click that does not change the page shows none.
test.describe("Top loading bar (issue #372)", () => {
  test.skip(!ready("admin"), "needs the admin sign-in");
  test.use({ storageState: statePath("admin") });

  test("a slowed Players page shows the bar at the top, and it is gone once the table is shown", async ({ page }) => {
    await page.goto("/");
    await page.route(/\/players(\?|$)/, async route => {
      if (route.request().headers()["rsc"]) await new Promise(resolve => setTimeout(resolve, 1_500));
      await route.continue();
    });
    await page.getByRole("navigation").getByRole("link", { name: "Players", exact: true }).click();
    const bar = page.locator(".ds-top-loader");
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute("aria-hidden", "true");
    const box = await bar.boundingBox();
    expect(box && { y: box.y, height: box.height }).toEqual({ y: 0, height: 3 });
    expect(await bar.locator(".ds-top-loader__bar").evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });
    await expect(bar).toHaveCount(0);
  });

  test("a click that opens no other page (a new tab or this same page) shows no bar", async ({ page, context }) => {
    await page.goto("/players");
    await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });
    const opened = context.waitForEvent("page");
    await page.getByRole("navigation").getByRole("link", { name: "Players", exact: true }).click({ modifiers: [process.platform === "darwin" ? "Meta" : "Control"] });
    await (await opened).close();
    await page.waitForTimeout(400);
    await expect(page.locator(".ds-top-loader")).toHaveCount(0);
  });
});
