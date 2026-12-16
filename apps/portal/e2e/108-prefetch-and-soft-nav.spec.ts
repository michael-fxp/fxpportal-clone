import { expect, test } from "@playwright/test";
import type { Page, Request } from "@playwright/test";
import { has, loopback, ready, statePath } from "./support/accounts";

/*
 * Issue #537 (PRD #535). Read only.
 * - AC 8 (decision 9): sidebar and list links prefetch on hover or focus only. Loading an in-scope page sends no RSC prefetch (`Next-Router-Prefetch`) and no `?_rsc=` request;
 *   hovering a list link prefetches its page. Run it against a production build (staging, or `pnpm preview`): `next dev` never prefetches on load, so there it proves less.
 * - AC 10.1 (decision 11): a player who navigates on the client (a soft navigation: the RSC request a Link click sends) to a staff page is refused, and the payload carries
 *   none of the staff page's components; staff who do the same to a player page get no player page. Local only, with the seeded player (`pnpm video:player`).
 */

/** Requests a client router sends for a page: its prefetches and its RSC navigations. */
const rscRequest = (request: Request) => request.headers()["next-router-prefetch"] !== undefined || new URL(request.url()).searchParams.has("_rsc");

async function watchRsc(page: Page) {
  const seen: string[] = [];
  page.on("request", request => { if (rscRequest(request)) seen.push(new URL(request.url()).pathname); });
  return seen;
}

/** Waits for the page to settle: the load, then the idle start of polls (at most 1.5 s, `lib/after-idle.ts`) and a margin. */
async function settle(page: Page) {
  await page.waitForLoadState("load");
  await page.waitForTimeout(3_000);
}

const STAFF_PAGES = ["/players", "/approvals", "/messages", "/onboarding", "/settings"];
const PLAYER_PAGES = ["/player/home", "/player/profile", "/player/market", "/player/opportunities", "/settings"];

test.describe("staff pages: no prefetch on load, prefetch on hover (AC 8)", () => {
  test.skip(() => !ready("admin"), "needs the admin session (auth.setup.ts)");
  test.use({ storageState: statePath("admin") });

  test("each staff page and a player's page load with no RSC request; hovering a list link prefetches it", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "one run is enough");
    const seen = await watchRsc(page);
    for (const path of STAFF_PAGES) {
      seen.length = 0;
      await page.goto(path);
      await settle(page);
      expect(seen, `${path}: RSC requests on load`).toEqual([]);
    }
    // The players list: open a player's page from it by URL (players/[id]), then hover a list link on the list.
    await page.goto("/players");
    const row = page.locator("a.player-name-link").first();
    await expect(row).toBeVisible();
    const href = await row.getAttribute("href");
    expect(href).toMatch(/^\/players\//);
    seen.length = 0;
    await page.goto(href!);
    await settle(page);
    expect(seen, `${href}: RSC requests on load`).toEqual([]);
    await page.goto("/players");
    await settle(page);
    seen.length = 0;
    const prefetched = page.waitForRequest(request => rscRequest(request) && new URL(request.url()).pathname === href, { timeout: 10_000 });
    await page.locator(`a.player-name-link[href="${href}"]`).first().hover();
    await prefetched;
  });
});

test.describe("player pages: no prefetch on load (AC 8), and a soft navigation to a staff page is refused (AC 10.1)", () => {
  test.skip(() => !loopback() || !has("player") || !ready("player"), "local only, with the seeded player sign-in");
  test.use({ storageState: statePath("player") });

  test("each player page loads with no RSC request", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "one run is enough");
    const seen = await watchRsc(page);
    for (const path of PLAYER_PAGES) {
      seen.length = 0;
      await page.goto(path);
      await settle(page);
      expect(seen, `${path}: RSC requests on load`).toEqual([]);
    }
  });

  /** Each staff page, and the client components only it renders: none may be in the payload a player gets. */
  const STAFF: Record<string, readonly string[]> = {
    "/players": ["PlayersPage"],
    "/players/any-id": ["PlayerDetail"],
    "/approvals": ["PlayerApprovalsPage", "CardRequestQueue", "VatQueue"],
    "/messages": ["StaffMessagesShell"],
    "/onboarding": ["OnboardingForm"],
  };

  test("the RSC payload of a client navigation to a staff page refuses the player and carries no staff page", async ({ page }) => {
    await page.goto("/player/home");
    for (const [path, components] of Object.entries(STAFF)) {
      const response = await page.request.get(path, { headers: { RSC: "1" }, maxRedirects: 0 });
      const payload = await response.text();
      const refused = [307, 308].includes(response.status()) || /NEXT_REDIRECT[^"]*\/forbidden|NEXT_HTTP_ERROR_FALLBACK;404|"\/forbidden"/.test(payload);
      expect(refused, `${path}: refused (status ${response.status()})`).toBe(true);
      for (const name of components) expect(payload.includes(`"${name}"`), `${path}: ${name} is in the payload`).toBe(false);
    }
  });

  test("a soft navigation from the player's Home to a staff page lands on the forbidden page", async ({ page }) => {
    await page.goto("/player/home");
    await settle(page);
    const pushed = await page.evaluate(path => {
      const router = (window as unknown as { next?: { router?: { push?: (href: string) => void } } }).next?.router;
      if (!router?.push) return false;
      router.push(path);
      return true;
    }, "/approvals");
    test.skip(!pushed, "this Next.js build does not expose window.next.router");
    await expect(page).toHaveURL(/\/forbidden$/, { timeout: 15_000 });
    await expect(page.getByText("Ask an admin if you need this page.")).toBeVisible();
    await expect(page.locator(".player-approvals, .card-request-queue")).toHaveCount(0);
  });
});
