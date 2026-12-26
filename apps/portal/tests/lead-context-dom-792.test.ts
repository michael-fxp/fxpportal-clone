import assert from "node:assert/strict";
import test from "node:test";
import { act } from "react";
import { DRAFT_KEY } from "../src/lib/onboarding";
import { LEAD, completeForm, fakeServer, mount, savedBody, window } from "./onboard-dom";
import type { Page } from "./onboard-dom";

/* Issue #792: the two sub-tabs of the Player section, in the real Onboard Player form. Fictional data only. */
const APPLICATION = [
  { title: "Contact", rows: [{ label: "Email", text: "ana.player@example.test" }] },
  { title: "Football background", rows: [{ label: "Current club", text: "Test Rovers" }, { label: "Video link", text: "https://video.example.test/ana", href: "https://video.example.test/ana" }, { label: "Playing style", text: "<b>Quick</b> [feet](https://evil.test)" }] },
];
const tabs = (page: Page) => [...page.container.querySelectorAll<HTMLElement>('#contact [role="tab"]')];
const tab = (page: Page, label: string) => tabs(page).find(item => item.textContent === label)!;
const selected = (page: Page) => tabs(page).find(item => item.getAttribute("aria-selected") === "true")?.textContent;
const panel = (page: Page) => page.container.querySelector<HTMLElement>('#contact [role="tabpanel"]:not([hidden])')!;
const drafts = () => window.localStorage.getItem(DRAFT_KEY) ?? "";

test("AC1, AC2, AC3: a picked lead shows two tabs; Confirm details is open with the editable fields; the other one is read only", async () => {
  const server = fakeServer({ application: APPLICATION }), page = await mount();
  try {
    await page.pickLead();
    assert.deepEqual(tabs(page).map(item => item.textContent), ["Confirm details", "From their application"]);
    assert.equal(selected(page), "Confirm details");
    for (const label of ["First name", "Last name", "Player's email address", "WhatsApp number", "Country", "Date of birth", "Passports", "Positions"]) assert.ok(panel(page).textContent!.includes(label), label);
    assert.ok(!panel(page).textContent!.includes("Test Rovers"));

    await page.press(tab(page, "From their application"));
    const shown = panel(page);
    assert.equal(tab(page, "From their application").getAttribute("aria-controls"), shown.id);
    assert.equal(shown.getAttribute("aria-labelledby"), tab(page, "From their application").id);
    assert.deepEqual([...shown.querySelectorAll("dt")].map(item => item.textContent), ["Email", "Current club", "Video link", "Playing style"]);
    assert.equal(shown.querySelectorAll("input, textarea, select, button, [contenteditable]").length, 0, "nothing to edit");
    const links = [...shown.querySelectorAll("a")];
    assert.deepEqual(links.map(link => [link.getAttribute("href"), link.getAttribute("rel")]), [["https://video.example.test/ana", "noopener noreferrer"]]);
    assert.ok(shown.textContent!.includes("<b>Quick</b> [feet](https://evil.test)"), "an answer is plain text");
    assert.ok(page.field("leadSearch", page.section("contact")), "the lead search stays above the tabs");

    await act(async () => { tab(page, "From their application").dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true })); });
    assert.equal(selected(page), "Confirm details", "the arrow keys move between the tabs");
    assert.equal(document.activeElement?.textContent, "Confirm details");
  } finally { await page.unmount(); server.restore(); }
});

