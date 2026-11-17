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
  test("review uses Next without a picker; active assigned cards offer Change editor (plan 0092, read only)", async ({ page, request }) => {
    const response = await request.get("/api/videos");
    expect(response.ok()).toBeTruthy();
    const { videos, editors } = await response.json() as { videos: { id: string; status: string; assignedEditorId: string | null }[]; editors: { id: string }[] };
    await page.goto("/video");
    const review = videos.find(video => video.status === "admin_review");
    const active = videos.find(video => video.assignedEditorId && ["ready_for_editing", "editing", "revision"].includes(video.status));
    test.skip(!review && !active, "no review or active assigned video to inspect");
    if (review) {
      await page.locator(`[data-card-id="${review.id}"] [data-kanban-open]`).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeVisible();
      await expect(dialog.getByRole("combobox")).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Mark files missing" })).toBeVisible();
      if (!editors.length) {
        await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
        await expect(dialog.getByText("No eligible editors. Add Highlight Editors access to an active staff member in Users.")).toBeVisible();
      }
      await page.keyboard.press("Escape");
    }
    if (active) {
      await page.locator(`[data-card-id="${active.id}"] [data-kanban-open]`).click();
      const dialog = page.getByRole("dialog");
      // Plan 0106: the Editor row's ghost picker carries the name; the Change editor button shows only once another editor is chosen.
      const picker = dialog.getByRole("combobox", { name: "Change editor" });
      await expect(picker).toBeVisible();
      await expect(dialog.getByText(/The current stage and original deadline stay the same\.|No other eligible editors\./)).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Change editor", exact: true })).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
  });
  test("opens a card: the modal has the Activity feed (plan 0106), and Esc gives focus back to the card's name (plan 0089)", async ({ page }) => {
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
    await expect(dialog.getByRole("columnheader")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(name).toBeFocused();
  });
});
