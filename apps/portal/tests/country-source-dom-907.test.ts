import assert from "node:assert/strict";
import test from "node:test";
import { LEAD, fakeServer, mount } from "./onboard-dom";
import type { Page } from "./onboard-dom";

/* Issue #907: the Country's source tag in the real Onboard Player form. Fictional data only. */
const country = (page: Page) => [...page.section("contact").querySelectorAll<HTMLElement>("dt")].find(item => item.textContent!.startsWith("Country"))!;
const tagOf = (page: Page) => country(page).querySelector(".ds-source-tag")?.textContent ?? "";

for (const [countrySource, tag] of [["application", "from application"], ["phone", "from phone"]]) {
  test(`AC5 to AC7, AC14: a country from the ${countrySource} is tagged "${tag}"; Cancel keeps the tag, another country drops it`, async () => {
    const server = fakeServer({ lead: { ...LEAD, country: "US", countrySource } }), page = await mount();
    try {
      await page.pickLead();
      assert.equal(tagOf(page), tag);
      const phoneTags = [...page.section("contact").querySelectorAll(".ds-source-tag")].filter(item => item.textContent === "from phone");
      assert.equal(phoneTags.length, countrySource === "phone" ? 1 : 0, "no other field is tagged from phone");
      const edit = () => page.press(page.button("Edit", page.section("contact")));
      await edit();
      await page.pick("country", "Ireland");
      await page.press(page.button("Cancel", page.dialog()!));
      assert.equal(tagOf(page), tag, "Cancel puts the country and its tag back");
      await edit();
      await page.pick("country", "Ireland");
      await page.press(page.button("Save changes", page.dialog()!));
      assert.equal(tagOf(page), "");
      assert.match(country(page).parentElement!.textContent!, /Ireland/);
    } finally { await page.unmount(); server.restore(); }
  });
}

test("AC11, AC13: a blank country has no tag, and the save is refused at the field", async () => {
  const server = fakeServer({ lead: { ...LEAD, country: "", countrySource: "" } }), page = await mount();
  try {
    await page.pickLead();
    assert.equal(tagOf(page), "");
    await page.submit();
    assert.match(page.text(page.dialog()!), /Choose the player's country\./);
    assert.ok(!server.sent.some(item => item.method === "POST"), "nothing was sent");
  } finally { await page.unmount(); server.restore(); }
});
