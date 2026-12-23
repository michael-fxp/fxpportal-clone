import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { INVOICE_COUNTRY_HINT, invoiceFill } from "../src/lib/invoice";
import type { InvoicePrefill } from "../src/lib/invoice";
import { GUARDIAN_PHONE_HINT, guardianPhonePrefill } from "../src/lib/guardian";
import { YOUTUBE_PREFILL_HINT, youtubePrefill } from "../src/lib/shortlist";
import { missingSources, slotsOf } from "../src/lib/prefill-sources";
import type { GhlField } from "../src/lib/players";
import { invoiceGhlValues, invoicePrefill } from "../src/server/invoice-details";
import { withGhlPhone } from "../src/server/guardian";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { InvoiceDetailsScreen } from "../src/components/invoice-details-screen";
import { GuardianCard } from "../src/components/guardian-card";
import { YoutubeLinkField } from "../src/components/youtube-link-field";
import { openPortalDb } from "./portal-db";

/* Issue #455 PR 4: the invoice address (player payer) and parent country (parent payer), the guardian phone and the YouTube link, from GHL. Read only: nothing is written to GHL. */
Object.assign(globalThis, { React });

type FixtureField = { key: string; name: string; type: string };
const FIELDS: GhlField[] = (JSON.parse(readFileSync(new URL("./fixtures/ghl-fields.json", import.meta.url), "utf8")) as FixtureField[])
  .map(field => ({ id: field.key, name: field.name, fieldKey: field.key, dataType: field.type }));
const contactWith = (values: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id: "contact-455", customFields: Object.entries(values).map(([id, value]) => ({ id, value })), ...extra });
const BASE: InvoicePrefill = { legalName: "Pat Player", email: "pat@example.test", country: "PH" };
const ADDRESS = { street: "12  Rizal Street", city: "Makati", postcode: "1200", parentCountry: "Spain" };
/** Issue #686: the #455 GHL rules, with no closer Billing details and an adult player (the parent rule then needs a matching country). */
const invoiceGhlFill = (prefill: InvoicePrefill, payerKind: string | null, ghl: typeof ADDRESS) => invoiceFill(prefill, { payerKind, billing: null, ghl, playerMinor: false });
const quietly = async <T>(work: () => Promise<T> | T) => { const warn = console.warn, error = console.error, lines: string[] = []; console.warn = (line: string) => { lines.push(line); }; console.error = (line: string) => { lines.push(line); };
  try { return { value: await work(), lines }; } finally { console.warn = warn; console.error = error; } };

test("the new slots are in the sources table and the field list has every GHL name", () => {
  assert.deepEqual(slotsOf("invoice"), ["invoiceStreet", "invoiceCity", "invoicePostcode", "parentCountry"]);
  assert.deepEqual(slotsOf("guardian"), ["parentPhone"]);
  assert.ok(slotsOf("footage").includes("youtubeLink"));
  for (const form of ["invoice", "guardian", "footage"] as const) assert.deepEqual(missingSources(FIELDS, form), [], form);
});

/* ---------- Invoice details ---------- */

test("invoice, player payer: street, city and postcode fill from the standard address; the country, name and email stay as D1 has them", () => {
  const { prefill, invalid } = invoiceGhlFill(BASE, "player", ADDRESS);
  assert.deepEqual(prefill, { ...BASE, street: "12 Rizal Street", city: "Makati", postcode: "1200", sources: { street: "application", city: "application", postcode: "application" } });
  assert.deepEqual(invalid, []);
});

test("invoice, parent payer in another country: the address stays empty, only the country fills from Parent Country of Residence (name to ISO)", () => {
  const { prefill, invalid } = invoiceGhlFill(BASE, "parent", ADDRESS);
  assert.deepEqual(prefill, { ...BASE, country: "ES", sources: { country: "application" } });
  assert.equal(prefill.street, undefined, "never the player's address for a parent in another country (#686)");
  assert.deepEqual(invalid, []);
  assert.deepEqual(invoiceGhlFill(BASE, "parent", { ...ADDRESS, parentCountry: "es" }).prefill.country, "ES", "a code reads too");
  assert.deepEqual(invoiceGhlFill(BASE, "parent", { ...ADDRESS, parentCountry: "" }).prefill, BASE, "blank: the offer's country stays, no hint");
});

