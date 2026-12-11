import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";

/**
 * Issue #532 (plan 0083 PR A before it): the seed from the workbook only. A workbook whose column does not fit its type is refused before anything is sent; the good
 * workbook's status tabs decide who is added, Sheet1 gives the profile, "VSL only" marks the player; then the import page has no upload, and Import by email needs a
 * status picked by the admin. It writes the one-time seed, so it runs ONLY against a local portal pointed at the GHL read stub, never staging or production: it is
 * skipped unless E2E_IMPORT=1 and the base URL is a loopback address.
 *
 *   pnpm --filter @fxp/portal video:stub --players 12        # 12 made-up players on 127.0.0.1:4976, plus player@example.test
 *   # in apps/portal, a local admin in the local D1, then:
 *   GHL_API_BASE=http://127.0.0.1:4976 GHL_PRIVATE_TOKEN=dummy GHL_LOCATION_ID=dummy REQUIRED_CONTACT_TYPE=customer GHL_READ_ONLY=true node_modules/.bin/next dev -p 3083
 *   E2E_IMPORT=1 FUTXPERFORM_PORTAL_URL=http://localhost:3083 FUTXPERFORM_PORTAL_EMAIL=<local admin> FUTXPERFORM_PORTAL_PASSWORD=<password> pnpm exec playwright test e2e/85-player-import.spec.ts --project=desktop
 *
 * Reset the local seed before running it again (README, Players › Import from GHL). Every name is made up.
 */
test.use({ storageState: statePath("admin") });
test.beforeEach(async ({ baseURL }, testInfo) => {
  needs("admin", testInfo);
  testInfo.skip(process.env.E2E_IMPORT !== "1" || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(baseURL ?? ""), "the seed is one-time: local portal with the GHL stub and E2E_IMPORT=1 only");
  testInfo.skip(testInfo.project.name !== "desktop", "one run is enough: it writes the seed");
});

const roster = Array.from({ length: 12 }, (_, index) => ({ id: `local-player-${String(index + 1).padStart(3, "0")}`, last: `Player ${String(index + 1).padStart(3, "0")}` }));

/**
 * The workbook as an .xlsx: Sheet1 with the roster's ids, names and profile, and the two status tabs by name. Two exact matches (one of them "VSL only"), one tab row
 * with no match; the other 10 Sheet1 contacts are on no tab. `shifted` puts emails under Payment Status, as the misaligned export did.
 */
