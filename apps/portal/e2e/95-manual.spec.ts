import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";

// Plan 0101: the User Manual is a table of manuals; each opens in a modal that follows ?open=<id>. Read only: nothing is saved, sent or written to GHL.
test.describe("admin", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

  test("the table lists the manuals; Open and a row click open the modal and ?open; Escape closes it and focus goes back to the row", async ({ page }) => {
    await page.goto("/manual");
    const table = page.getByRole("table", { name: "Manuals" });
    await expect(table.getByRole("row", { name: "Open User management" })).toBeVisible();
    await expect(table.getByRole("row", { name: "Open Onboarding" })).toBeVisible();
    await expect(table.getByRole("row", { name: "Open CV Review" })).toBeVisible();
    await table.getByRole("button", { name: "Open Onboarding manual" }).click();
    await expect(page.getByRole("dialog", { name: "Onboarding" })).toBeVisible();
    await expect(page).toHaveURL(/\?open=onboarding$/);
    await expect(page.getByRole("dialog").locator("img").first()).toHaveAttribute("loading", "lazy");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/manual$/);
    const row = table.getByRole("row", { name: "Open User management" });
    await row.click({ position: { x: 40, y: 20 } });
    await expect(page.getByRole("dialog", { name: "User management" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "User management" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
  });

  test("?open=cv-review opens the CV Review modal directly (plan 0102)", async ({ page }) => {
    await page.goto("/manual?open=cv-review");
    const dialog = page.getByRole("dialog", { name: "CV Review" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Your CV needs a change").first()).toBeVisible();
    await expect(dialog.getByText("Your CV is ready to review").first()).toBeVisible();
  });

  test("?open=onboarding opens that modal directly; an unknown id shows only the table", async ({ page }) => {
    await page.goto("/manual?open=onboarding");
    await expect(page.getByRole("dialog", { name: "Onboarding" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/\/manual$/);
    await page.goto("/manual?open=nope");
    await expect(page.getByRole("table", { name: "Manuals" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

for (const role of ["closer"] as const) {
  test.describe(role, () => {
    test.use({ storageState: statePath(role) });
    test(`a ${role} opening /manual?open=onboarding lands on /forbidden`, async ({ page }, testInfo) => {
      needs(role, testInfo);
      await page.goto("/manual?open=onboarding");
      await expect(page).toHaveURL(/\/forbidden/);
      await page.goto("/manual?open=cv-review");
      await expect(page).toHaveURL(/\/forbidden/);
    });
  });
}
