import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { field, openOnboarding } from "./support/page";

test.use({ storageState: statePath("actor"), screenshot: "off" });

// The suggestions come from the search index of plan 0034. Real contacts appear here, so no screenshot is kept and nothing is submitted.
test.describe("contact suggestions", () => {
  const prefix = process.env.FUTXPERFORM_KNOWN_CONTACT_PREFIX ?? "jo";

  test("typing in first name suggests contacts after the pause, fills nothing until one is picked, then fills the fields", async ({ page }) => {
    await openOnboarding(page);
    const first = field(page, "firstName");
    await first.fill(prefix);
    const list = page.getByRole("listbox", { name: "Contacts found" });
    await expect(list).toBeVisible({ timeout: 20_000 });
    const options = list.getByRole("option");
    await expect(options.first()).toBeVisible({ timeout: 20_000 });
    await expect(first).toHaveValue(prefix);
    await expect(field(page, "lastName")).toHaveValue("");
    await expect(field(page, "playerEmail")).toHaveValue("");
    await options.first().click();
    await expect(first).not.toHaveValue(prefix);
    await expect(field(page, "playerEmail")).not.toHaveValue("");
  });

  test("last name and email suggest too", async ({ page }) => {
    await openOnboarding(page);
    for (const name of ["lastName", "playerEmail"]) {
      await field(page, name).fill(prefix);
      await expect(page.getByRole("listbox", { name: "Contacts found" }).getByRole("option").first()).toBeVisible({ timeout: 20_000 });
      await field(page, name).fill("");
    }
  });
});
