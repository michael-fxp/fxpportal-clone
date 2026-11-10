import assert from "node:assert/strict";
import test from "node:test";
import { chunkByBytes, fieldOfRow, fromCopy, parseCopy, sameCopy, toCopy } from "../src/lib/ghl-contact";
import { mapPlayerDetail, matchFieldDefs } from "../src/lib/players";
import type { GhlContact, GhlField } from "../src/lib/players";

/* Plan 0084: the pure copy of a GHL contact (src/lib/ghl-contact.ts). Names are made up. */
const fields: GhlField[] = [
  { id: "f-ps", name: "Program Status", fieldKey: "contact.program_status", dataType: "MULTIPLE_OPTIONS" },
  { id: "f-pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" },
  { id: "f-cv", name: "Approved CV Link", fieldKey: "contact.approved_cv_link", dataType: "TEXT" },
  { id: "f-pass", name: "Passports Held", fieldKey: "contact.passports_held", dataType: "TEXT" },
  { id: "f-cc", name: "Countries Preferred", fieldKey: "contact.countries_preferred", dataType: "LARGE_TEXT" },
];
const contact = {
  id: "c1", type: "customer", firstName: "Ann", lastName: "One", contactName: "ann one", email: "ann@example.test", phone: "+10000000000", dateOfBirth: 1104537600000,
  tags: ["pro_pathway"], dateUpdated: "2026-11-01T00:00:00Z", lastActivity: 1, followers: ["u1"], searchAfter: [1, "x"], dndSettings: { email: { status: "active" } },
  customFields: [{ id: "f-ps", value: ["Active"] }, { id: "f-pp", value: ["CB (3/4)"] }, { id: "f-cv", value: "https://example.com/cv.pdf" }, { id: "f-pass", value: "Spain, Brazil" },
    { id: "f-cc", value: "Germany\nItaly" }, { id: "f-gone", value: "kept by id" }],
} as unknown as GhlContact;

test("toCopy: custom fields by key, an unknown id kept under its id, searchAfter dropped, every standard field kept", () => {
  const copy = toCopy(contact, fields);
  assert.deepEqual(copy.custom, { "contact.program_status": ["Active"], "contact.primary_position": ["CB (3/4)"], "contact.approved_cv_link": "https://example.com/cv.pdf",
    "contact.passports_held": "Spain, Brazil", "contact.countries_preferred": "Germany\nItaly", "f-gone": "kept by id" });
  assert.equal("searchAfter" in copy, false);
  assert.equal("customFields" in copy, false);
  for (const key of ["firstName", "dateOfBirth", "dndSettings", "dateUpdated", "followers", "phone", "tags"]) assert.ok(key in copy, key);
  assert.deepEqual(toCopy(contact, []).custom["f-cv"], "https://example.com/cv.pdf", "no field list: every value by id");
});

test("fromCopy(toCopy(c)) maps to the same Player Detail as the contact itself, and survives a JSON round trip", () => {
  const defs = matchFieldDefs(fields);
  const stored = parseCopy(JSON.stringify(toCopy(contact, fields)))!;
  assert.deepEqual(mapPlayerDetail(fromCopy(stored, fields), defs), mapPlayerDetail(contact, defs));
  assert.deepEqual(mapPlayerDetail(fromCopy(stored, fields.map(field => fieldOfRow({ id: field.id, field_key: field.fieldKey!, name: field.name!, data_type: field.dataType! }))), defs), mapPlayerDetail(contact, defs), "from ghl_fields rows");
  const string = { ...contact, dateOfBirth: "2005-01-01" } as GhlContact;
  assert.equal(mapPlayerDetail(fromCopy(toCopy(string, fields), fields), defs).dateOfBirth, "2005-01-01", "a string date of birth too");
});

test("parseCopy: '{}', empty, broken or id-less text is no copy", () => {
  for (const text of ["{}", "", null, undefined, "not json", "[]", "{\"custom\":{}}"]) assert.equal(parseCopy(text), null, String(text));
  assert.deepEqual(parseCopy("{\"id\":\"c1\"}"), { id: "c1", custom: {} });
});

test("sameCopy: ignores dateUpdated, lastActivity and followers and key order; a custom field or a name change counts; no copy never equals one", () => {
  const a = toCopy(contact, fields);
  const volatile = toCopy({ ...contact, dateUpdated: "2026-11-09T00:00:00Z", lastActivity: 99, followers: [] } as GhlContact, fields);
  assert.equal(sameCopy(a, volatile), true);
  const reordered = parseCopy(JSON.stringify(Object.fromEntries(Object.entries(a).reverse())));
  assert.equal(sameCopy(a, reordered), true);
  const custom = toCopy({ ...contact, customFields: [...(contact.customFields ?? []).slice(0, 2), { id: "f-cv", value: "https://example.com/new.pdf" }] } as GhlContact, fields);
  assert.equal(sameCopy(a, custom), false);
  assert.equal(sameCopy(a, toCopy({ ...contact, lastName: "Two" } as GhlContact, fields)), false);
  assert.equal(sameCopy(null, a), false);
  assert.equal(sameCopy(null, null), true);
});

test("chunkByBytes: every chunk's JSON under the limit, order kept, an item over the limit alone is set aside", () => {
  const items = Array.from({ length: 30 }, (_, index) => ({ id: `c${index}`, notes: "x".repeat(index === 7 ? 5_000 : 300) }));
  const { chunks, tooLarge } = chunkByBytes(items, 2_000);
  assert.deepEqual(tooLarge.map(item => item.id), ["c7"]);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) assert.ok(new TextEncoder().encode(JSON.stringify(chunk)).length <= 2_000);
  assert.deepEqual(chunks.flat().map(item => item.id), items.filter(item => item.id !== "c7").map(item => item.id));
  assert.deepEqual(chunkByBytes([], 10), { chunks: [], tooLarge: [] });
  const multibyte = Array.from({ length: 10 }, () => ({ name: "é".repeat(200) }));
  for (const chunk of chunkByBytes(multibyte, 1_000).chunks) assert.ok(new TextEncoder().encode(JSON.stringify(chunk)).length <= 1_000, "bytes, not characters");
});
