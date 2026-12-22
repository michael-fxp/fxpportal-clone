import assert from "node:assert/strict";
import test from "node:test";
import { fakeServer, mount } from "./onboard-dom";
import type { Page } from "./onboard-dom";

/*
 * Issue #705: the five Edit modals of the Onboard Player form, in a DOM. Save keeps what was typed in the modal; Cancel, Escape and a click on the backdrop put the form back as it was
 * (what the page shows, and what the form would send). The modal edits the form's own state, so these tests read the page.
 */
const server = fakeServer();
test.after(() => server.restore());

test("every section is open and no modal is open when the page loads; each Edit button is on its section", async () => {
  const page = await mount();
  try {
    assert.ok(!page.dialog());
    for (const [id, label] of [["contact", "Edit"], ["setup", "Edit custom amount"], ["pathway", "Edit why lines"], ["letter", "Edit copy & route"]] as const) assert.ok(page.button(label, page.section(id)), `${id}: ${label}`);
    assert.ok(page.button("Add player details", page.section("contact")), "an empty player card offers Add player details");
  } finally { await page.unmount(); }
});

/** One modal: how to open it, what to type, and where the page shows it. */
type Case = { id: string; title: string; open: (page: Page) => Promise<void>; edit: (page: Page) => Promise<void>; shown: (page: Page) => boolean; setup?: (page: Page) => Promise<void> };
const CASES: Case[] = [
  { id: "player", title: "Edit player details",
    open: page => page.press(page.button("Add player details", page.section("contact"))),
    edit: page => page.type(page.field("firstName", page.dialog()!), "Zedekiah"),
    shown: page => page.text(page.section("contact")).includes("Zedekiah") },
  { id: "custom", title: "Custom amount & deadline",
    open: page => page.press(page.button("Edit custom amount", page.section("setup"))),
    edit: page => page.type(page.field("customAmount", page.dialog()!), "2000"),
    shown: page => page.text(page.section("setup")).includes("€2,000") },
  { id: "payer", title: "Edit payer details",
    open: page => page.press(page.button("Edit payer", page.section("setup"))),
    edit: page => page.type(page.field("payerName", page.dialog()!), "Pat Parent"),
    shown: page => page.text(page.section("setup")).includes("Pat Parent") },
  { id: "why", title: "Edit staircase rationale",
    // Window 1 and the timing are chosen first, so the form has picked the first fitting line for each; the modal changes the line for window 1.
    setup: async page => { await page.choose("package", "two_window"); await page.choose("window1", "2027-01"); await page.choose("window2Months", "6"); },
    open: page => page.press(page.button("Edit why lines", page.section("pathway"))),
    edit: page => page.pick("window1Why", "Regular game time is the fastest way to raise your level."),
    shown: page => page.text(page.section("pathway")).includes("Regular game time") },
  { id: "letter", title: "Edit acceptance letter & route",
    open: page => page.press(page.button("Edit copy & route", page.section("letter"))),
    edit: page => page.type(page.field("countriesTried", page.dialog()!), "Spain and Portugal"),
    shown: page => page.text(page.section("letter")).includes("Spain and Portugal") },
];

for (const item of CASES) {
  test(`${item.id}: Save keeps the edit and closes the modal`, async () => {
    const page = await mount();
    try {
      await item.setup?.(page);
      await item.open(page);
      assert.ok(page.dialog(), "the modal opened");
      assert.equal(page.dialog()?.querySelector(".modal__title")?.textContent, item.title);
      await item.edit(page);
      await page.press(page.button("Save changes", page.dialog()!));
      assert.ok(!page.dialog(), "the modal closed");
      assert.ok(item.shown(page), "the page shows what was typed");
    } finally { await page.unmount(); }
  });

  for (const [how, leave] of [["Cancel", (page: Page) => page.press(page.button("Cancel", page.dialog()!))], ["Escape", (page: Page) => page.escape()], ["a click on the backdrop", (page: Page) => page.backdrop()]] as const) {
    test(`${item.id}: ${how} discards the edit and closes the modal`, async () => {
      const page = await mount();
      try {
        await item.setup?.(page);
        await item.open(page);
        await item.edit(page);
        await leave(page);
        assert.ok(!page.dialog(), "the modal closed");
        assert.ok(!item.shown(page), "nothing typed in the modal is on the page");
      } finally { await page.unmount(); }
    });
  }
}

test("payer: Edit payer unticks Player is paying, and Cancel puts the tick back", async () => {
  const page = await mount();
  try {
    assert.equal(page.field("payerIsPlayer")?.checked, true, "the player pays by default");
    await page.press(page.button("Edit payer", page.section("setup")));
    assert.ok(page.dialog(), "the modal opened");
    assert.equal(page.field("payerIsPlayer")?.checked, false, "a payer is being entered, so the player is not the payer");
    await page.press(page.button("Cancel", page.dialog()!));
    assert.ok(!page.dialog());
    assert.equal(page.field("payerIsPlayer")?.checked, true, "Cancel restored Player is paying");
  } finally { await page.unmount(); }
});

test("payer: the WhatsApp number takes the whole row of the modal grid, so a typed number is not cut (issue #705)", async () => {
  const page = await mount();
  try {
    await page.press(page.button("Edit payer", page.section("setup")));
    const phone = page.dialog()!.querySelector<HTMLElement>(".wizard-grid > .phone-component");
    assert.ok(phone, "the number field is a direct child of the modal grid");
    assert.ok(phone.classList.contains("wide"), "and spans the row (grid-column 1 / -1)");
  } finally { await page.unmount(); }
});

test("payer: Save with a payer keeps Player is paying unticked", async () => {
  const page = await mount();
  try {
    await page.press(page.button("Edit payer", page.section("setup")));
    await page.type(page.field("payerName", page.dialog()!), "Pat Parent");
    await page.press(page.button("Save changes", page.dialog()!));
    assert.equal(page.field("payerIsPlayer")?.checked, false);
    assert.ok(page.text(page.section("setup")).includes("Pat Parent"));
  } finally { await page.unmount(); }
});
