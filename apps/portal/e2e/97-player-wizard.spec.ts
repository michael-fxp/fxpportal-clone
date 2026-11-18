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

  test("Video highlights, before footage is sent: the footage wizard opens on Photos with Before you start; Next on an empty part stays and points at the problem", async ({ page }) => {
    await page.goto("/player/home?step=video");
    const steps = page.getByRole("list", { name: "Footage steps" });
    // Only a player whose footage is not sent yet has the form; anyone else has nothing to check here.
    const shown = await steps.waitFor({ timeout: 15_000 }).then(() => true, () => false);
    test.skip(!shown, "this player has already sent footage");
    await expect(steps.locator(".progress-step__title")).toHaveText([/^Photos/, /^Clips/, /^Details/, /^Review & send/]);
    await expect(steps.locator('[aria-current="step"]')).toContainText("Photos");
    await expect(page).toHaveURL(/[?&]part=photos/);
    const prep = page.getByRole("region", { name: "Before you start" });
    const toggle = prep.getByRole("button", { name: /before you start/i });
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    await expect(prep.getByText(/JPG, PNG or WebP, up to \d+ MB/)).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await page.reload();
    await expect(page.getByRole("region", { name: "Before you start" }).getByRole("button", { name: /before you start/i })).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("region", { name: "Before you start" }).getByRole("button", { name: /before you start/i }).click();
    // Clips cannot be opened from the bar before Photos is ready, and Next stays on Photos with the first box in focus.
    await expect(steps.getByRole("button")).toHaveCount(0);
    await page.getByRole("button", { name: "Next: Clips" }).click();
    await expect(page).toHaveURL(/[?&]part=photos/);
    await expect(page.getByRole("button", { name: "Choose file for photo 1" })).toBeFocused();
    await expect(page.getByText("Add photo 1: choose a file or paste a link.")).toBeVisible();
    // A link to a later part opens the first part that is not ready.
    await page.goto("/player/home?step=video&part=review");
    await expect(page).toHaveURL(/[?&]part=photos/);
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
