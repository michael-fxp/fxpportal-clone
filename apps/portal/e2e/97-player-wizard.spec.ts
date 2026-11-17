import { expect, test } from "@playwright/test";
import { statePath } from "./support/accounts";

/*
 * Issue #143: the player wizard on the player's Home (/player/home; /player redirects there). Read only: it opens steps and pages, it sends nothing.
 * Needs a player sign-in (FUTXPERFORM_PLAYER_EMAIL and FUTXPERFORM_PLAYER_PASSWORD); skipped otherwise. The admin part checks that /players is unchanged.
 */
const email = process.env.FUTXPERFORM_PLAYER_EMAIL, password = process.env.FUTXPERFORM_PLAYER_PASSWORD;

test.describe("player", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.beforeEach(async ({ page }) => {
    test.skip(!email || !password, "no player sign-in in the environment");
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email!);
    await page.locator('input[name="password"]').fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  });

  test("Home is the wizard inside the portal shell: the shell's bell, 5 steps and the content; Shortlist is Coming soon", async ({ page }, info) => {
    await page.goto("/player/home");
    await expect(page.locator(".ds-wizard")).toBeVisible();
    await expect(page.locator(".ds-wizard__top, .ds-wizard__close")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /notifications/i }).first()).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Setup steps" });
    await expect(nav.locator(".ds-step-list__step")).toHaveCount(5);
    if (info.project.name === "mobile") {
      await expect(nav.getByRole("button", { name: /^Step \d of 5/ })).toBeVisible();
      await expect(page.locator(".ds-wizard__art")).toBeHidden();
      await nav.getByRole("button", { name: /^Step \d of 5/ }).click();
    }
    await nav.getByRole("button", { name: /^Shortlist/ }).click();
    await expect(page).toHaveURL(/step=shortlist/);
    await expect(page.getByText("is coming soon.")).toBeVisible();
  });

  test("/player and its old links go to Home with the step kept; My profile has Overview, Intake and Activity", async ({ page }) => {
    await page.goto("/player?tab=cv");
    await expect(page).toHaveURL(/\/player\/home\?step=cv$/);
    await expect(page.locator(".ds-wizard-panel__title")).toHaveText("CV upload");
    await page.goto("/player/home?step=bogus");
    await expect(page).toHaveURL(/step=(onboarding|cv|video)$/);
    await page.goto("/player/profile");
    await expect(page.getByRole("tab")).toHaveText(["Overview", "Intake", "Activity"]);
  });
});

test.describe("admin", () => {
  test.use({ storageState: statePath("admin") });
  test("an admin's /players is unchanged and /player is not theirs", async ({ page }) => {
    await page.goto("/players");
    await expect(page.locator(".ds-wizard")).toHaveCount(0);
    await page.goto("/player");
    await expect(page).not.toHaveURL(/\/player$/);
  });
});
