import { expect, test } from "@playwright/test";
import { loopback } from "./support/accounts";

/*
 * Issue #537 (PRD #535, decision 11, AC 10.2): the leak test. A player held by a gate (the payment or the invoice details screen) sees only the gate on every page, but
 * Next.js renders the page's RSC even when the layout does not show it. Each player page reads nothing while the gate holds (`pageHeld`), so the RSC payload of a locked
 * page holds the gate and none of the page's own components or values.
 * Local only, read only: sign in as a seeded player held by a gate, with FUTXPERFORM_LOCKED_PLAYER_EMAIL and FUTXPERFORM_LOCKED_PLAYER_PASSWORD (for example the staging
 * seed's seed-player-17 with its registration set to flow_version 2, proof_uploaded, no invoice details). FUTXPERFORM_LOCKED_VALUES may list values of that player
 * (comma-separated) that the pages would show; none may be in any payload.
 */
const email = process.env.FUTXPERFORM_LOCKED_PLAYER_EMAIL, password = process.env.FUTXPERFORM_LOCKED_PLAYER_PASSWORD;
const values = (process.env.FUTXPERFORM_LOCKED_VALUES ?? "").split(",").map(value => value.trim()).filter(Boolean);

/** Each page and the client components only that page renders (their export names are in the payload's import rows when it renders). */
const PAGES: Record<string, readonly string[]> = {
  "/player/home": ["PlayerWizard", "ReadinessHomeView", "PaidHomeView", "ReadOnlyNotice"],
  "/player/profile": ["PlayerProfileView", "ProfileTabs"],
  "/player/market": ["PlayerMarket"],
  "/player/opportunities": ["PlayerOpportunities"],
  "/player/membership": ["MembershipPage"],
  "/player/messages": ["PlayerMessages", "PlayerInbox"],
  "/player/check-in": ["CheckinForm", "PlayerCheckin"],
  "/settings": ["SettingsView", "GuardianCard", "SignOutCard"],
};
/** The gate the layout shows in place of every page. */
const GATE = /InvoiceDetailsScreen|PaymentScreenView|UnpaidGate|PlayerPaymentStep/;

test.describe("locked player: no page values in the RSC payload", () => {
  test.skip(!loopback() || !email || !password, "local only, with a seeded player held by a gate");

  test("every player page answers the gate and none of its own components or values", async ({ page, context }, info) => {
    test.skip(info.project.name !== "desktop", "one run is enough");
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email!);
    await page.locator('input[name="password"]').fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
    for (const [path, components] of Object.entries(PAGES)) {
      const response = await context.request.get(path, { headers: { RSC: "1" } });
      const payload = await response.text();
      expect(response.status(), path).toBe(200);
      expect(payload, `${path} shows the gate`).toMatch(GATE);
      for (const name of components) expect(payload.includes(`"${name}"`), `${path}: ${name} is in the payload`).toBe(false);
      for (const value of values) expect(payload.includes(value), `${path}: a locked value is in the payload`).toBe(false);
    }
  });
});
