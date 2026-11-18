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

  test("Home is the wizard inside the portal shell: FUTXPERFORM, the 5 steps at the top of the sidebar, no Home item, My profile above Settings; Shortlist is Coming soon", async ({ page }, info) => {
    await page.goto("/player/home");
    await expect(page.locator(".ds-wizard")).toBeVisible();
    await expect(page.locator(".ds-wizard__top, .ds-wizard__close, .ds-wizard__side")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /notifications/i }).first()).toBeVisible();
    const sidebar = page.locator("#app-sidebar");
    await expect(sidebar.locator(".app-sidebar__label").first()).toHaveText("FUTXPERFORM");
    await expect(sidebar.locator(".app-nav-item .app-sidebar__label")).toHaveText(["My profile", "Settings"]);
    if (info.project.name === "mobile") await page.getByRole("button", { name: "Open menu" }).click();
    const nav = sidebar.getByRole("navigation", { name: "Setup steps" });
    await expect(nav.locator(".ds-step-list__step")).toHaveCount(5);
    await nav.getByRole("button", { name: /^Shortlist/ }).click();
    await expect(page).toHaveURL(/step=shortlist/);
    await expect(page.getByText("is coming soon.")).toBeVisible();
    await expect(page.locator(".ds-wizard-panel__title")).toBeFocused();
    if (info.project.name === "mobile") await expect(sidebar).not.toBeInViewport();
  });

  test("/player and its old links go to Home with the step kept; My profile has Overview, Intake and Activity", async ({ page }) => {
    await page.goto("/player?tab=cv");
    await expect(page).toHaveURL(/\/player\/home\?step=cv$/);
    await expect(page.locator(".ds-wizard-panel__title")).toHaveText("CV upload");
    await page.goto("/player/home?step=bogus");
    await expect(page).toHaveURL(/step=(onboarding|cv|video)$/);
    await page.goto("/player/profile");
    await expect(page.getByRole("tab")).toHaveText(["Overview", "Intake", "Activity"]);
    // From another page a sidebar step opens Home on that step.
    if (test.info().project.name === "mobile") await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("navigation", { name: "Setup steps" }).getByRole("button", { name: /^Video highlights/ }).click();
    await expect(page).toHaveURL(/\/player\/home\?step=video$/);
    await expect(page.locator(".ds-wizard-panel__title")).toBeFocused();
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