test("invoice, another payer: nothing from GHL", () => {
  assert.deepEqual(invoiceGhlFill(BASE, "other", ADDRESS), { prefill: BASE, invalid: [] });
  assert.deepEqual(invoiceGhlFill(BASE, null, ADDRESS), { prefill: BASE, invalid: [] });
});

test("invoice: an unreadable parent country keeps the offer's country, sets the hint and is logged by slot name; an over-long address part is left out", () => {
  const { prefill, invalid } = invoiceGhlFill(BASE, "parent", { ...ADDRESS, parentCountry: "Atlantis Secret" });
  assert.deepEqual(prefill, { ...BASE, countryHint: true });
  assert.deepEqual(invalid, ["parentCountry"]);
  const long = invoiceGhlFill(BASE, "player", { ...ADDRESS, postcode: "9".repeat(31) });
  assert.deepEqual([long.prefill.postcode, long.invalid], [undefined, ["invoicePostcode"]]);
});

test("invoice: values already there are never overwritten", () => {
  const saved: InvoicePrefill = { ...BASE, street: "Typed street", city: "Typed city", postcode: "T1" };
  assert.deepEqual(invoiceGhlFill(saved, "player", ADDRESS).prefill, saved);
});

test("invoice screen: GHL fields show the source label, the country hint shows under Country", () => {
  const filled = invoiceGhlFill(BASE, "player", ADDRESS).prefill;
  // Issue #686: every field is known, so the screen opens on the summary; each GHL value keeps its label there.
  const html = renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: filled, invoicing: false }));
  assert.match(html, /12 Rizal Street/);
  assert.equal(html.match(/from application/g)?.length, 3);
  const gap = invoiceGhlFill(BASE, "player", { ...ADDRESS, postcode: "" }).prefill;
  const form = renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: gap, invoicing: false }));
  assert.match(form, /value="12 Rizal Street"/, "with a gap, the full form");
  assert.equal(form.match(/from application/g)?.length, 2);
  const hinted = renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: invoiceGhlFill(BASE, "parent", { ...ADDRESS, parentCountry: "Atlantis" }).prefill, invoicing: false }));
  assert.match(hinted, new RegExp(INVOICE_COUNTRY_HINT));
  assert.doesNotMatch(hinted, /from application/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(InvoiceDetailsScreen, { prefill: BASE, invoicing: false })), /from application|Unrecognised/);
});

test("invoiceGhlValues reads the standard address and Parent Country of Residence", () => {
  const contact = contactWith({ "contact.parent_country_of_residence": "Spain" }, { address1: " 12 Rizal Street ", city: "Makati", postalCode: 1200 });
  assert.deepEqual(invoiceGhlValues(contact, FIELDS), { street: "12 Rizal Street", city: "Makati", postcode: "1200", parentCountry: "Spain" });
});

/* GHL read live, then the D1 copy when GHL fails. */
const STATE = "proof_uploaded" as const, SUB = seedSubmissionId(STATE), ME = `seed-pay-${STATE}`, CONTACT = "cv-stub-455";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const ghlConfig = (fetchImpl: typeof fetch): (() => Promise<GhlConfig>) => async () => ({ token: "t", locationId: "loc", contactType: "customer", readOnly: true, fetchImpl });

