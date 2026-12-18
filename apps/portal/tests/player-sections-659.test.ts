import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EagerPlayerDetailView as PlayerDetailView } from "./player-detail-eager-parts";
import { INTAKE_MAP, intakeSections } from "../src/lib/intake-fields";
import { detailTabs } from "../src/lib/player-detail";
import type { DetailTab, PlayerDetail } from "../src/lib/player-detail";
import { EDIT_TABS, PARTNERS_EDIT_KEY, editForm, editSpecs, editTabFor } from "../src/lib/player-edit";
import { PLAYER_SECTIONS, rowLabels } from "../src/lib/player-sections";
import type { GhlContact, GhlField } from "../src/lib/players";

/*
 * Issue #659: the Edit player modal has the same content as the Player detail page. The page's rows are read from the rendered markup, the modal's from its form, and the
 * expectations are written out here (not read from the registry), so a page row that is not editable in the modal, in the page's tab, fails this test.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-12-18T12:00:00.000Z");

/** The GHL location: every field of the intake map (the confirmed id, else a made-up one), and the profile fields the Assets and Overview rows read by name. */
const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const fields: GhlField[] = [];
for (const collection of INTAKE_MAP) for (const group of collection.groups) for (const spec of group.fields) {
  if (spec.standard) continue;
  const id = spec.id ?? `f-${slug(spec.label)}`;
  if (!fields.some(field => field.id === id)) fields.push({ id, name: spec.label, fieldKey: `contact.${slug(spec.label)}`, dataType: spec.kind === "date" ? "DATE" : spec.kind === "file" ? "FILE_UPLOAD" : "TEXT" } as GhlField);
}
fields.push({ id: "f-cv", name: "CV Link", dataType: "TEXT" } as GhlField, { id: "f-video", name: "Video Highlights Link", dataType: "TEXT" } as GhlField, { id: "f-countries", name: "Countries Preferred", dataType: "TEXT" } as GhlField);
const contact: GhlContact = { id: "c1", firstName: "Ann", lastName: "One", email: "ann@example.test", phone: "+447700900123", dateOfBirth: "2003-05-01", customFields: [{ id: "f-primary-position", value: "ST" }, { id: "f-cv", value: "https://example.test/cv" }] };

const detail: PlayerDetail = {
  player: { id: "c1", name: "Ann One", window: "Single", passportRegion: "EU", passportCountry: ["Spain"], positions: ["ST"], partners: ["Club A"], cvUrl: "https://example.test/cv", videoUrl: "", tmUrl: "", age: 23, preferredCountries: ["Poland"], club: "FC Test", paymentPlan: "", dateOfBirth: "2003-05-01", email: "ann@example.test", phone: "", programStatus: "", list: "active", level: "Semi pro", balance: { totalPrice: "1000", amountPaid: "400", nextDueDate: "2026-12-30" } },
  submission: { id: "s1", status: "approved", submittedAt: "2026-12-01T10:00:00.000Z" }, closer: { name: "Kim A." }, payment: null, pause: null,
  guardian: { name: "Pat One", relationship: "Parent", email: "pat@example.test", phone: "+44 1" }, cv: null, activity: [],
  nextAction: { kind: "none", title: "No pending action", description: "Nothing needs your attention for this player." },
  intake: intakeSections(contact, fields, "admin"),
} as unknown as PlayerDetail;
const form = editForm(editSpecs(contact, fields), [{ id: "p1", name: "Club A", archived: false }]);
const page = (tab: DetailTab) => renderToStaticMarkup(createElement(PlayerDetailView, { detail, now: NOW, tab, onTabChange: () => undefined, closedAtStart: [] }));
const pageRows = (tab: DetailTab) => [...page(tab).matchAll(/<dt>([^<]+)<\/dt>/g)].map(match => match[1]);
const modalLabels = (tab: string) => form.fields.filter(field => field.tab === tab).map(field => field.label);

/** The page rows that are not editable (a value computed from other records, or one the player or a workflow owns), written out so a new row has to be decided. */
const READ_ONLY = new Set(["Current Location", "Pathway", "Payment Status", "Balance", "Next due date", "Assigned Staff", "Guardian", "Filming guide"]);
/** The modal fields that edit each editable page row, in the page's tab. */
const EDITS: Record<string, string[]> = {
  "Date of Birth": ["Date of Birth"], "Position": ["Primary Position", "Secondary Position"], "Level": ["Application Playing Level"], "Passport": ["Passport Countries"], "Target Markets": ["Target Markets"],
  "CV": ["CV Link"], "Highlight video": ["Highlight Video"], "Transfermarkt": ["Transfermarkt"],
};