function workbook(shifted = false): Buffer {
  const book = XLSX.utils.book_new();
  const sheet1 = [["Contact Id", "First Name", "Last Name", "Email", "Phone", "Payment Status", "", ""],
    ...roster.map(row => [row.id, "Stub", row.last, `${row.id}@example.test`, "+44 7700 900000", shifted ? `${row.id}@example.test` : "Paid in full", "", ""])];
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheet1), "Sheet1");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Player Name", "Status", "Window"], ["Stub Player 001", "Completed", "Single"], ["Nobody Here", "Active", ""]]), "Active, Paused & Completed");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Player Name", "Status", "Payment Status"], ["Stub Player 002", "VSL only", "FULL"]]), "Onboarding");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
const upload = (page: Page, shifted = false) =>
  page.locator('input[type="file"]').setInputFiles({ name: "From GHL players.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: workbook(shifted) });

/** React's duplicate-key warnings on the page (plan 0084 retro, bug 1: the Last sync and Sync history cards both had key 0). */
function keyWarnings(page: Page): string[] {
  const warnings: string[] = [];
  page.on("console", message => { if (message.type() === "error" && /same key/i.test(message.text())) warnings.push(message.text()); });
  return warnings;
}

/** Sync now, then exactly one Last sync card with the run's sentence under the button, and no duplicate-key warning. */
async function syncNowShowsOneCard(page: Page, warnings: string[]) {
  const lastSync = page.getByRole("heading", { name: "Last sync", exact: true });
  await expect(lastSync).toHaveCount(1);
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByText(/got a new name or email from \d+ player-type contacts? read/)).toBeVisible({ timeout: 60_000 });
  await expect(lastSync).toHaveCount(1);
  await expect(page.getByText("Loading…")).toHaveCount(0);
  expect(warnings, "React warned about two children with the same key").toEqual([]);
}

test("seed: a misaligned workbook is refused; the good one previews, confirms and marks VSL only; then Import by email needs a status", async ({ page }) => {
  const warnings = keyWarnings(page);
  await page.goto("/players/import");
  await expect(page.getByRole("heading", { name: "Seed Players from the workbook" }), "the local database is not seeded yet (reset it, see the README)").toBeVisible();
  // The Sync history card is last on the page; a fresh local D1 has no run yet.
  const history = page.getByRole("region", { name: "Sync history", exact: true });
  await expect(page.getByRole("heading", { name: "Sync history" })).toBeVisible();
  await expect(history.getByText("No sync has run yet.")).toBeVisible();

  // AC1: the shifted export is refused in the browser and names the column; blank trailing headers are not a problem.
  await upload(page, true);
  await page.getByRole("button", { name: "Preview seed" }).click();
  const refused = page.getByRole("alert").filter({ hasText: "The workbook can't be used yet" });
  await expect(refused).toBeVisible();
  await expect(refused.getByText(/Column "Payment Status" should hold/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Seed preview rows" })).toHaveCount(0);

  await upload(page);
  await page.getByRole("button", { name: "Preview seed" }).click();
  const table = page.getByRole("region", { name: "Seed preview rows" });
  await expect(table).toBeVisible({ timeout: 30_000 });
  await expect(table.getByRole("cell", { name: "local-player-001", exact: true })).toBeVisible();
  await expect(table.getByText("VSL only", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Not imported (11)" })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Nobody Here/ })).toBeVisible();

  await page.getByRole("button", { name: "Confirm seed" }).click();
  const dialog = page.getByRole("dialog", { name: "Apply the one-time seed" });
  await expect(dialog.getByText("2 players added")).toBeVisible();
  await expect(dialog.getByText("11 rows not imported")).toBeVisible();
  await dialog.getByRole("button", { name: "Apply seed" }).click();
  await expect(page.getByText(/Seed applied: 2 players added/)).toBeVisible({ timeout: 30_000 });

  // After the seed: who and when, no upload, no import without the workbook; Import by email needs a status.
  await expect(page.getByRole("heading", { name: "Players seeded" })).toBeVisible();
  await expect(page.getByText(/^Seeded on .+ by /)).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Preview import" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Import by email" })).toBeVisible();
  await page.getByLabel("Player email").fill("player@example.test");
  await page.getByRole("button", { name: "Find contact" }).click();
  // One match is picked at once. Decision 3: no status is proposed, so Add player waits for the admin's pick.
  const add = page.getByRole("button", { name: "Add player" });
  await expect(add).toBeDisabled({ timeout: 30_000 });
  const status = page.getByRole("combobox", { name: "Status Choose a status" });
  await expect(status).toBeVisible();
  await status.click();
  await page.getByRole("option", { name: "Active" }).click();
  await expect(add).toBeEnabled();

  // The Players list: the VSL only badge and filter.
  await page.goto("/players?tab=onboarding&vsl=1");
  await expect(page.getByText("Stub Player 002")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("VSL only").first()).toBeVisible();

  // Player Detail: an admin removes the mark (audited); the player keeps their status.
  await page.goto("/players/local-player-002");
  await page.getByRole("button", { name: "Management & Operations" }).click({ timeout: 30_000 });
  await page.getByRole("button", { name: "Remove VSL only" }).click();
  await page.getByRole("dialog", { name: "Remove VSL only" }).getByRole("button", { name: "Remove VSL only" }).click();
  await expect(page.getByText(/The VSL only mark was removed from/)).toBeVisible();

  // Bug 1 (plan 0084 retro): after the seed, Sync now set the runs counter to 1 too, and the two cards shared a key.
  await page.goto("/players/import");
  await syncNowShowsOneCard(page, warnings);
});

test("after the seed, Sync now on a fresh import page shows one Last sync card with the run sentence and no duplicate-key warning (plan 0084 retro, bug 1)", async ({ page }) => {
  const warnings = keyWarnings(page);
  await page.goto("/players/import");
  await expect(page.getByRole("heading", { name: "Players seeded" }), "run after the seed test").toBeVisible();
  await syncNowShowsOneCard(page, warnings);
});
