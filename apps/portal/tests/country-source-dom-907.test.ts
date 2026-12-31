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

/* PR #911, fix round 1: a country read from the phone follows the phone on the form, whether the closer changes it while the lead loads or after. */
const IRISH = { ...LEAD, phoneCountry: "ie", whatsappNational: "871234567", country: "IE", countrySource: "phone" };
/** What the closer sees: the phone, the country and its tag, the currency and the deadline's time zone. */
const seen = (page: Page) => {
  const phone = [...page.section("contact").querySelectorAll<HTMLElement>("dt")].find(item => item.textContent!.startsWith("WhatsApp number"))!;
  return { phone: phone.parentElement!.querySelector("dd")!.textContent, country: country(page).parentElement!.querySelector("dd")!.textContent, tag: tagOf(page),
    currency: document.body.querySelector<HTMLSelectElement>('select[name="currency"]')!.value, zone: /time zone \(([^)]+)\)/.exec(page.text())?.[1] ?? "" };
};
const US = { phone: "US +1 202 555 0147", country: "United States", tag: "from phone", currency: "USD", zone: "America/New York" };
const edit = (page: Page) => page.press(page.button("Edit", page.section("contact")));
const save = (page: Page) => page.press(page.button("Save changes", page.dialog()!));
const typePhone = (page: Page, national: string) => page.type(page.field("whatsapp_national", page.dialog()!), national);
/** A picked lead whose answer waits until `arrive`. */
async function loading(lead: Record<string, unknown>) {
  const answer = Promise.withResolvers<void>(), server = fakeServer({ lead, leadAfter: answer.promise }), page = await mount();
  await page.pickLead();
  return { page, arrive: async () => { answer.resolve(); await page.settle(80); }, leave: async () => { answer.resolve(); await page.unmount(); server.restore(); } };
}

test("a phone the closer saved while the lead loaded: the late answer never sets the country, currency or deadline of the lead's old phone", async () => {
  const { page, arrive, leave } = await loading(IRISH);
  try {
    await edit(page); await typePhone(page, "202 555 0147"); await save(page);
    await arrive();
    assert.deepEqual(seen(page), US);
  } finally { await leave(); }
});

test("the answer arrives while the closer is still typing the phone: the saved phone decides", async () => {
  const { page, arrive, leave } = await loading(IRISH);
  try {
    await edit(page); await typePhone(page, "20");
    await arrive();
    await typePhone(page, "202 555 0147"); await save(page);
    assert.deepEqual(seen(page), US);
  } finally { await leave(); }
});

test("a phone and a country the closer chose while the lead loaded: both stay", async () => {
  const { page, arrive, leave } = await loading(IRISH);
  try {
    await edit(page); await typePhone(page, "202 555 0147"); await page.pick("country", "Spain"); await save(page);
    await arrive();
    assert.deepEqual([seen(page).phone, seen(page).country, seen(page).tag], [US.phone, "Spain", ""]);
  } finally { await leave(); }
});

test("a residence answer stands whatever the closer does to the phone, while the lead loads or after", async () => {
  const { page, arrive, leave } = await loading({ ...IRISH, country: "DE", countrySource: "application" });
  try {
    await edit(page); await typePhone(page, "202 555 0147"); await save(page);
    await arrive();
    assert.deepEqual([seen(page).country, seen(page).tag], ["Germany", "from application"]);
    await edit(page); await typePhone(page, "416 555 0147"); await save(page);
    assert.deepEqual([seen(page).country, seen(page).tag], ["Germany", "from application"]);
  } finally { await leave(); }
});

test("after the lead loaded: a corrected phone moves the country read from it; Cancel moves nothing; a country the closer picked stays", async () => {
  const { page, arrive, leave } = await loading(IRISH);
  const toUsPhone = async () => {
    await page.press(page.dialog()!.querySelector("button.phone-country"));
    await page.press([...document.body.querySelectorAll("button.phone-country-option")].find(item => item.getAttribute("aria-label") === "United States +1"));
    await typePhone(page, "202 555 0147");
  };
  try {
    await arrive();
    const irish = seen(page);
    assert.deepEqual([irish.country, irish.tag, irish.currency, irish.zone], ["Ireland", "from phone", "EUR", "Europe/Dublin"]);
    await edit(page); await toUsPhone(); await page.press(page.button("Cancel", page.dialog()!));
    assert.deepEqual(seen(page), irish);
    await edit(page); await toUsPhone(); await save(page);
    assert.deepEqual(seen(page), US);
    await edit(page); await page.pick("country", "Spain"); await typePhone(page, "416 555 0147"); await save(page);
    assert.deepEqual([seen(page).country, seen(page).tag], ["Spain", ""]);
  } finally { await leave(); }
});
