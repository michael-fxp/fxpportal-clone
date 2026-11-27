import { existsSync, readFileSync } from "node:fs";
import { expect, test, type BrowserContext } from "@playwright/test";
import { resolve } from "node:path";
import { AUTH_DIR, loopback } from "./support/accounts";

/*
 * Issue #272: the portal preview for an unpaid player. Local only, read only: an unpaid new-flow player seeded with `pnpm --filter @fxp/portal payments:seed --state awaiting_payment`
 * (pay-awaiting-payment@example.test), signed in with FUTXPERFORM_UNPAID_PLAYER_EMAIL and FUTXPERFORM_UNPAID_PLAYER_PASSWORD. Runs in both projects (desktop and the 375px phone).
 * The player opens each of the 5 previews from Home, taps a locked action, sees the payment prompt and goes on to "Secure my spot" (the payment step).
 */
const email = process.env.FUTXPERFORM_UNPAID_PLAYER_EMAIL, password = process.env.FUTXPERFORM_UNPAID_PLAYER_PASSWORD;
const AREAS = [
  { id: "home", label: "Home", locked: ".ds-status-card" },
  { id: "market", label: "Market", locked: ".ds-market-card, .ds-market-cards" },
  { id: "opportunities", label: "Opportunities", locked: ".ds-opportunity-action" },
  { id: "me", label: "Me", locked: "text=Download CV" },
  { id: "membership", label: "Membership", locked: "text=Player Agreement" },
] as const;

test.describe("portal preview (issue #272)", () => {
  test.skip(!loopback() || !email || !password, "local only, with a seeded unpaid player");
  test.use({ storageState: { cookies: [], origins: [] } });

  test("an unpaid player opens each of the 5 previews, taps a locked action, sees the prompt and goes to Secure my spot", async ({ page }) => {
    // One sign-in for both projects (the sign-in is rate limited): the session is kept in the git-ignored e2e/.auth.
    const saved = resolve(AUTH_DIR, "unpaid-player.json");
    if (existsSync(saved)) await page.context().addCookies((JSON.parse(readFileSync(saved, "utf8")) as { cookies: Parameters<BrowserContext["addCookies"]>[0] }).cookies);
    await page.goto("/player/home");
    if (new URL(page.url()).pathname.startsWith("/login")) {
      // The form keeps its values in state: fill it once it is hydrated.
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Email address").fill(email!);
      await page.locator('input[name="password"]').fill(password!);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL(url => url.pathname === "/player/home", { timeout: 30_000 });
      await page.context().storageState({ path: saved });
    }
    await page.waitForLoadState("networkidle");

    const card = page.locator(".unpaid-home__preview");
    await expect(card.getByRole("heading", { name: "Preview your portal" })).toBeVisible();
    await expect(card.getByRole("link", { name: /^Preview / })).toHaveCount(5);

    for (const [index, area] of AREAS.entries()) {
      // The first preview opens from the Home card; the next ones from the switcher.
      if (index === 0) await card.getByRole("link", { name: `Preview ${area.label}` }).click();
      else await page.getByRole("navigation", { name: "Preview areas" }).getByRole("link", { name: area.label, exact: true }).click();
      await page.waitForURL(url => url.searchParams.get("preview") === area.id);
      await page.waitForLoadState("networkidle");
      await expect(page.getByText("Preview · Unlocks when your payment lands")).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Preview areas" }).getByRole("link", { name: area.label, exact: true })).toHaveAttribute("aria-current", "page");
      // The tabs stay locked.
      await expect(page.locator(".ds-preview-frame__inert")).toHaveAttribute("inert", "");
      // One solid-gold button: Secure my spot.
      const gold = page.locator(".btn-primary:not(:disabled), .ds-opportunity-action:not(:disabled)");
      await expect(gold).toHaveCount(1);
      await expect(gold).toHaveText(/Secure my spot/);
      // A tap on a locked action opens the payment prompt.
      // (Centred first, so the phone's pinned pay button is not on top of it; force: inert content is not a click target, the tap lands on the frame.)
      const locked = page.locator(".ds-preview-frame__inert").locator(area.locked).first();
      await locked.evaluate(node => node.scrollIntoView({ block: "center" }));
      await locked.click({ force: true });
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("link", { name: "Secure my spot" })).toBeVisible();
      if (index < AREAS.length - 1) { await dialog.getByRole("button", { name: "Not now" }).click(); await expect(dialog).toBeHidden(); }
      else {
        await dialog.getByRole("link", { name: "Secure my spot" }).click();
        await page.waitForURL(url => url.searchParams.get("step") === "onboarding");
      }
    }
    // Back to Home from a preview.
    await page.goto("/player/home?preview=market");
    await page.getByRole("link", { name: "Back to Home" }).click();
    await page.waitForURL(url => url.pathname === "/player/home" && !url.search);
    await expect(page.locator(".unpaid-home__preview")).toBeVisible();
  });
});
