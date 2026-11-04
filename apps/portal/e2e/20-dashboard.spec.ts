import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { actorRole, statePath } from "./support/accounts";
import { openOnboarding } from "./support/page";

test.use({ storageState: statePath("actor") });

type Listing = { rows: { id: string }[]; total: number; counts: { all: number; pending: number; approved: number; outstanding: number; changesRequested: number } };
const stat = (page: Page, title: string): Locator => page.locator(".dash-stat").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const recent = (page: Page): Locator => page.locator(".dash-panel").filter({ has: page.getByRole("heading", { name: "Recent Registrations", exact: true }) });
const listing = async (page: Page) => await (await page.request.get("/api/closers/players?tab=all&page=1&pageSize=5")).json() as Listing;

test.describe("Closer Dashboard (plan 0050)", () => {
  test("the header, no tab strip and no Onboard player button", async ({ page }) => {
    await page.goto("/closers");
    await expect(page.getByRole("heading", { name: "Closer Dashboard", level: 1 })).toBeVisible();
    await expect(page.getByText("Player registrations, approvals and payment tracking.")).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Closers sections" })).toHaveCount(0); // the sidebar replaces the tab strip
    await expect(page.getByRole("main").getByRole("link", { name: "Onboard player" })).toHaveCount(0);
    await expect(page.getByRole("navigation").getByRole("link", { name: "Onboard Player", exact: true }), "the admin sidebar has no Closers group").toHaveCount(0);
    await expect(page.getByText("Add New Player")).toHaveCount(0);
  });

  test("four stat cards with their captions and the API's counts; the first three open My Players on a tab", async ({ page }) => {
    const loaded = page.waitForResponse(response => response.url().includes("/api/closers/players") && response.ok());
    await page.goto("/closers");
    await loaded;
    const { counts } = await listing(page);
    const cards = [["Registrations", "Submitted players", counts.all, "/closers/players?tab=all"], ["Pending Approval", "Awaiting admin", counts.pending, "/closers/players?tab=pending"],
      ["Approved", "Approved registrations", counts.approved, "/closers/players?tab=approved"], ["Needs Changes", "Require corrections", counts.changesRequested, undefined]] as const;
    await expect(page.locator(".dash-stat")).toHaveCount(4);
    for (const [title, caption, count, href] of cards) {
      const card = stat(page, title);
      await expect(card).toContainText(caption);
      await expect(card.locator(".dash-stat__value")).toHaveText(new RegExp(`^${count}(\\.|$)`));
      if (href) await expect(card).toHaveAttribute("href", href);
      else await expect(card).not.toHaveAttribute("href", /./);
    }
  });

  test("a stat card opens My Players on its tab", async ({ page }) => {
    await page.goto("/closers");
    await stat(page, "Pending Approval").click();
    await expect(page).toHaveURL(/\/closers\/players\?tab=pending$/);
    await expect(page.getByRole("tab", { name: /^Pending Approvals \(\d+\)$/ })).toHaveAttribute("aria-selected", "true");
  });

  test("Recent Registrations lists at most the latest five, each linking to its player, and View all opens My Players", async ({ page }) => {
    const loaded = page.waitForResponse(response => response.url().includes("/api/closers/players") && response.ok());
    await page.goto("/closers");
    await loaded;
    const api = await listing(page), panel = recent(page);
    await expect(panel.getByRole("link", { name: "View all" })).toHaveAttribute("href", "/closers/players");
    if (api.rows.length === 0) {
      await expect(panel.getByText("No registrations yet.")).toBeVisible();
      return;
    }
    await expect(panel.getByText("No registrations yet.")).toHaveCount(0);
    const headers = await panel.getByRole("columnheader").allInnerTexts();
    expect(headers).toEqual(["Player name", "Program", "Total price", "Registration", "Submitted"]);
    await expect(panel.getByRole("row")).toHaveCount(1 + Math.min(5, api.total));
    await expect(panel.getByRole("link", { name: /^(?!View all)/ }).first()).toHaveAttribute("href", `/closers/${api.rows[0].id}`);
    await panel.getByRole("link", { name: "View all" }).click();
    await expect(page).toHaveURL(/\/closers\/players$/);
  });

  test("the onboarding form has no tab strip and a way back to the dashboard", async ({ page }) => {
    await openOnboarding(page);
    await expect(page.getByRole("heading", { name: "Onboard player", level: 1 })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Closers sections" })).toHaveCount(0);
    await page.getByRole("link", { name: "Back to Closer Dashboard" }).click();
    await expect(page).toHaveURL(/\/closers$/);
    await expect(page.getByRole("heading", { name: "Closer Dashboard", level: 1 })).toBeVisible();
  });

  test("the form is at /onboarding and the old Closers address is gone (plan 0065)", async ({ page }) => {
    await page.goto("/onboarding");
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole("heading", { name: "Onboard player", level: 1 })).toBeVisible();
    await page.goto("/closers/onboarding");
    await expect(page.getByRole("heading", { name: "Onboard player", level: 1 })).toHaveCount(0);
  });
});

