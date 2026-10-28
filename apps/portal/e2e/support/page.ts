import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { ready } from "./accounts";
import type { Role } from "./accounts";

/** The design-system Dropdown for a form field: its trigger is the combobox next to the hidden native select with that name. */
export const dropdown = (page: Page, name: string): Locator => page.locator(`.fxp-dropdown:has(select[name="${name}"]) [role="combobox"]`);

/** Opens a Dropdown and picks an option by its visible text. */
export async function choose(page: Page, name: string, option: string | RegExp) {
  await dropdown(page, name).click();
  await page.getByRole("option", { name: option }).first().click();
}

/** The payment method field has its own trigger (a combobox showing the placeholder until one is chosen). */
export async function choosePaymentMethod(page: Page, option: string) {
  await page.locator('[role="combobox"]', { hasText: /Select a payment method|Zoho|Shopify|Wise|Revolut|Airwallex|Bank transfer/ }).first().click();
  await page.getByRole("option", { name: option }).first().click();
}

export const field = (page: Page, name: string): Locator => page.locator(`input[name="${name}"]`);
export const form = (page: Page): Locator => page.getByRole("form", { name: "Player Onboarding" });

/** Opens the onboarding form the way a person does: Onboard Player in the Closers group of the sidebar (plan 0050). */
export async function openOnboarding(page: Page) {
  await page.goto("/closers");
  await page.getByRole("navigation").getByRole("link", { name: "Onboard Player", exact: true }).click();
  await expect(page).toHaveURL(/\/closers\/onboarding$/);
  await expect(form(page)).toBeVisible();
}

/** Skips a spec that needs a role that is not usable (its details are missing or sign in as another role). Call in beforeEach with no fixtures. */
export function needs(role: Role, testInfo: { skip: (condition: boolean, reason: string) => void }) {
  testInfo.skip(!ready(role), `no usable ${role} session (see the warning of the setup step)`);
}


/** The "···" button of a table row's Action menu (labelled "Actions for <player>"). */
export const rowMenuTrigger = (row: Locator): Locator => row.getByRole("button", { name: /^Actions for / });

/** Opens a table row's Action menu and chooses the item with that name (the menu is rendered inside the row). */
export async function openRowMenu(row: Locator, item: string | RegExp) {
  await rowMenuTrigger(row).click();
  await row.getByRole("menuitem", { name: item }).click();
}
