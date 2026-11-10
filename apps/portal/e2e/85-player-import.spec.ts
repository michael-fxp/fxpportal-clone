import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import * as XLSX from "xlsx";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";

/**
 * Plan 0083 PR A: the seed (Lark upload, preview, resolve, confirm), then the import page without the Lark upload. It writes the one-time seed, so it runs ONLY against
 * a local portal pointed at the GHL read stub, never staging or production: it is skipped unless E2E_IMPORT=1 and the base URL is a loopback address.
 *
 *   pnpm --filter @fxp/portal video:stub --players 12        # 12 made-up players on 127.0.0.1:4976
 *   # in apps/portal, a local admin in the local D1, then:
 *   GHL_API_BASE=http://127.0.0.1:4976 GHL_PRIVATE_TOKEN=dummy GHL_LOCATION_ID=dummy REQUIRED_CONTACT_TYPE=customer GHL_READ_ONLY=true node_modules/.bin/next dev -p 3083
 *   E2E_IMPORT=1 FUTXPERFORM_PORTAL_URL=http://localhost:3083 FUTXPERFORM_PORTAL_EMAIL=<local admin> FUTXPERFORM_PORTAL_PASSWORD=<password> pnpm exec playwright test e2e/85-player-import.spec.ts --project=desktop
 *
 * Reset the local seed before running it again (README, Players › Import from GHL). Every name is the stub's made-up roster.
 */
test.use({ storageState: statePath("admin") });
test.beforeEach(async ({ baseURL }, testInfo) => {
  needs("admin", testInfo);
  testInfo.skip(process.env.E2E_IMPORT !== "1" || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(baseURL ?? ""), "the seed is one-time: local portal with the GHL stub and E2E_IMPORT=1 only");
  testInfo.skip(testInfo.project.name !== "desktop", "one run is enough: it writes the seed");
});

const roster = Array.from({ length: 12 }, (_, index) => ({ id: `local-player-${String(index + 1).padStart(3, "0")}`, last: `Player ${String(index + 1).padStart(3, "0")}` }));

/** The Lark sheet as an .xlsx: Sheet1 with the roster's ids and names, and the two status tabs by name only (one exact match each, one possible, one with no match). */
function larkWorkbook(): Buffer {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Contact Id", "First Name", "Last Name", "Email"], ...roster.map(row => [row.id, "Stub", row.last, "hidden@example.test"])]), "Sheet1");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Player Name", "Status", "Window"], ["Stub Player 001", "Completed", "Single"], ["Stub Q Player 003", "Active", "Double"], ["Nobody Here", "Active", ""]]), "Active, Paused & Completed");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Player Name", "Status", "Payment Status"], ["Stub Player 002", "Onboarding", "FULL"]]), "Onboarding");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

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
  await expect(page.getByText(/players? added and \d+ players? refreshed from \d+ player-type contacts? read/)).toBeVisible({ timeout: 60_000 });
  await expect(lastSync).toHaveCount(1);
  await expect(page.getByText("Loading…")).toHaveCount(0);
  expect(warnings, "React warned about two children with the same key").toEqual([]);
}

test("seed: upload the Lark sheet, preview, resolve the flagged rows, confirm; then the import page has no Lark upload", async ({ page }) => {
  const warnings = keyWarnings(page);
  await page.goto("/players/import");
  await expect(page.getByRole("heading", { name: "Seed Players from the Lark sheet" }), "the local database is not seeded yet (reset it, see the README)").toBeVisible();
  // The Sync history card is last on the page; a fresh local D1 has no run yet.
  const history = page.getByRole("region", { name: "Sync history", exact: true });
  await expect(page.getByRole("heading", { name: "Sync history" })).toBeVisible();
  await expect(history.getByText("No sync has run yet.")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "From GHL players.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: larkWorkbook() });
  await page.getByRole("button", { name: "Preview seed" }).click();

  const table = page.getByRole("region", { name: "Import preview rows" });
  await expect(table).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Active, Paused & Completed: 1 exact, 1 possible, 0 ambiguous, 1 no match")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Lark rows not applied (1)" })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Nobody Here/ })).toBeVisible();

  // Resolve: include the possible match, and give a contact in no list a status.
  await page.getByRole("searchbox", { name: /Search Import preview/ }).fill("Player 003");
  const possible = page.getByRole("checkbox", { name: "Select row local-player-003" });
  await expect(possible).not.toBeChecked();
  await possible.check();
  await page.getByRole("searchbox", { name: /Search Import preview/ }).fill("Player 005");
  await page.getByRole("combobox", { name: "Status for Stub Player 005" }).click();
  await page.getByRole("option", { name: "Active" }).click();
  await expect(page.getByRole("checkbox", { name: "Select row local-player-005" })).toBeChecked();

  await page.getByRole("button", { name: "Confirm seed" }).click();
  const dialog = page.getByRole("dialog", { name: "Apply the one-time seed" });
  await expect(dialog.getByText("11 players added")).toBeVisible();
  await expect(dialog.getByText("1 Lark row not applied")).toBeVisible();
  await dialog.getByRole("button", { name: "Apply seed" }).click();
  await expect(page.getByText(/Seed applied: 11 players added/)).toBeVisible({ timeout: 30_000 });

  // After the seed: who and when, no Lark upload, the import without Lark and import by email.
  await expect(page.getByRole("heading", { name: "Import from GHL" })).toBeVisible();
  await expect(page.getByText(/^Seeded on .+ by /)).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Import by email" })).toBeVisible();
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByRole("radio", { name: "New (0)" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("radio", { name: "No change (11)" })).toBeVisible();

  // Bug 1 (plan 0084 retro): after the seed (reload counter 1), Sync now set the runs counter to 1 too, and the two cards shared a key.
  await syncNowShowsOneCard(page, warnings);
});

test("after the seed, Sync now on a fresh import page shows one Last sync card with the run sentence and no duplicate-key warning (plan 0084 retro, bug 1)", async ({ page }) => {
  const warnings = keyWarnings(page);
  await page.goto("/players/import");
  await expect(page.getByRole("heading", { name: "Import from GHL" }), "run after the seed test").toBeVisible();
  await syncNowShowsOneCard(page, warnings);
});
