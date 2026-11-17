import { test, expect } from "@playwright/test";
import { actorRole, statePath } from "./support/accounts";
import { choose, field, form, openOnboarding, verifyPlayerEmail } from "./support/page";
import { testPlayer } from "./support/identity";

/**
 * Writes ONE Awaiting payment submission (a PWTest player; plan 0067: no payment method, no receipt) and follows it through My Players. It never sends the payment link, approves,
 * rejects or requests changes, so nothing is emailed and nothing reaches GHL. Remove the row afterwards with `pnpm e2e:cleanup` (only on the owner's word). Serial: later steps use the row created by the first.
 */
test.use({ storageState: statePath("actor") });
test.describe.configure({ mode: "serial" });

const fullName = `${testPlayer.firstName} ${testPlayer.lastName}`;

test("a registration is saved with the required details, with no payment method and no receipt", async ({ page }) => {
  await openOnboarding(page);
  await field(page, "firstName").fill(testPlayer.firstName);
  await field(page, "lastName").fill(testPlayer.lastName);
  await choose(page, "program", testPlayer.program);
  await choose(page, "respondentRole", "Player");
  await field(page, "playerEmail").fill(testPlayer.email);
  await verifyPlayerEmail(page);
  await page.locator("#whatsapp").fill(testPlayer.whatsapp);
  await choose(page, "paymentPlan", "Full");
  await choose(page, "currency", /USD/);
  await field(page, "totalPrice").fill(testPlayer.totalPrice);
  await field(page, "amountPaid").fill(testPlayer.amountPaid);
  await page.getByRole("checkbox").check();
  await form(page).getByRole("button", { name: "Save registration" }).click();
  // Straight to the detail page, with no confirmation screen (plan 0079): a closer's player page, or Approvals for an admin. Send payment link is looked at, never clicked.
  await expect(page).toHaveURL(actorRole() === "admin" ? /\/approvals\/[A-Za-z0-9-]+$/ : /\/closers\/[A-Za-z0-9-]+$/, { timeout: 30_000 });
  await expect(page.getByText(testPlayer.email).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Send payment link" })).toBeVisible();
  // The history entry was replaced: Back does not return to the emptied form.
  await page.goBack();
  await expect(page).not.toHaveURL(/\/onboarding/);
});

test("the new row is Awaiting payment with the program, total, paid and remaining balance", async ({ page }) => {
  await page.goto("/closers/players");
  await page.getByPlaceholder("Search name, email or program").fill(testPlayer.lastName);
  const row = page.getByRole("row").filter({ hasText: fullName });
  await expect(row).toHaveCount(1, { timeout: 20_000 });
  await expect(row).toContainText(testPlayer.program);
  await expect(row).toContainText("USD 1,200");
  await expect(row).toContainText("USD 500");
  await expect(row).toContainText("USD 700");
  await expect(row).toContainText("Awaiting payment");
  await expect(page.getByRole("tab", { name: /^All Players \(\d+\)$/ })).toBeVisible();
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
