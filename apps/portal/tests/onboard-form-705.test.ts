import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { readFileSync } from "node:fs";
import { completeForm, fakeServer, mount, savedBody } from "./onboard-dom";
import type { Page } from "./onboard-dom";

/*
 * Issue #705: the behaviour of the redesigned Onboard Player form in a DOM: where an error in a field that sits in a modal goes (the modal opens and the field has focus), the
 * position chips and passports, the why lines the form picks, and the price strip. Fictional data only.
 */
const server = fakeServer();
test.after(() => server.restore());

const chips = () => [...document.body.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Positions"] button')];
const chip = (code: string) => chips().find(item => item.firstChild?.textContent === code)!;
const badge = (code: string) => chip(code).querySelector(".ds-chip-toggle__order")?.textContent ?? "";
/** The chosen chips, in the order they were pressed (the number on each). */
const pressed = () => chips().filter(item => item.getAttribute("aria-pressed") === "true").sort((a, b) => Number(a.querySelector(".ds-chip-toggle__order")?.textContent) - Number(b.querySelector(".ds-chip-toggle__order")?.textContent)).map(item => item.firstChild?.textContent);
/** The text of the error chip in a section's header ("3 errors"), or "". */
const errorChip = (page: Page, id: string) => page.section(id).querySelector(".form-section__errors")?.textContent?.trim() ?? "";
const active = () => document.activeElement as HTMLElement | null;

test.describe("an error in a field that sits in a modal", () => {
  test("Save with an empty form opens the player modal and focuses the first field with an error", async () => {
    const page = await mount();
    try {
      await page.submit();
      assert.equal(page.dialog()?.querySelector(".modal__title")?.textContent, "Edit player details", "the modal of the first error opened");
      assert.equal(active()?.getAttribute("name"), "firstName", "focus is on the first field with an error");
      assert.equal(active()?.getAttribute("aria-invalid"), "true");
      assert.ok(page.dialog()!.querySelector(".field-error:not([hidden]), [role=\"alert\"]"), "the error is shown in the modal");
      assert.equal(server.sent.filter(item => item.method === "POST").length, 0, "nothing was sent");
    } finally { await page.press(page.button("Cancel", page.dialog() ?? document.body)); await page.unmount(); }
  });

  test("the page shows the error on the summary and in the section header, and Cancel keeps both", async () => {
    const page = await mount();
    try {
      await page.submit();
      await page.press(page.button("Cancel", page.dialog()!));
      assert.ok(!page.dialog(), "the modal closed");
      const contact = page.section("contact");
      assert.match(errorChip(page, "contact"), /^\d+ errors?$/, "the section header counts its errors");
      assert.ok(contact.querySelector(".ds-summary-grid__value--error"), "a value with an error is marked");
      assert.match(page.text(contact), /First name/i);
      assert.ok(contact.querySelector('.field-error, [role="alert"]'), "the error text is on the page");
    } finally { await page.unmount(); }
  });

  test("typing the missing fields and pressing Save changes clears their errors", async () => {
    const page = await mount();
    try {
      await page.submit();
      const before = Number(errorChip(page, "contact").split(" ")[0]);
      await page.type(page.field("firstName", page.dialog()!), "Ana");
      await page.type(page.field("lastName", page.dialog()!), "Player");
      await page.press(page.button("Save changes", page.dialog()!));
      assert.ok(!page.dialog());
      const after = errorChip(page, "contact") ? Number(errorChip(page, "contact").split(" ")[0]) : 0;
      assert.ok(after < before, `${before} errors became ${after}`);
      assert.match(page.text(page.section("contact")), /First nameAna.*Last namePlayer/);
    } finally { await page.unmount(); }
  });

  test("a save with an error in a field that stays on the page opens no modal and focuses that field", async () => {
    const page = await mount();
    try {
      await page.pickLead();
      await page.submit();
      assert.ok(!page.dialog(), "the player's details are complete, so the first error is on the page");
      assert.equal(active()?.getAttribute("aria-invalid"), "true", "focus is on a field with an error");
      assert.ok(page.container.contains(active()), "that field is on the page");
      assert.ok(active()?.closest("#setup"), "it is in the payment section, the first one with an error");
    } finally { await page.unmount(); }
  });

  test("an error that the server sends for a field in a modal opens that modal", async () => {
    const failing = fakeServer({ save: { status: 400, body: { error: "Check the highlighted fields.", fields: { dateOfBirth: "Enter a date of birth that is in the past." } } } });
    const page = await mount();
    try {
      await completeForm(page, "full");
      await page.submit();
      assert.ok(savedBody(failing), "the form posted");
      assert.equal(page.dialog()?.querySelector(".modal__title")?.textContent, "Edit player details");
      assert.ok(active()?.classList.contains("ds-date-picker") && page.dialog()?.contains(active()), "focus is on the date of birth field the server named, in the modal");
      assert.equal(active()?.getAttribute("aria-invalid"), "true");
    } finally { if (page.dialog()) await page.press(page.button("Cancel", page.dialog()!)); await page.unmount(); failing.restore(); }
  });
});

test.describe("positions", () => {
  test("each chosen chip shows its place, and removing one renumbers the rest", async () => {
    const page = await mount();
    try {
      for (const code of ["CM", "ST", "CAM"]) await page.press(chip(code));
      assert.deepEqual([badge("CM"), badge("ST"), badge("CAM")], ["1", "2", "3"], "the order the chips were pressed in");
      assert.deepEqual(pressed(), ["CM", "ST", "CAM"], "the chosen chips, in order");
      await page.press(chip("CM"));
      assert.deepEqual([badge("ST"), badge("CAM")], ["1", "2"], "ST and CAM moved up");
      assert.equal(badge("CM"), "", "CM has no place");
    } finally { await page.unmount(); }
  });

  test("three slots at most: the chips that are off are disabled with the reason, and a chosen chip can still be removed", async () => {
    const page = await mount();
    try {
      for (const code of ["CM", "ST", "CAM"]) await page.press(chip(code));
      assert.match(page.text(page.section("contact")), /3 \/ 3 slots/);
      const off = chips().filter(item => item.getAttribute("aria-pressed") === "false");
      assert.ok(off.length > 0 && off.every(item => item.disabled), "every chip that is off is disabled");
      assert.match(chip("CB").textContent ?? "", /All 3 position slots are used/, "its reason is in the chip's text");
      assert.ok(chip("CM").disabled === false, "a chosen chip stays pressable");
      await page.press(chip("CM"));
      assert.ok(chips().filter(item => item.getAttribute("aria-pressed") === "false").every(item => !item.disabled || /With /.test(item.textContent ?? "")), "the other chips are open again (a blocked pair keeps its own reason)");
    } finally { await page.unmount(); }
  });

  test("LW and RW share one slot", async () => {
    const page = await mount();
    try {
      for (const code of ["CM", "LW", "RW"]) await page.press(chip(code));
      assert.deepEqual(pressed(), ["CM", "LW", "RW"]);
      assert.match(page.text(page.section("contact")), /2 \/ 3 slots/, "LW and RW use one slot: CM, LW and RW use two");
      await page.press(chip("ST"));
      assert.deepEqual(pressed(), ["CM", "LW", "RW", "ST"], "a third slot is still free");
      assert.match(page.text(page.section("contact")), /3 \/ 3 slots/);
      assert.equal(chip("CAM").disabled, true, "now every slot is used");
    } finally { await page.unmount(); }
  });

  test("a position that cannot go with a chosen one is disabled with the pair's reason", async () => {
    const page = await mount();
    try {
      await page.press(chip("GK"));
      assert.equal(chip("CM").disabled, true);
      assert.match(chip("CM").textContent ?? "", /With GK:/);
    } finally { await page.unmount(); }
  });
});

/** Open the passports list, run `work`, and close it. */
async function inPassportMenu(page: Page, work: () => Promise<void>) {
  await page.press(document.getElementById("passports") as HTMLElement);
  await work();
  await page.escape();
}
const passportBox = (code: string) => document.body.querySelector<HTMLInputElement>(`#passports-menu input[data-selection-option][value="${code}"]`)!;
const passportChips = () => [...document.body.querySelectorAll<HTMLElement>("#passports ~ .fxp-selection__chips .fxp-selection__chip")].map(item => item.textContent);

test.describe("passports", () => {
  test("up to five passports: the counter follows, the sixth is disabled, and a chip's remove button gives the place back", async () => {
    const page = await mount();
    try {
      assert.match(page.text(page.section("contact")), /0 \/ 5 max/);
      await inPassportMenu(page, async () => {
        for (const code of ["IT", "FR", "DE", "ES", "PT"]) await act(async () => { passportBox(code).click(); });
        assert.equal(passportBox("NL").disabled, true, "the sixth cannot be picked");
        assert.equal(passportBox("IT").disabled, false, "a chosen one can be unpicked");
      });
      assert.match(page.text(page.section("contact")), /5 \/ 5 max/);
      assert.equal(passportChips().length, 5);
      await page.press([...document.body.querySelectorAll<HTMLButtonElement>("button")].find(button => button.getAttribute("aria-label") === "Remove Italy"));
      assert.match(page.text(page.section("contact")), /4 \/ 5 max/);
      assert.equal(passportChips().length, 4);
    } finally { await page.unmount(); }
  });

  test("an EU country carries an EU tag in the list and a country outside the EU does not", async () => {
    const page = await mount();
    try {
      await inPassportMenu(page, async () => {
        const tag = (code: string) => passportBox(code).closest(".fxp-selection__option")?.querySelector(".fxp-selection__tag")?.textContent ?? "";
        assert.equal(tag("IT"), "EU");
        assert.equal(tag("US"), "");
      });
    } finally { await page.unmount(); }
  });
});

const pathway = (page: Page) => page.text(page.section("pathway"));
const WHY1 = { first: "Clubs higher up sign players with men's minutes", game: "Regular game time is the fastest way to raise your level.", pro: "Your first professional environment" };
const WHY2 = { half: "Half a season of men's minutes", full: "A full season of minutes, stats and footage", higher: "You go back to market at a higher tier" };

test.describe("the why lines", () => {
  test("window 1 and the timing pick the first line that fits, and a line the closer chose stays", async () => {
    const page = await mount();
    try {
      assert.match(pathway(page), /Choose the window first/);
      await page.choose("window1", "2027-01");
      assert.ok(pathway(page).includes(WHY1.first), "the first window 1 line");
      await page.choose("window2Months", "6");
      assert.ok(pathway(page).includes(WHY2.half), "the first line that fits 6 months");
      // The closer picks other lines in the modal.
      await page.press(page.button("Edit why lines", page.section("pathway")));
      await page.pick("window1Why", WHY1.pro + ", so clubs see you at that level.");
      await page.pick("window2Why", WHY2.higher + ", with better terms.");
      await page.press(page.button("Save changes", page.dialog()!));
      assert.ok(pathway(page).includes(WHY1.pro) && pathway(page).includes(WHY2.higher), "their picks show");
      // Another window and another timing: the lines still fit, so they stay.
      await page.choose("window1", "2027-07");
      await page.choose("window2Months", "12");
      assert.ok(pathway(page).includes(WHY1.pro), "window 1 keeps the chosen line");
      assert.ok(pathway(page).includes(WHY2.higher), "the line that fits both timings stays");
    } finally { await page.unmount(); }
  });

  test("a window 2 line that no longer fits the timing is replaced by the first that does", async () => {
    const page = await mount();
    try {
      await page.choose("window1", "2027-01");
      await page.choose("window2Months", "12");
      assert.ok(pathway(page).includes(WHY2.full), "12 months starts on the full season line");
      await page.choose("window2Months", "6");
      assert.ok(pathway(page).includes(WHY2.half), "the full season line does not fit 6 months");
      assert.ok(!pathway(page).includes(WHY2.full));
    } finally { await page.unmount(); }
  });
});

/** The form with the Two Window price chosen for a lead (so the page knows the currency and the Price Book row). */
async function withPrice(page: Page) {
  await page.pickLead();
  await page.choose("package", "two_window");
  await page.pick("priceRowId", "€2,500 in full, or €1,500 + €1,200");
}
const strip = (page: Page) => page.section("pathway").querySelector<HTMLElement>(".ds-price-strip");

test.describe("the price strip", () => {
  test("is not on the page before a price is chosen", async () => {
    const page = await mount();
    try { assert.ok(!strip(page)); } finally { await page.unmount(); }
  });

  test("shows both programs with the chosen one in gold, the difference, and the note about the Price List", async () => {
    const page = await mount();
    try {
      await withPrice(page);
      const element = strip(page);
      assert.ok(element, "the strip is on the page");
      const text = element.textContent ?? "";
      assert.match(text, /One Window\s*€1,600/);
      assert.match(text, /Two Window\s*€2,500/);
      assert.match(text, /€1,250\/window/);
      assert.match(text, /Only €900 more/);
      assert.match(text, /Based on the Price List by FUTXPERFORM\. You cannot edit these prices\./);
      const chosenPart = (root: Element) => [...root.querySelectorAll(".ds-price-strip__part")].filter(part => part.querySelector(".is-chosen")).map(part => part.querySelector(".ds-price-strip__label")?.textContent);
      assert.deepEqual(chosenPart(element), ["Two Window"], "the chosen program is the gold one");
      await page.choose("package", "one_window");
      assert.deepEqual(chosenPart(strip(page)!), ["One Window"], "the gold follows the chosen program");
    } finally { await page.unmount(); }
  });

  test("is hidden once a custom amount is set, and comes back when it is cleared", async () => {
    const page = await mount();
    try {
      await withPrice(page);
      assert.ok(strip(page));
      await page.press(page.button("Edit custom amount", page.section("setup")));
      await page.type(page.field("customAmount", page.dialog()!), "2000");
      await page.press(page.button("Save changes", page.dialog()!));
      assert.ok(!strip(page), "a custom amount replaces the Price Book price");
      await page.press(page.button("Edit custom amount", page.section("setup")));
      await page.type(page.field("customAmount", page.dialog()!), "");
      await page.press(page.button("Save changes", page.dialog()!));
      assert.ok(strip(page), "the strip is back");
    } finally { await page.unmount(); }
  });

  test("with only one price in the row it says the other is not set and gives no difference", async () => {
    const page = await mount({ book: [{ id: "pr-solo", listId: "pl-test", listName: "Test list", program: "two_window", fullMinor: 250000, firstMinor: 150000, secondMinor: 120000, archived: false }] });
    try {
      await page.pickLead();
      await page.choose("package", "two_window");
      await page.pick("priceRowId", "€2,500 in full, or €1,500 + €1,200");
      const text = strip(page)?.textContent ?? "";
      assert.match(text, /One Window\s*not set/);
      assert.ok(!/Only .* more/.test(text), "no difference without both prices");
    } finally { await page.unmount(); }
  });
});

test.describe("a correction (?from=)", () => {
  test("keeps the old form: no cards, no modals, no closer setup", async () => {
    const page = await mount({ newFlow: false, replaces: "sub-old" });
    try {
      // `ok` and not `equal`: a failed `equal` prints the whole DOM element, which takes minutes.
      assert.ok(!page.container.querySelector(".ds-summary-grid"), "no summary cards");
      assert.ok(!page.container.querySelector(".edit-modal"), "no Edit modals");
      assert.ok(!page.field("package"), "no closer setup on the old form");
      assert.ok(page.field("firstName"), "the player's fields are on the page");
      assert.ok(!page.button("Edit player details") && !page.button("Add player details"), "no Edit buttons");
    } finally { await page.unmount(); }
  });

  test("sends the answers and `from`, with no `setup`, as before", async () => {
    const golden = JSON.parse(readFileSync(new URL("./fixtures/onboarding-payload-705.json", import.meta.url), "utf8")) as { full: { answers: Record<string, unknown> } };
    const sending = fakeServer();
    const page = await mount({ newFlow: false, replaces: "sub-old", initial: golden.full.answers });
    try {
      await page.submit();
      const sent = savedBody(sending);
      assert.ok(sent, `the form posted (dialog: ${page.dialog()?.querySelector(".modal__title")?.textContent}, errors: ${[...document.body.querySelectorAll(".field-error:not([hidden])")].map(el => el.textContent).join(" | ")})`);
      assert.equal(sent.from, "sub-old");
      assert.equal(sent.setup, null, "a correction sends no closer setup");
      assert.deepEqual(sent.fields, ["answers", "from"]);
      assert.equal(sent.answers.firstName, golden.full.answers.firstName);
    } finally { await page.unmount(); sending.restore(); }
  });
});
