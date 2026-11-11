import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";

/**
 * Video Highlights boards and the player's routes (plan 0076, PR A and PR B). Written ahead of the deploy: skipped (reported as fixme) until it is deployed, then run with E2E_VIDEO_BOARDS=1.
 * Read only, as in the production rules of plan 0035: it opens pages and calls GET routes, opens a card's modal (a GET for its history), and never presses a button that writes.
 */
test.fixme(process.env.E2E_VIDEO_BOARDS !== "1", "plan 0076 is built but not deployed yet; set E2E_VIDEO_BOARDS=1 once it is deployed");

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("the video routes refuse without a session", async ({ request }) => {
    for (const path of ["/api/videos", "/api/videos/editing", "/api/player/video"]) expect((await request.get(path)).status(), path).toBe(401);
  });
});

test.describe("a closer", () => {
  test.use({ storageState: statePath("closer") });
  test.beforeEach(async ({}, testInfo) => needs("closer", testInfo));
  test("is refused both boards, by address and by API", async ({ page, request }) => {
    for (const path of ["/video", "/video/editing"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/forbidden$/);
    }
    for (const path of ["/api/videos", "/api/videos/editing", "/api/player/video"]) expect((await request.get(path)).status(), path).toBe(403);
  });
});

test.describe("an admin", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));
  test("sees the board's columns, and no 'Move a task in'", async ({ page }) => {
    await page.goto("/video");
    const board = page.getByRole("region", { name: "Videos" });
    for (const title of ["Missing Files", "Review", "Final Check", "Records"]) await expect(board.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(page.getByText("Move a task in")).toHaveCount(0);
  });
  test("opens a card: the modal has the Time and Activity headers, and Esc gives focus back to the card's name (plan 0089)", async ({ page }) => {
    await page.goto("/video");
    const name = page.getByRole("region", { name: "Videos" }).locator("[data-kanban-open]").first();
    test.skip(await name.count() === 0, "no video on the board to open");
    // A drag first (picked up with the handle and cancelled, so nothing is written): the first Enter on the name must still open the card (plan 0089 fix round 1).
    const handle = name.locator("xpath=ancestor::article[1]").locator("[data-kanban-handle]");
    if (await handle.count()) {
      await handle.focus();
      await page.keyboard.press("Enter");
      await expect(handle).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await expect(handle).toHaveAttribute("aria-pressed", "false");
    }
    await name.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Activity", exact: true })).toBeVisible();
    await expect(dialog.getByRole("columnheader")).toHaveText(["Time", "Activity"]);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(name).toBeFocused();
  });
});