test("the modal's tabs are the page's editable tabs: same names, same order", () => {
  assert.deepEqual(EDIT_TABS.map(tab => [tab.value, tab.label]), [["overview", "Overview"], ["ghl", "GHL Details"], ["assets", "Assets"], ["opportunities", "Opportunities"]]);
  const pageTabs = detailTabs("admin").filter(tab => EDIT_TABS.some(entry => entry.value === tab.value));
  assert.deepEqual(EDIT_TABS.map(tab => tab.label), pageTabs.map(tab => tab.label), "the page's own tab names, in the page's order");
  assert.deepEqual(PLAYER_SECTIONS.map(section => section.tab).sort(), EDIT_TABS.map(tab => tab.value).sort(), "a section in the registry is a tab in the modal and the other way round");
});

test("every editable row of the page's Overview and Assets is a field of the modal, in the same tab, in the page's order; every other row is declared read only", () => {
  for (const tab of ["overview", "assets"] as const) {
    const rows = pageRows(tab);
    assert.ok(rows.length >= 3, `the ${tab} tab shows rows`);
    const expected = rows.flatMap(label => {
      if (READ_ONLY.has(label)) return [];
      assert.ok(EDITS[label], `the page row "${label}" on ${tab} is neither editable in the modal nor declared read only`);
      return EDITS[label];
    });
    assert.deepEqual(modalLabels(tab), expected, `${tab}: the modal lists the page's editable rows in the page's order`);
  }
  assert.deepEqual(pageRows("overview"), ["Date of Birth", "Position", "Level", "Passport", "Current Location", "Pathway", "Payment Status", "Balance", "Next due date", "Assigned Staff", "Target Markets", "Guardian"]);
});

/** GHL Details rows the page also shows on Overview or Assets: the modal edits each once, in that tab (the same GHL field), under the page's own row name. */
const SAME_FIELD_ELSEWHERE: Record<string, [label: string, tab: string]> = {
  "Date of birth": ["Date of Birth", "overview"], "Application Playing Level": ["Application Playing Level", "overview"], "Primary Position": ["Primary Position", "overview"], "Secondary Position": ["Secondary Position", "overview"],
  "Passport Countries": ["Passport Countries", "overview"], "Passports Held": ["Passport Countries", "overview"], "Preferred Countries": ["Target Markets", "overview"], "Transfermarkt Link": ["Transfermarkt", "assets"],
};

test("GHL Details: the shared rows and every intake row of the page are editable in the modal, once: in GHL Details, or in the tab that shows the same GHL field", () => {
  const rows = detail.intake!.flatMap(collection => collection.sections.flatMap(section => section.rows.map(entry => entry.label)));
  const shared = rowLabels("ghl");
  assert.deepEqual(shared, ["First Name", "Last Name", "Phone", "Email", "Instagram Handle"]);
  assert.deepEqual(modalLabels("ghl").slice(0, shared.length), shared, "the page's shared block comes first in the modal");
  // Files and the standard Country have no input in the modal.
  const notEditable = new Set(["CV Image Upload", "Country"]);
  const where = (label: string) => form.fields.find(field => field.label.toLowerCase() === label.toLowerCase());
  for (const label of new Set(rows)) {
    if (notEditable.has(label)) { assert.equal(where(label), undefined, `${label} is not editable`); continue; }
    const [modal, tab] = SAME_FIELD_ELSEWHERE[label] ?? [label, "ghl"];
    assert.equal(where(modal)?.tab, tab, `the page's GHL row "${label}" is "${modal}" in the modal's ${tab} tab`);
  }
  assert.equal(new Set(form.fields.map(field => field.key)).size, form.fields.length, "no field twice");
  assert.ok(modalLabels("ghl").length > 60, "the intake groups are all there");
});

test("the modal has the partners field in the Opportunities tab, where the page shows Partner access; the page has no Edit partners button", () => {
  const partners = form.fields.find(field => field.key === PARTNERS_EDIT_KEY);
  assert.deepEqual(partners && { tab: partners.tab, group: partners.group, kind: partners.kind, value: partners.value, names: partners.names }, { tab: "opportunities", group: "Partner access", kind: "partners", value: "p1", names: { p1: "Club A" } });
  const markup = page("opportunities");
  assert.match(markup, /<li class="ds-hub-chip">Club A<\/li>/, "the partners are still listed on the page");
  assert.doesNotMatch(markup, /Edit partners/);
});

test("the modal opens on the tab being viewed (Assets shows CV Link), and on Overview for a tab it does not have", () => {
  assert.equal(editTabFor("assets"), "assets");
  assert.ok(modalLabels(editTabFor("assets")).includes("CV Link"));
  for (const tab of ["overview", "ghl", "assets", "opportunities"]) assert.equal(editTabFor(tab), tab);
  for (const tab of ["activity", "social", "payments", "nonsense", ""]) assert.equal(editTabFor(tab), "overview");
});
