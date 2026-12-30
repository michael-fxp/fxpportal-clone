import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { act } from "react";
import { readFileSync } from "node:fs";
import { answersToday, completeForm, fakeServer, mount, savedBody, setupToday, window } from "./onboard-dom";
import type { Page } from "./onboard-dom";
const { topLoader } = await import("@fxp/design-system");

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
/** The number on each chosen chip, by code: its slot. */
const badges = () => Object.fromEntries(chips().filter(item => item.getAttribute("aria-pressed") === "true").map(item => [item.firstChild?.textContent, Number(item.querySelector(".ds-chip-toggle__order")?.textContent)]));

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
  test("the Positions chips are one group named Positions, not a group inside another group", async () => {
    const page = await mount();
    try {
      const groups = page.container.querySelectorAll('[role="group"][aria-label="Positions"]');
      assert.equal(groups.length, 1, "one group named Positions");
      assert.equal(groups[0].parentElement?.closest('[role="group"]'), null, "no outer group around it");
      assert.ok(page.container.querySelector("#contact")?.contains(groups[0]) && !page.container.querySelector("[aria-labelledby=positions-label]"), "no label that points to a removed id");
    } finally { await page.unmount(); }
  });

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
      assert.deepEqual(badges(), { CM: 1, LW: 2, RW: 2 }, "LW and RW show the same number: they are one slot");
      assert.match(page.text(page.section("contact")), /2 \/ 3 slots/, "LW and RW use one slot: CM, LW and RW use two");
      assert.equal(chip("CAM").disabled, false, "three picks but two slots: a third slot is still free");
      await page.press(chip("ST"));
      assert.deepEqual(badges(), { CM: 1, LW: 2, RW: 2, ST: 3 });
      assert.match(page.text(page.section("contact")), /3 \/ 3 slots/);
      assert.equal(chip("CAM").disabled, true, "now every slot is used");
    } finally { await page.unmount(); }
  });

  test("the numbers count slots, not picks: CB, RW, LW, CM read 1, 2, 2, 3 against 3 / 3 slots", async () => {
    const page = await mount();
    try {
      for (const code of ["CB", "RW", "LW", "CM"]) await page.press(chip(code));
      assert.deepEqual([badge("CB"), badge("RW"), badge("LW"), badge("CM")], ["1", "2", "2", "3"]);
      assert.match(page.text(page.section("contact")), /3 \/ 3 slots/, "the counter and the highest number agree");
      assert.match(chip("LW").getAttribute("aria-label") ?? chip("LW").textContent ?? "", /position 2/, "the number is in the chip's name for a screen reader too");
    } finally { await page.unmount(); }
  });

  test("removing a chip renumbers the slots: without RW, CB LW CM read 1, 2, 3, and without CB the wingers move up together", async () => {
    const page = await mount();
    try {
      for (const code of ["CB", "RW", "LW", "CM"]) await page.press(chip(code));
      await page.press(chip("RW"));
      assert.deepEqual(badges(), { CB: 1, LW: 2, CM: 3 }, "LW has its own slot now");
      assert.match(page.text(page.section("contact")), /3 \/ 3 slots/);
      await page.press(chip("RW"));
      assert.deepEqual(badges(), { CB: 1, LW: 2, RW: 2, CM: 3 }, "RW back: it joins LW's slot, as 3 slots again hold 4 picks");
      await page.press(chip("CB"));
      assert.deepEqual(badges(), { LW: 1, RW: 1, CM: 2 }, "the first slot goes and the others move up; the wingers still share one");
    } finally { await page.unmount(); }
  });

  test("the chips are disabled at 3 slots, not at 3 picks", async () => {
    const page = await mount();
    try {
      for (const code of ["CB", "RW", "LW"]) await page.press(chip(code));
      assert.equal(chips().filter(item => item.getAttribute("aria-pressed") === "true").length, 3, "three picks");
      assert.match(page.text(page.section("contact")), /2 \/ 3 slots/, "two slots");
      const free = chips().filter(item => item.getAttribute("aria-pressed") === "false" && !/With /.test(item.textContent ?? ""));
      assert.ok(free.length > 0 && free.every(item => !item.disabled), "every chip that no rule blocks is still open");
      await page.press(chip("CM"));
      assert.match(page.text(page.section("contact")), /3 \/ 3 slots/);
      const off = chips().filter(item => item.getAttribute("aria-pressed") === "false");
      assert.ok(off.length > 0 && off.every(item => item.disabled), "three slots: every chip that is off is disabled");
      assert.match(chip("CAM").textContent ?? "", /All 3 position slots are used/);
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
  test("window 1 picks the first line of each window, and a line the closer chose stays while it fits", async () => {
    const page = await mount();
    try {
      assert.match(pathway(page), /Choose the window first/);
      assert.match(pathway(page), /Choose window 1 first/);
      await page.choose("window1", "2027-01");
      assert.ok(pathway(page).includes(WHY1.first), "the first window 1 line");
      assert.ok(pathway(page).includes(WHY2.full), "the first window 2 line");
      await page.choose("window1Level", "Semi Pro"); await page.choose("window2Level", "Entry Pro");
      // The closer picks other lines in the modal.
      await page.press(page.button("Edit why lines", page.section("pathway")));
      await page.pick("window1Why", WHY1.pro + ", so clubs see you at that level.");
      await page.pick("window2Why", WHY2.higher + ", with better terms.");
      await page.press(page.button("Save changes", page.dialog()!));
      assert.ok(pathway(page).includes(WHY1.pro) && pathway(page).includes(WHY2.higher), "their picks show");
      // Another window and another higher level: the lines still fit, so they stay.
      await page.choose("window1", "2027-07"); await page.choose("window2Level", "Mid-Level Pro");
      assert.ok(pathway(page).includes(WHY1.pro), "window 1 keeps the chosen line");
      assert.ok(pathway(page).includes(WHY2.higher), "the higher tier line still fits");
    } finally { await page.unmount(); }
  });

  // Issue #789: "higher tier" and "move up" are said only for a level strictly above window 1.
  test("the same level, or no level, takes the higher tier line and the move up text away", async () => {
    for (const change of [["window2Level", "Semi Pro"], ["window2Level", ""], ["window1Level", "Entry Pro"]] as const) {
      const page = await mount();
      try {
        await page.choose("package", "two_window");
        await page.choose("window1", "2027-01"); await page.choose("window1Level", "Semi Pro"); await page.choose("window2Level", "Entry Pro");
        await page.press(page.button("Edit why lines", page.section("pathway")));
        await page.pick("window2Why", WHY2.higher + ", with better terms.");
        await page.press(page.button("Save changes", page.dialog()!));
        assert.ok(pathway(page).includes(WHY2.higher) && page.text(page.section("letter")).includes("to move up"), "a higher level says both");
        await page.choose(...change); await page.settle(150);
        assert.ok(pathway(page).includes(WHY2.full), `${change.join(" ")}: back to the first line`);
        assert.doesNotMatch(document.body.textContent ?? "", /higher tier|move up/i, change.join(" "));
        await page.press(page.button("Edit why lines", page.section("pathway")));
        assert.doesNotMatch(document.body.textContent ?? "", /higher tier|move up/i, `${change.join(" ")}: the why lines modal`);
      } finally { await page.unmount(); }
    }
  });

  test("an edited Why this pathway keeps the closer's words, without move up once window 2 is not higher", async () => {
    const page = await mount();
    try {
      await page.choose("package", "two_window");
      await page.choose("window1", "2027-01"); await page.choose("window1Level", "Semi Pro"); await page.choose("window2Level", "Entry Pro");
      await page.press(page.button("Edit copy & route", page.section("letter")));
      const field = () => page.field("pathway", page.dialog()!) as HTMLTextAreaElement | null;
      await page.type(field(), `${field()!.value} You told us you are ready.`);
      await page.press(page.button("Save changes", page.dialog()!));
      assert.match(page.text(page.section("letter")), /to move up.*You told us you are ready\./);
      await page.choose("window2Level", "Semi Pro"); await page.settle(150);
      assert.match(page.text(page.section("letter")), /Window two builds on them.*You told us you are ready\./);
      assert.doesNotMatch(document.body.textContent ?? "", /move up/i);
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

/** The lead's country gives GBP. Fixed prices for the two rows of the book in GBP: One Window GBP 1,400 and Two Window GBP 2,200. */
const GBP_FIXED = [{ rowId: "pr-one", currency: "GBP", fullMinor: 140000 }, { rowId: "pr-two", currency: "GBP", fullMinor: 220000 }];

test.describe("the price strip in the offer currency", () => {
  test("a currency switched to fixed prices shows the fixed prices, the per window price and the difference in that currency", async () => {
    const page = await mount({ fixedPrices: GBP_FIXED });
    try {
      await withPrice(page);
      assert.equal(page.field("currency")?.value ?? document.body.querySelector<HTMLSelectElement>('select[name="currency"]')?.value, "GBP", "the lead's country gave GBP");
      const text = strip(page)?.textContent ?? "";
      assert.match(text, /One Window\s*GBP 1,400/);
      assert.match(text, /Two Window\s*GBP 2,200/);
      assert.match(text, /\(GBP 1,100\/window\)/, "half of GBP 2,200");
      assert.match(text, /Only GBP 800 more/, "GBP 2,200 less GBP 1,400");
      assert.ok(!text.includes("€"), "no euros in a fixed price strip");
      assert.ok(!/converted to GBP when sent/.test(text), "a fixed price is not converted");
      assert.match(text, /Based on the Price List by FUTXPERFORM\. You cannot edit these prices\./);
      assert.match(text.split("Based on")[0], /Two Window\s*GBP 2,200/);
      assert.ok(strip(page)!.querySelector(".is-chosen")?.textContent?.includes("GBP 2,200"), "the chosen program is still the gold one");
    } finally { await page.unmount(); }
  });

  test("a live rate currency shows the Price Book euros with a note that they are converted when sent, and the same difference in euros", async () => {
    const page = await mount({ fixedPrices: [{ rowId: "pr-one", currency: "USD", fullMinor: 170000 }, { rowId: "pr-two", currency: "USD", fullMinor: 270000 }].slice(0, 0) });
    try {
      await withPrice(page);
      const text = strip(page)?.textContent ?? "";
      assert.match(text, /One Window\s*€1,600/);
      assert.match(text, /Two Window\s*€2,500/);
      assert.match(text, /Only €900 more/);
      assert.match(text, /Shown in EUR, converted to GBP when sent\./);
      assert.match(text, /Based on the Price List by FUTXPERFORM\. You cannot edit these prices\./);
    } finally { await page.unmount(); }
  });

  test("the strip follows the currency the closer picks: fixed GBP, then EUR with no note, then USD (a live rate) with the note", async () => {
    const page = await mount({ fixedPrices: GBP_FIXED });
    try {
      await withPrice(page);
      assert.match(strip(page)?.textContent ?? "", /Two Window\s*GBP 2,200/);
      await page.choose("currency", "EUR");
      let text = strip(page)?.textContent ?? "";
      assert.match(text, /Two Window\s*€2,500/);
      assert.ok(!/converted/.test(text), "EUR is the Price Book's own currency");
      await page.choose("currency", "USD");
      text = strip(page)?.textContent ?? "";
      assert.match(text, /Two Window\s*€2,500/);
      assert.match(text, /Shown in EUR, converted to USD when sent\./);
      assert.match(text, /Only €900 more/);
    } finally { await page.unmount(); }
  });

  test("what is saved does not depend on the strip: the full call with fixed prices sends the old form's payload", async () => {
    const golden = JSON.parse(readFileSync(new URL("./fixtures/onboarding-payload-705.json", import.meta.url), "utf8")) as { full: { answers: Record<string, unknown>; setup: Record<string, unknown> } };
    // The payment date is the clock's day: the capture was made on the same fixed day. A draft that earlier tests left on this device would restore their answers, so start clean.
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-21T10:00:00Z") });
    localStorage.clear();
    const sending = fakeServer();
    const page = await mount({ fixedPrices: GBP_FIXED });
    try {
      await completeForm(page, "full");
      assert.match(strip(page)?.textContent ?? "", /GBP 2,200/, "the strip shows the GBP price while the closer fills the form");
      await page.submit();
      const sent = savedBody(sending);
      assert.ok(sent, "the form posted");
      assert.deepEqual(sent.answers, answersToday(golden.full.answers));
      assert.deepEqual(sent.setup, setupToday(golden.full.setup), "the setup holds euro price row ids and no strip price");
    } finally { await page.unmount(); sending.restore(); mock.timers.reset(); localStorage.clear(); }
  });
});

/** Two stories for every route; which one the server picks first depends on the route. */
const STORIES = (route: string) => ({
  choices: [{ id: "cs-a", name: "Robert", text: "Signed in Spain.", match: true }, { id: "cs-b", name: "Mia", text: "Signed in Italy.", match: true }],
  preselect: route === "europe_to_europe" ? "cs-b" : "cs-a",
});
const caseStudyShown = (page: Page) => page.text(page.section("letter")).match(/Case study(Robert|Mia|No case study)/)?.[1] ?? "";
const MIA = "Mia: Signed in Italy.";

test.describe("the case study the closer picks in the letter modal", () => {
  const withStories = async (work: (page: Page) => Promise<void>) => {
    const stories = fakeServer({ caseStudies: STORIES });
    const page = await mount();
    try {
      await page.pickLead();
      await page.choose("package", "two_window");
      await page.settle(80);
      await work(page);
    } finally { if (page.dialog()) await page.press(page.button("Cancel", page.dialog()!)); await page.unmount(); stories.restore(); }
  };
  /** Choose a route in the modal and save it. */
  const changeRoute = async (page: Page, label: string) => {
    await page.press(page.button("Edit copy & route", page.section("letter")));
    await page.pick("route", label);
    await page.settle(80);
    await page.press(page.button("Save changes", page.dialog()!));
    await page.settle(80);
  };

  test("a pick that is cancelled does not stand: a later route change picks the case study by the usual rule, even when it picked the same story before", async () => {
    await withStories(async page => {
      assert.equal(caseStudyShown(page), "Robert", "the server's first story is picked for the suggested route");
      await page.press(page.button("Edit copy & route", page.section("letter")));
      await page.pick("caseStudy", MIA);
      assert.equal(page.dialog()?.querySelector<HTMLInputElement>('input[name="caseStudy"], select[name="caseStudy"]')?.value, "cs-b", "the closer picked Mia in the modal");
      await page.press(page.button("Cancel", page.dialog()!));
      assert.equal(caseStudyShown(page), "Robert", "Cancel put the case study back");
      await changeRoute(page, "Within Europe");
      assert.equal(caseStudyShown(page), "Mia", "that route's own pick is Mia");
      await changeRoute(page, "Oceania to Europe");
      assert.equal(caseStudyShown(page), "Robert", "the cancelled pick of Mia must not keep Mia: this route's pick is Robert");
    });
  });

  test("a pick that is saved stands through a route change while it is still one of the choices", async () => {
    await withStories(async page => {
      await page.press(page.button("Edit copy & route", page.section("letter")));
      await page.pick("caseStudy", MIA);
      await page.press(page.button("Save changes", page.dialog()!));
      assert.equal(caseStudyShown(page), "Mia");
      await changeRoute(page, "Oceania to Europe");
      assert.equal(caseStudyShown(page), "Mia", "the closer's own pick stays, though this route would pick Robert");
    });
  });

  test("a pick followed by a route change in the same modal stays when it is saved, and goes back with Cancel", async () => {
    await withStories(async page => {
      await page.press(page.button("Edit copy & route", page.section("letter")));
      await page.pick("caseStudy", MIA);
      await page.pick("route", "Oceania to Europe");
      await page.settle(80);
      assert.equal(page.dialog()?.querySelector<HTMLInputElement>('[name="caseStudy"]')?.value, "cs-b", "the pick still stands in the modal after the route changed");
      await page.press(page.button("Save changes", page.dialog()!));
      assert.equal(caseStudyShown(page), "Mia");
    });
    await withStories(async page => {
      await page.press(page.button("Edit copy & route", page.section("letter")));
      await page.pick("caseStudy", MIA);
      await page.pick("route", "Oceania to Europe");
      await page.settle(80);
      await page.press(page.button("Cancel", page.dialog()!));
      assert.equal(caseStudyShown(page), "Robert", "everything the modal changed is discarded");
      await changeRoute(page, "Within Europe");
      await changeRoute(page, "Oceania to Europe");
      assert.equal(caseStudyShown(page), "Robert", "and the discarded pick does not come back");
    });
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

/** Issue #898: Save registration while its request is running, then after the answer. */
test.describe("Save registration", () => {
  /** The fake server, with the save held until the test answers it. */
  async function held() {
    const fake = fakeServer(), answering = globalThis.fetch, waiting: ((response: Response) => void)[] = [];
    let posts = 0;
    globalThis.fetch = ((input: string, init?: { method?: string }) => init?.method === "POST" ? (posts++, new Promise<Response>(resolve => waiting.push(resolve))) : answering(input, init)) as typeof fetch;
    const answer = (body: unknown, status = 200) => act(async () => { waiting.shift()!(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })); await new Promise(resolve => setTimeout(resolve, 25)); });
    return { posts: () => posts, answer, restore: () => fake.restore() };
  }
  const save = (page: Page, label: string) => page.button(label, page.container)!;
  const submitTwice = (page: Page) => act(async () => { for (let press = 0; press < 2; press++) page.form().dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true })); });

  test("two fast submits send once; a refusal turns the button on with its message; success keeps it off while the record opens", async () => {
    const sending = await held(), leaving = mock.method(window.location, "replace", () => undefined);
    localStorage.clear();
    const page = await mount();
    try {
      await completeForm(page, "full");
      // The bar is one per page: an earlier test's saved registration leaves its page change pending (15 seconds).
      topLoader.arrive();
      save(page, "Save registration").focus();
      await submitTwice(page);
      assert.equal(sending.posts(), 1);
      const busy = save(page, "Saving…");
      assert.deepEqual([busy.getAttribute("aria-disabled"), busy.getAttribute("aria-busy"), busy.disabled], ["true", "true", false]);
      assert.notEqual(topLoader.state().phase, "idle", "the top bar runs while the registration is sent");
      await sending.answer({ error: "Try later." }, 500);
      const again = save(page, "Save registration");
      assert.equal(again.getAttribute("aria-disabled"), null);
      assert.ok(document.activeElement === again, "the focus is on the button");
      assert.match(page.text(), /Try later\./);
      assert.equal(topLoader.state().phase, "idle");

      await submitTwice(page);
      await sending.answer({ ok: true, id: "sub-1" });
      assert.equal(leaving.mock.callCount(), 1, "one page change");
      assert.equal(save(page, "Saving…").getAttribute("aria-disabled"), "true", "off until the next page shows");
      assert.notEqual(topLoader.state().phase, "idle", "and the bar stays");
      await submitTwice(page);
      assert.equal(sending.posts(), 2, "nothing more is sent");
    } finally { await page.unmount(); topLoader.arrive(); leaving.mock.restore(); sending.restore(); localStorage.clear(); }
  });
});
