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

  test("Home is the wizard inside the player's own frame (issue #171): FUTXPERFORM logo, one journey tracker of 6 steps (issue #368); the Shortlist step is the Shortlist form (issue #824)", async ({ page }) => {
    await page.goto("/player/home");
    await expect(page.locator(".ds-wizard")).toBeVisible();
    await expect(page.locator(".ds-wizard__top, .ds-wizard__close, .ds-wizard__side, #app-sidebar")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /notifications/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "FUTXPERFORM, Home" })).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Your journey" });
    await expect(nav).toHaveCount(1);
    await expect(nav.locator(".ds-journey__step")).toHaveCount(6);
    // Greyed-out steps are never buttons. Shortlist is not a journey step; it still opens from its link.
    await expect(nav.locator('.ds-journey__step[data-state="upcoming"] button')).toHaveCount(0);
    await page.goto("/player/home?step=shortlist");
    await expect(page.getByRole("heading", { level: 1, name: "Shortlist form" })).toBeVisible();
    await expect(page.getByText("We use these answers when we put you forward to clubs")).toBeVisible();
    // No account menu (owner review, #171): the pages are the tabs; Sign out is on Settings.
    await expect(page.getByRole("navigation", { name: "Pages" }).getByRole("link")).toContainText(["Home", "Me", "Settings"]);
  });

  test("/player and its old links go to Home with the step kept; My profile has Overview and Activity", async ({ page }) => {
    await page.goto("/player?tab=cv");
    await expect(page).toHaveURL(/\/player\/home\?step=cv$/);
    await expect(page.locator(".ds-wizard-panel__title")).toHaveText("CV upload");
    await page.goto("/player/home?step=bogus");
    await expect(page).toHaveURL(/step=(onboarding|cv|video)$/);
    await page.goto("/player/profile");
    await expect(page.getByRole("tab")).toHaveText(["Overview", "Activity"]);
    // From another page a step in the tracker opens Home on that step.
    const current = page.getByRole("navigation", { name: "Your journey" }).locator('button.ds-journey__stop[aria-current="step"]');
    if (await current.count()) {
      await current.click();
      await expect(page).toHaveURL(/\/player\/home\?step=\w+$/);
      await expect(page.locator(".ds-wizard-panel__title")).toBeFocused();
    }
  });

  test("Video highlights, before footage is sent: the footage wizard opens on Photos with Before you start; Next on an empty part stays and points at the problem", async ({ page }) => {
    await page.goto("/player/home?step=video");
    // Only a player whose footage is not sent yet has the form; anyone else has nothing to check here.
    const shown = await page.getByRole("button", { name: "Next: Clips" }).waitFor({ timeout: 15_000 }).then(() => true, () => false);
    test.skip(!shown, "this player has already sent footage");
    // Issue #368: no parts stepper in the form; the tracker's Footage sub-step names the part and the running total.
    await expect(page.getByRole("list", { name: "Footage steps" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Your journey" }).locator(".ds-journey__sub").filter({ hasText: "Footage" })).toContainText(/Photos · 0:00 of 2:00/);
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
    // Next stays on Photos with the first box in focus.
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
