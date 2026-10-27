import { test, expect } from "@playwright/test";
import { actorRole, statePath } from "./support/accounts";
import { openOnboarding } from "./support/page";

test.use({ storageState: statePath("actor") });

test.describe("Closer Dashboard", () => {
  test("Players and Onboarding tabs, the status tabs and the table columns", async ({ page }) => {
    await page.goto("/closers");
    await expect(page.getByRole("heading", { name: "Closer Dashboard" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Players", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "Onboarding", exact: true })).toBeVisible();
    for (const tab of ["All Players", "Pending Approvals", "Approved Players", "Outstanding Payments"]) await expect(page.getByRole("tab", { name: new RegExp(`^${tab} \\(\\d+\\)$`) })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Commissions" })).toBeDisabled();
    const headers = await page.getByRole("columnheader").allInnerTexts();
    for (const header of ["Player name", "Program", "Total price", "Amount paid", "Remaining balance", "Registration", "Actions"]) expect(headers).toContain(header);
  });

  test("the tab counts agree with the API", async ({ page }) => {
    await page.goto("/closers");
    const api = await (await page.request.get("/api/closers/players")).json() as { counts: { all: number; pending: number; approved: number; outstanding: number } };
    await expect(page.getByRole("tab", { name: `All Players (${api.counts.all})` })).toBeVisible();
    await expect(page.getByRole("tab", { name: `Pending Approvals (${api.counts.pending})` })).toBeVisible();
  });

  test("a closer has no Closer column; an admin has the column and the Closer filter", async ({ page }) => {
    const loaded = page.waitForResponse(response => response.url().includes("/api/closers/players") && response.ok());
    await page.goto("/closers");
    await loaded;
    if (actorRole() === "closer") {
      await expect(page.getByRole("columnheader", { name: "Program" })).toBeVisible();
      expect(await page.getByRole("columnheader").allInnerTexts()).not.toContain("Closer");
    } else {
      await expect(page.getByRole("columnheader", { name: "Closer", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Toggle filters" }).click();
      await expect(page.getByRole("combobox", { name: "Closer", exact: true })).toBeVisible();
    }
  });

  test("Add New Player opens the Onboarding tab and the tabs switch back", async ({ page }) => {
    await openOnboarding(page);
    await expect(page.getByRole("tab", { name: "Onboarding", exact: true })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Players", exact: true }).click();
    await expect(page).toHaveURL(/\/closers$/);
  });

  test("the old onboarding address still reaches the form", async ({ page }) => {
    await page.goto("/onboarding");
    await expect(page).toHaveURL(/\/closers\/onboarding$/);
  });
});
