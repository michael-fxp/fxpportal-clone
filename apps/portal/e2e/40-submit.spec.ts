import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { choose, choosePaymentMethod, field, form, openOnboarding } from "./support/page";
import { receipt, testPlayer } from "./support/identity";

/**
 * Writes ONE Pending submission (a PWTest player) and follows it through My Players. It never approves, rejects or requests changes, so nothing
 * reaches GHL. Remove the row afterwards with `pnpm e2e:cleanup` (only on the owner's word). Serial: later steps use the row created by the first.
 */
test.use({ storageState: statePath("actor") });
test.describe.configure({ mode: "serial" });

const fullName = `${testPlayer.firstName} ${testPlayer.lastName}`;

test("a registration is submitted with the required details and a receipt", async ({ page }) => {
  await openOnboarding(page);
  await choosePaymentMethod(page, "Wise");
  await field(page, "firstName").fill(testPlayer.firstName);
  await field(page, "lastName").fill(testPlayer.lastName);
  await choose(page, "program", testPlayer.program);
  await choose(page, "respondentRole", "Player");
  await field(page, "playerEmail").fill(testPlayer.email);
  await page.locator("#whatsapp").fill(testPlayer.whatsapp);
  await page.locator("#receipt").setInputFiles(receipt);
  await choose(page, "paymentPlan", "Full");
  await choose(page, "currency", /USD/);
  await field(page, "totalPrice").fill(testPlayer.totalPrice);
  await field(page, "amountPaid").fill(testPlayer.amountPaid);
  await page.getByRole("checkbox").check();
  await form(page).getByRole("button", { name: "Submit for Admin Approval" }).click();
  await expect(page.getByText("Sent for review")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(testPlayer.email)).toBeVisible();
});

test("the new row is Pending Approval with the program, total, paid and remaining balance", async ({ page }) => {
  await page.goto("/closers/players");
  await page.getByPlaceholder("Search name, email or program").fill(testPlayer.lastName);
  const row = page.getByRole("row").filter({ hasText: fullName });
  await expect(row).toHaveCount(1, { timeout: 20_000 });
  await expect(row).toContainText(testPlayer.program);
  await expect(row).toContainText("USD 1,200");
  await expect(row).toContainText("USD 500");
  await expect(row).toContainText("USD 700");
  await expect(row).toContainText("Pending Approval");
  await expect(page.getByRole("tab", { name: /^Pending Approvals \(\d+\)$/ })).toBeVisible();
});

test("the player page shows the summary and no receipt link", async ({ page }) => {
  await page.goto("/closers/players");
  await page.getByPlaceholder("Search name, email or program").fill(testPlayer.lastName);
  await page.getByRole("link", { name: fullName, exact: true }).click();
  await expect(page).toHaveURL(/\/closers\/[A-Za-z0-9-]+$/);
  await expect(page.getByRole("heading", { name: fullName })).toBeVisible();
  await expect(page.getByText(testPlayer.email)).toBeVisible();
  await expect(page.getByRole("link", { name: /receipt/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to My Players" })).toHaveAttribute("href", "/closers/players");
});