test.describe("My Players (plan 0050)", () => {
  test("My Players: no page tab strip, the status tabs and the table columns", async ({ page }) => {
    await page.goto("/closers/players");
    await expect(page.getByRole("heading", { name: "My Players", level: 1 })).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Closers sections" })).toHaveCount(0);
    if (actorRole() === "closer") await expect(page.getByText("All submissions assigned to your account.")).toBeVisible();
    for (const tab of ["All Players", "Pending Approvals", "Approved Players", "Outstanding Payments"]) await expect(page.getByRole("tab", { name: new RegExp(`^${tab} \\(\\d+\\)$`) })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Commissions" })).toBeDisabled();
    const headers = await page.getByRole("columnheader").allInnerTexts();
    for (const header of ["Player name", "Program", "Total price", "Amount paid", "Remaining balance", "Registration", "Actions"]) expect(headers).toContain(header);
  });

  test("plan 0067: every registration status is one of the five (Awaiting payment is new), and Awaiting payment rows are in All Players only, not in the Pending Approvals tab", async ({ page }) => {
    const all = await (await page.request.get("/api/closers/players?pageSize=100")).json() as { rows: { id: string; status: string }[] };
    for (const row of all.rows) expect(["awaiting_payment", "pending_review", "approved", "changes_requested", "rejected"], row.id).toContain(row.status);
    const pending = await (await page.request.get("/api/closers/players?tab=pending&pageSize=100")).json() as { rows: { status: string }[] };
    expect(pending.rows.every(row => row.status !== "awaiting_payment")).toBe(true);
  });

  test("the tab counts agree with the API", async ({ page }) => {
    await page.goto("/closers/players");
    const api = await (await page.request.get("/api/closers/players")).json() as Listing;
    await expect(page.getByRole("tab", { name: `All Players (${api.counts.all})` })).toBeVisible();
    await expect(page.getByRole("tab", { name: `Pending Approvals (${api.counts.pending})` })).toBeVisible();
  });

  test("?tab= picks the starting tab and anything else opens All Players", async ({ page }) => {
    await page.goto("/closers/players?tab=approved");
    await expect(page.getByRole("tab", { name: /^Approved Players \(\d+\)$/ })).toHaveAttribute("aria-selected", "true");
    for (const bad of ["commissions", "nonsense", ""]) {
      await page.goto(`/closers/players?tab=${bad}`);
      await expect(page.getByRole("tab", { name: /^All Players \(\d+\)$/ }), `tab=${bad}`).toHaveAttribute("aria-selected", "true");
    }
  });

  test("a closer has no Closer column; an admin has the column and the Closer filter", async ({ page }) => {
    const loaded = page.waitForResponse(response => response.url().includes("/api/closers/players") && response.ok());
    await page.goto("/closers/players");
    await loaded;
    if (actorRole() === "closer") {
      await expect(page.getByRole("columnheader", { name: "Program" })).toBeVisible();
      expect(await page.getByRole("columnheader").allInnerTexts()).not.toContain("Closer");
    } else {
      await expect(page.getByRole("columnheader", { name: "Closer", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Toggle filters" }).click();
      await expect(page.getByRole("combobox", { name: "Closer", exact: true })).toBeVisible();
    }
  });

  test("the Onboard player button of the table opens the form, and the tabs switch between the two pages", async ({ page }) => {
    await page.goto("/closers/players");
    await page.getByRole("button", { name: "Onboard player" }).click();
    await expect(page).toHaveURL(/\/closers\/onboarding$/);
    await page.goto("/closers/players");
    await page.getByRole("tab", { name: "Dashboard", exact: true }).click();
    await expect(page).toHaveURL(/\/closers$/);
    await page.getByRole("tab", { name: "My Players", exact: true }).click();
    await expect(page).toHaveURL(/\/closers\/players$/);
  });
});
