import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";

// Plans 0101 and 0103: the User Manual is a table of manuals; each opens on its own page at /manual/<id>, and a screenshot opens in a modal. Read only: nothing is saved, sent or written to GHL.
test.describe("admin", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

  test("the table lists the manuals; Open, a row click and Enter go to /manual/<id>; Back returns to the table", async ({ page }) => {
    await page.goto("/manual");
    const table = page.getByRole("table", { name: "Manuals" });
    for (const title of ["User management", "Onboarding", "CV Review"]) await expect(table.getByRole("row", { name: `Open ${title}` })).toBeVisible();
    await table.getByRole("button", { name: "Open Onboarding manual" }).click();
    await expect(page).toHaveURL(/\/manual\/onboarding$/);
    await expect(page.getByRole("heading", { level: 1, name: "Onboarding" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: /breadcrumb/i }).getByRole("link", { name: "User Manual" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/manual$/);
    await table.getByRole("row", { name: "Open User management" }).click({ position: { x: 40, y: 20 } });
    await expect(page).toHaveURL(/\/manual\/user-management$/);
    await page.goBack();
    await table.getByRole("row", { name: "Open CV Review" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/manual\/cv-review$/);
    await expect(page.getByText("Your CV is ready to review").first()).toBeVisible();
  });

  test("a screenshot opens in a modal with its alt text; Escape closes it and focus goes back to the image", async ({ page }) => {
    await page.goto("/manual/onboarding");
    const zoom = page.getByRole("button", { name: /^Open the image at full size: / }).first();
    await expect(zoom.locator("img")).toHaveAttribute("loading", "lazy");
    const alt = (await zoom.locator("img").getAttribute("alt"))!;
    await zoom.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("img", { name: alt })).toBeVisible();
    await expect(dialog.getByText(alt, { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(zoom).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("an old ?open=<id> link goes to /manual/<id>; an unknown id is a 404", async ({ page }) => {
    await page.goto("/manual?open=cv-review");
    await expect(page).toHaveURL(/\/manual\/cv-review$/);
    await page.goto("/manual?open=nope");
    await expect(page.getByRole("table", { name: "Manuals" })).toBeVisible();
    const response = await page.goto("/manual/nope");
    expect(response?.status()).toBe(404);
  });
});

for (const role of ["closer"] as const) {
  test.describe(role, () => {
    test.use({ storageState: statePath(role) });
    test(`a ${role} opening /manual/onboarding or /manual?open=onboarding lands on /forbidden`, async ({ page }, testInfo) => {
      needs(role, testInfo);
      await page.goto("/manual/onboarding");
      await expect(page).toHaveURL(/\/forbidden/);
      await page.goto("/manual?open=onboarding");
      await expect(page).toHaveURL(/\/forbidden/);
    });
  });
}