test("AC6, AC11: the edited email is sent; the answers are in no draft and no submission", async () => {
  const server = fakeServer({ application: APPLICATION }), page = await mount();
  try {
    await completeForm(page, "full");
    await page.press(tab(page, "From their application"));
    await page.press(page.button("Edit", page.section("contact")));
    assert.equal(selected(page), "Confirm details", "Edit shows the tab it changes");
    await page.type(page.field("playerEmail", page.dialog()!), "ana.new@example.test");
    await page.press(page.button("Save changes", page.dialog()!));
    await page.settle(700);
    assert.match(drafts(), /ana\.new@example\.test/);
    assert.doesNotMatch(drafts(), /Test Rovers|video\.example|Quick|Football background/);
    await page.submit();
    const saved = savedBody(server);
    assert.equal(saved?.answers.playerEmail, "ana.new@example.test");
    assert.equal(saved?.setup?.leadContactId, LEAD.id);
    assert.deepEqual(saved?.fields, ["answers", "setup"]);
    assert.doesNotMatch(JSON.stringify(saved), /Test Rovers|video\.example|Quick|Football background|application"/);
  } finally { await page.unmount(); server.restore(); }
});

test("AC7: an error in the closed tab opens it, shows the error and puts focus on the field: found by the form, or by the server for a field on the page and one in the Edit window", async () => {
  const lead = fakeServer({ application: APPLICATION, lead: { ...LEAD, lastName: "" } }), page = await mount();
  try {
    await page.pickLead();
    await page.press(tab(page, "From their application"));
    await page.submit();
    assert.equal(selected(page), "Confirm details");
    assert.equal(page.dialog()?.contains(document.activeElement), true);
    assert.equal((document.activeElement as HTMLInputElement).name, "lastName");
    await page.press(page.button("Cancel", page.dialog()!));
    assert.ok(panel(page).querySelector(".is-error [role=alert]"), "the error stays in the summary of the open tab");
    await page.press(tab(page, "From their application"));
    assert.equal(selected(page), "From their application", "the closer can still go back to it");
  } finally { await page.unmount(); lead.restore(); }

  for (const [field, message] of [["passports", "Pick a passport country."], ["playerEmail", "Use another email address."]] as const) {
    const server = fakeServer({ application: APPLICATION, save: { status: 400, body: { error: "Check the answers.", fields: { [field]: message } } } }), form = await mount();
    try {
      await completeForm(form, "full");
      await form.press(tab(form, "From their application"));
      await form.submit(); await form.settle(80);
      assert.equal(selected(form), "Confirm details", field);
      const focused = document.activeElement as HTMLElement;
      assert.equal(focused.getAttribute("aria-invalid"), "true", field);
      assert.equal(form.dialog()?.contains(focused) ?? panel(form).contains(focused), true, field);
      assert.ok((form.dialog() ?? panel(form)).textContent!.includes(message), field);
    } finally { await form.unmount(); server.restore(); }
  }
});

test("AC8: without a lead there is no tab, and the fields are on the page as before", async () => {
  const server = fakeServer(), page = await mount();
  try {
    assert.equal(page.section("contact").querySelectorAll('[role="tab"], [role="tabpanel"]').length, 0);
    assert.ok(!page.text().includes("From their application"));
    await page.press(page.button("Add player details"));
    await page.type(page.field("firstName", page.dialog()!), "Typed");
    await page.press(page.button("Save changes", page.dialog()!));
    assert.ok(page.text(page.section("contact")).includes("Typed"));
    assert.ok(page.container.querySelector("#contact #passports, #contact [name=passports]"));
  } finally { await page.unmount(); server.restore(); }
});

test("AC10: lead A's answers go when lead B is picked or the lead is dropped, also when A's answer arrives late", async () => {
  const server = fakeServer(), base = globalThis.fetch, page = await mount();
  const waiting = new Map<string, (application: unknown) => Promise<void>>();
  const people = [{ id: "lead-a", firstName: "Ada", lastName: "Alpha", email: "ada@example.test" }, { id: "lead-b", firstName: "Bea", lastName: "Beta", email: "bea@example.test" }];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "https://portal.test");
    if (url.pathname === "/api/onboarding/contacts/lead") {
      const id = url.searchParams.get("id")!, person = people.find(item => item.id === id)!;
      return new Promise<Response>(resolve => waiting.set(id, async application => {
        await act(async () => { resolve(application ? Response.json({ lead: { ...LEAD, ...person }, application }) : Response.json({ error: "No." }, { status: 502 })); });
        await page.settle();
      }));
    }
    if (url.pathname.startsWith("/api/onboarding/contacts/")) return Response.json({ matches: people });
    return base(input, init);
  }) as typeof fetch;
  const club = (name: string) => [{ title: "Football background", rows: [{ label: "Current club", text: name }] }];
  const pick = async (name: string) => {
    await page.type(page.field("leadSearch"), `${name} `); await page.settle(1150);
    const match = [...document.body.querySelectorAll<HTMLElement>('.email-lookup [role="option"]')].find(item => item.textContent?.includes(name));
    assert.ok(match, `the search offers ${name}`);
    await act(async () => { match.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })); });
    await page.settle();
  };
  const contact = () => page.text(page.section("contact"));
  try {
    await pick("Ada");
    await page.press(tab(page, "From their application"));
    assert.match(contact(), /Loading their application/);
    await pick("Bea");
    assert.equal(selected(page), "Confirm details", "a new pick starts on Confirm details");
    await waiting.get("lead-a")!(club("Alpha Town"));
    assert.doesNotMatch(contact(), /Alpha Town/); assert.match(contact(), /Loading their application/);
    await waiting.get("lead-b")!(club("Beta City"));
    assert.match(contact(), /Beta City/); assert.doesNotMatch(contact(), /Alpha Town/);

    await pick("Ada");
    assert.doesNotMatch(contact(), /Beta City/, "B's answers go as soon as A is picked");
    await waiting.get("lead-a")!(undefined);
    assert.match(contact(), /Their application could not be loaded/, "a failed read says so");
    assert.match(contact(), /Ada/, "the names of the match still fill the form");

    await pick("Bea"); await waiting.get("lead-b")!([]);
    assert.match(contact(), /GHL has no answers from this lead/);

    await pick("Ada");
    await page.press(page.button("Not this lead"));
    await waiting.get("lead-a")!(club("Alpha Town"));
    assert.doesNotMatch(contact(), /Alpha Town|From their application/, "the lead was dropped while it loaded");
    assert.equal(tabs(page).length, 0);
  } finally { await page.unmount(); globalThis.fetch = base; server.restore(); }
});