async function invoiceDb(payerKind: "player" | "parent") {
  const opened = await openPortalDb(), { database } = opened;
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql(STATE, { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-30" }));
  await database.batch([
    database.prepare("DELETE FROM invoice_details WHERE submission_id = ?").bind(SUB),
    database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = ? WHERE id = ?").bind(CONTACT, SUB),
    database.prepare("UPDATE payment_plans SET payer_kind = ?, country = 'PH' WHERE submission_id = ?").bind(payerKind, SUB),
  ]);
  return opened;
}
const COPY = { id: CONTACT, address1: "From the copy 1", city: "Copy City", postalCode: "C0PY", custom: { "contact.parent_country_of_residence": "France" } };
async function storeCopy(database: D1Database) {
  await database.batch([
    database.prepare("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at) VALUES (?, 'Pat', 'Player', 'pat@example.test', 'active', '{}', ?, '2026-11-18T00:00:00Z', 'test', '2026-11-18T00:00:00Z', '2026-11-18T00:00:00Z')")
      .bind(CONTACT, JSON.stringify(COPY)),
    database.prepare("INSERT INTO ghl_fields (id, field_key, name, data_type, updated_at) VALUES ('pcr-id', 'contact.parent_country_of_residence', 'Parent Country of Residence', 'TEXT', '2026-11-18T00:00:00Z')"),
  ]);
}

test("invoice prefill: GHL live first; when GHL fails, the D1 contact copy; never a GHL write", async () => {
  const { proxy, database } = await invoiceDb("player");
  try {
    await storeCopy(database);
    const calls: string[] = [];
    const live: typeof fetch = async (input, init) => {
      const url = String(input); calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.includes("/customFields")) return Response.json({ customFields: [{ id: "pcr-id", name: "Parent Country of Residence", fieldKey: "contact.parent_country_of_residence", dataType: "TEXT" }] });
      return Response.json({ contact: { id: CONTACT, address1: "Live Street 5", city: "Live City", postalCode: "L1VE", customFields: [] } });
    };
    resetFieldCache();
    const fromGhl = await quietly(() => invoicePrefill(database, ME, ghlConfig(live)));
    assert.deepEqual([fromGhl.value?.street, fromGhl.value?.city, fromGhl.value?.postcode], ["Live Street 5", "Live City", "L1VE"]);
    assert.ok(calls.every(call => call.startsWith("GET ")), "reads only");

    resetFieldCache();
    const down: typeof fetch = async () => { throw new Error("GHL down"); };
    const fallback = await quietly(() => invoicePrefill(database, ME, ghlConfig(down)));
    assert.deepEqual([fallback.value?.street, fallback.value?.city, fallback.value?.postcode], ["From the copy 1", "Copy City", "C0PY"], "the D1 copy");
    assert.ok(fallback.lines.some(line => line.includes("invoice_prefill_ghl_unavailable")));
    assert.equal(fallback.value?.legalName, "Pat Payer", "the D1 name stays");

    // Without GHL config (the existing callers), the D1 prefill is unchanged.
    assert.equal((await invoicePrefill(database, ME))?.street, undefined);
  } finally { resetFieldCache(); await proxy.dispose(); }
});

test("invoice prefill, parent payer: the country from the D1 copy when GHL fails, the address left empty; logs hold slot names only", async () => {
  const { proxy, database } = await invoiceDb("parent");
  try {
    await storeCopy(database);
    resetFieldCache();
    const { value } = await quietly(() => invoicePrefill(database, ME, ghlConfig(async () => { throw new Error("GHL down"); })));
    assert.deepEqual([value?.country, value?.street, value?.sources], ["FR", undefined, { country: "application" }]);

    await database.prepare("UPDATE player_contacts SET contact_json = ? WHERE contact_id = ?").bind(JSON.stringify({ ...COPY, custom: { "contact.parent_country_of_residence": "Secret Nowhere" } }), CONTACT).run();
    resetFieldCache();
    const bad = await quietly(() => invoicePrefill(database, ME, ghlConfig(async () => { throw new Error("GHL down"); })));
    assert.deepEqual([bad.value?.country, bad.value?.countryHint], ["PH", true]);
    assert.ok(bad.lines.some(line => line === JSON.stringify({ event: "prefill_invalid", form: "invoice", slots: ["parentCountry"] })));
    assert.ok(!bad.lines.join("\n").includes("Secret"), "never the value");
  } finally { resetFieldCache(); await proxy.dispose(); }
});

/* ---------- Guardian phone ---------- */

test("guardian phone: Parent Phone Number in E.164 when valid; an invalid one is left out with the hint", async () => {
  assert.deepEqual(guardianPhonePrefill("+44 7700 900123"), { phone: "+447700900123" });
  assert.deepEqual(guardianPhonePrefill("07700 900123"), { invalid: true }, "no dialling code");
  assert.deepEqual(guardianPhonePrefill("+44 12"), { invalid: true }, "too short");
  assert.deepEqual(guardianPhonePrefill("  "), {});

  const valid = await quietly(() => withGhlPhone({ name: "Ann", email: "ann@example.test" }, contactWith({ "contact.parent_phone_number": "+447700900123" }), FIELDS));
  assert.deepEqual(valid.value, { name: "Ann", email: "ann@example.test", phone: "+447700900123" });
  assert.deepEqual(valid.lines, []);
  const invalid = await quietly(() => withGhlPhone(null, contactWith({ "contact.parent_phone_number": "0912 SECRET" }), FIELDS));
  assert.deepEqual(invalid.value, { name: "", email: "", phoneHint: true });
  assert.deepEqual(invalid.lines, [JSON.stringify({ event: "prefill_invalid", form: "guardian", slots: ["parentPhone"] })]);
  assert.equal((await quietly(() => withGhlPhone(null, contactWith({}), FIELDS))).value, null, "nothing in GHL: no prefill");

  const card = (state: Parameters<typeof GuardianCard>[0]["state"]) => renderToStaticMarkup(createElement(GuardianCard, { state }));
  const filled = card({ access: "eligible", saved: null, prefill: valid.value });
  assert.match(filled, /value="7700900123"/);
  assert.match(filled, /from application/);
  const hinted = card({ access: "eligible", saved: null, prefill: invalid.value });
  assert.match(hinted, new RegExp(GUARDIAN_PHONE_HINT));
  assert.doesNotMatch(hinted, /from application/);
});

test("guardian phone: a saved guardian is never overwritten", () => {
  const html = renderToStaticMarkup(createElement(GuardianCard, { state: { access: "eligible", saved: { name: "Saved", email: "s@example.test", phone: "+639171234567", relationship: "Parent" }, prefill: { name: "", email: "", phone: "+447700900123" } } }));
  assert.match(html, /value="9171234567"/);
  assert.doesNotMatch(html, /7700900123|from application/);
});

/* ---------- YouTube link ---------- */

test("YouTube: the application's link fills the box normalised when it passes the rule; any other link leaves it empty with the hint; a saved link wins", () => {
  assert.deepEqual(youtubePrefill("", "https://youtu.be/dQw4w9WgXcQ"), { url: "", prefill: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
  assert.deepEqual(youtubePrefill("", "https://vimeo.com/123"), { url: "", invalid: true });
  assert.deepEqual(youtubePrefill("", "  "), { url: "" });
  const saved = "https://www.youtube.com/watch?v=aaaaaaaaaaa";
  assert.deepEqual(youtubePrefill(saved, "https://youtu.be/dQw4w9WgXcQ"), { url: saved }, "never over a saved link");

  const filled = renderToStaticMarkup(createElement(YoutubeLinkField, { url: "", prefill: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }));
  assert.match(filled, /value="https:\/\/www.youtube.com\/watch\?v=dQw4w9WgXcQ"/);
  assert.match(filled, /from application/);
  const hinted = renderToStaticMarkup(createElement(YoutubeLinkField, { url: "", invalid: true }));
  assert.match(hinted, new RegExp(YOUTUBE_PREFILL_HINT.slice(0, 40)));
  assert.match(hinted, /value=""/);
  const kept = renderToStaticMarkup(createElement(YoutubeLinkField, { url: saved }));
  assert.doesNotMatch(kept, /from application|Unrecognised/);
});
