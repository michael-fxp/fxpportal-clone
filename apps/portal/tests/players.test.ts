import assert from "node:assert/strict";
import test from "node:test";
import { mapPlayer, matchFieldDefs, planFromGhl, safeUrl, tabFilters, toList } from "../src/lib/players";
import { GhlError, listPlayers, resetFieldCache } from "../src/server/ghl";

const fields = [
  { id: "ps", name: "Program Status", fieldKey: "contact.program_status" },
  { id: "pc", name: "Passport Countries", fieldKey: "contact.passport_countries" },
  { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position" },
  { id: "sp", name: "Secondary Position", fieldKey: "contact.secondary_position" },
  { id: "cv", name: "Approved CV Link", fieldKey: "contact.approved_cv_link" },
  { id: "cv2", name: "CV Link", fieldKey: "contact.cv_link" },
  { id: "vd", name: "Video Highlight", fieldKey: "contact.video_highlight" },
  { id: "tm", name: "Transfermarkt Link", fieldKey: "contact.transfermarkt_link" },
  { id: "pa", name: "Partner Access", fieldKey: "contact.partner_access" },
  { id: "x", name: "Unrelated", fieldKey: "contact.unrelated" },
];
const defs = matchFieldDefs(fields);

test("fields match by label with the best alias first", () => {
  assert.equal(defs.programStatus[0].id, "ps");
  assert.equal(defs.passportCountry[0].id, "pc");
  assert.deepEqual(defs.cvUrl.map(f => f.id), ["cv", "cv2"]);
  assert.equal(matchFieldDefs([{ id: "q", name: "Additional Info > Transfermarkt Link" }]).tmUrl[0].id, "q");
});

test("tab filters use Program Status and tags", () => {
  assert.deepEqual(tabFilters("paused", defs), [{ field: "customFields.ps", operator: "eq", value: "Pause" }]);
  assert.deepEqual(tabFilters("completed", defs), [{ field: "tags", operator: "contains", value: "program_completed" }]);
  assert.deepEqual(tabFilters("onboarding", defs).map(f => `${f.field}:${f.operator}:${f.value ?? ""}`), ["tags:contains:pro_pathway", "tags:not_contains:shortlist_completed", "customFields.ps:not_exists:"]);
  assert.deepEqual(tabFilters("active", defs).map(f => `${f.field}:${f.operator}:${f.value ?? ""}`), ["tags:contains:pro_pathway", "tags:contains:shortlist_completed", "tags:not_contains:program_completed", "customFields.ps:not_eq:Pause"]);
  assert.throws(() => tabFilters("active", matchFieldDefs([])), /Program Status/);
});


test("contacts map to rows; only http(s) links are kept", () => {
  const player = mapPlayer({ id: "1", contactName: "andrea magaton", customFields: [
    { id: "pc", value: ["Italian"] }, { id: "pp", value: "CDM (6)" }, { id: "sp", value: "LB (5), CDM (6)" },
    { id: "cv", value: "https://example.test/cv" }, { id: "vd", value: "javascript:alert(1)" }, { id: "pa", value: "Club A; Club B" },
  ] }, defs);
  assert.equal(player.name, "Andrea Magaton"); assert.equal(player.passportRegion, "EU"); assert.deepEqual(player.passportCountry, ["Italian"]);
  assert.deepEqual(player.positions, ["CDM", "LB"]); assert.deepEqual(player.partners, ["Club A", "Club B"]);
  assert.equal(player.cvUrl, "https://example.test/cv"); assert.equal(player.videoUrl, ""); assert.equal(player.tmUrl, "");
  assert.equal(mapPlayer({ id: "2", firstName: "A", lastName: "B" }, defs).name, "A B");
  assert.equal(mapPlayer({ id: "3", contactName: "Jean-Luc O'neil McDonald" }, defs).name, "Jean-Luc O'neil McDonald", "mixed-case names are kept");
  assert.equal(mapPlayer({ id: "4", customFields: [{ id: "pc", value: "South Africa" }] }, defs).passportRegion, "Non-EU");
  assert.equal(mapPlayer({ id: "5", customFields: [{ id: "pc", value: "Italian, USA" }] }, defs).passportRegion, "EU");
  assert.equal(mapPlayer({ id: "6" }, defs).passportRegion, "");
  assert.equal(safeUrl("ftp://x"), ""); assert.deepEqual(toList(""), []);
});

test("listPlayers pages through GHL with server-side filters and survives a 429", async () => {
  resetFieldCache();
  const calls: { path: string; body?: Record<string, unknown> }[] = [];
  let limited = true;
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const path = String(input).replace("https://services.leadconnectorhq.com", "");
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    assert.match(String((init?.headers as Record<string, string>).Authorization), /^Bearer secret$/);
    if (path.startsWith("/locations/")) return Response.json({ customFields: fields });
    if (limited) { limited = false; return new Response("slow down", { status: 429 }); }
    return Response.json({ total: 61, contacts: [{ id: "a", contactName: "A" }, { id: "b", contactName: "B" }] });
  }) as unknown as typeof fetch;
  const result = await listPlayers({ token: "secret", locationId: "loc", contactType: "customer", fetchImpl }, { tab: "paused", page: 3, pageSize: 25, q: " yoon " });
  assert.deepEqual(result, { rows: result.rows, total: 61, page: 3, pageSize: 25 }); assert.equal(result.rows.length, 2);
  const search = calls.filter(call => call.path === "/contacts/search").at(-1)!.body!;
  assert.equal(search.page, 3); assert.equal(search.pageLimit, 25); assert.equal(search.query, "yoon"); assert.equal(search.locationId, "loc");
  assert.deepEqual(search.filters, [{ field: "type", operator: "eq", value: "customer" }, { field: "customFields.ps", operator: "eq", value: "Pause" }]);
  assert.equal(calls.filter(call => call.path === "/contacts/search").length, 2, "retried once after 429");
  assert.equal(calls.filter(call => call.path.startsWith("/locations/")).length, 1);
  await listPlayers({ token: "secret", locationId: "loc", contactType: "customer", fetchImpl }, { tab: "active", page: 1, pageSize: 500 });
  assert.equal(calls.filter(call => call.path.startsWith("/locations/")).length, 1, "field definitions are cached");
  assert.equal(calls.at(-1)!.body!.pageLimit, 100, "page size is capped at 100");
});

test("GHL failures become a generic error without details", async () => {
  resetFieldCache();
  const fetchImpl = (async () => new Response("internal details", { status: 403 })) as unknown as typeof fetch;
  await assert.rejects(listPlayers({ token: "t", locationId: "l", contactType: "customer", fetchImpl }, { tab: "active", page: 1, pageSize: 25 }), (error: unknown) => error instanceof GhlError && !error.message.includes("internal") && error.status === 502);
});

import { ageFrom, countAdvanced, isFreeAgent, draftFromFilters, filtersFromDraft, filtersToParams, hasAdvanced, matchesAdvanced } from "../src/lib/players";
import type { Player } from "../src/lib/players";

const base: Player = { paymentPlan: "", id: "1", name: "A", window: "Single", passportRegion: "EU", passportCountry: ["Italian", "USA"], positions: ["CB", "LB"], partners: ["Club A"], cvUrl: "", videoUrl: "", tmUrl: "https://t.test", age: 20, preferredCountries: ["Spain", "Germany"], club: "" };

test("age is whole years and ignores bad dates", () => {
  const now = new Date("2026-10-21T00:00:00Z");
  assert.equal(ageFrom("2006-10-21", now), 20); assert.equal(ageFrom("2006-10-22", now), 19); assert.equal(ageFrom("2006-10-21T12:00:00.000Z", now), 20);
  assert.equal(ageFrom(Date.UTC(2006, 9, 21), now), 20, "epoch milliseconds"); assert.equal(ageFrom(Date.UTC(2006, 9, 22), now), 19);
  assert.equal(ageFrom("", now), null); assert.equal(ageFrom(null, now), null); assert.equal(ageFrom("nope", now), null); assert.equal(ageFrom("2030-01-01", now), null);
});

test("advanced filters: each group, any-match lists, and nothing set matches all", () => {
  assert.equal(hasAdvanced({}), false); assert.equal(matchesAdvanced(base, {}), true);
  assert.equal(matchesAdvanced(base, { countries: ["italy", "France"] }), false, "Italy is not Italian");
  assert.equal(matchesAdvanced(base, { countries: ["Italian"] }), true); assert.equal(matchesAdvanced(base, { countries: ["usa", "x"] }), true);
  assert.equal(matchesAdvanced(base, { partners: ["club a"] }), true); assert.equal(matchesAdvanced(base, { partners: ["Club"] }), false, "partners match exactly");
  assert.equal(matchesAdvanced(base, { preferred: ["spain"] }), true); assert.equal(matchesAdvanced(base, { positions: ["GK", "LB"] }), true); assert.equal(matchesAdvanced(base, { positions: ["GK"] }), false);
  assert.equal(matchesAdvanced(base, { ageMin: 18, ageMax: 23 }), true); assert.equal(matchesAdvanced(base, { ageMin: 21 }), false); assert.equal(matchesAdvanced({ ...base, age: null }, { ageMin: 18 }), false);
  assert.equal(matchesAdvanced(base, { tm: true }), true); assert.equal(matchesAdvanced(base, { tm: false }), false);
  assert.equal(matchesAdvanced(base, { club: "free_agent" }), true); assert.equal(matchesAdvanced(base, { club: "signed" }), false); assert.equal(matchesAdvanced({ ...base, club: "FC" }, { club: "signed" }), true);
  assert.equal(matchesAdvanced(base, { status: "EU" }), true); assert.equal(matchesAdvanced(base, { status: "Non-EU" }), false);
  assert.equal(matchesAdvanced(base, { status: "EU", positions: ["GK"] }), false, "all groups must match");
});

test("club text: blanks and placeholders are free agents", () => {
  for (const text of ["", " ", "N/A", "n/a", "Free Agent", "free agent", "No club", "No one", "None", "Currently unattached", "-"]) assert.equal(isFreeAgent(text), true, text);
  for (const text of ["RIASA", "FC Porto", "Newcastle Jets U21", "Nova Scotia FC"]) assert.equal(isFreeAgent(text), false, text);
});

test("filter draft round-trips and only switched-on groups apply", () => {
  const filters = { countries: ["Italian"], ageMin: 18, ageMax: 23, tm: true, club: "signed" as const, status: "EU" as const, positions: ["CB" as const] };
  assert.deepEqual(filtersFromDraft(draftFromFilters(filters)), filters);
  const draft = draftFromFilters({}); draft.countries = ["x"]; draft.positions = ["cb", "banana", "CB"]; draft.on.positions = true; draft.club = "signed";
  assert.deepEqual(filtersFromDraft(draft), { positions: ["CB"] }, "off groups and unknown positions are dropped");
  draft.age = [23, 18]; draft.on.age = true; assert.deepEqual([filtersFromDraft(draft).ageMin, filtersFromDraft(draft).ageMax], [18, 23], "reversed age range is ordered");
  assert.equal(countAdvanced({ ageMin: 18, ageMax: 23, countries: ["x"], tm: false }), 3);
});

test("filters serialise to query params", () => {
  const params = filtersToParams({ countries: ["A", "B"], ageMin: 18, tm: false, status: "Non-EU" });
  assert.deepEqual(params.getAll("countries"), ["A", "B"]); assert.equal(params.get("ageMin"), "18"); assert.equal(params.get("ageMax"), null); assert.equal(params.get("tm"), "0"); assert.equal(params.get("status"), "Non-EU");
});

test("with advanced filters the tab is loaded, filtered and paged in memory", async () => {
  resetFieldCache();
  const contacts = Array.from({ length: 130 }, (_, index) => ({ id: `c${index}`, contactName: `P${index}`, dateOfBirth: index % 2 ? "2006-01-01" : "1990-01-01", customFields: [{ id: "pp", value: "CB (3/4)" }] }));
  const pages: number[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const path = String(input).replace("https://services.leadconnectorhq.com", "");
    if (path.startsWith("/locations/")) return Response.json({ customFields: fields });
    const body = JSON.parse(String(init?.body)); pages.push(body.page);
    return Response.json({ total: contacts.length, contacts: contacts.slice((body.page - 1) * body.pageLimit, body.page * body.pageLimit) });
  }) as unknown as typeof fetch;
  const config = { token: "t", locationId: "l", contactType: "customer", fetchImpl };
  const result = await listPlayers(config, { tab: "active", page: 2, pageSize: 25, advanced: { ageMin: 18, ageMax: 23, positions: ["CB"] } });
  assert.deepEqual(pages, [1, 2], "all GHL pages were read, then it stopped");
  assert.equal(result.total, 65); assert.equal(result.rows.length, 25); assert.equal(result.page, 2);
  assert.ok(result.rows.every(row => row.age !== null && row.age <= 23));
  const last = await listPlayers(config, { tab: "active", page: 3, pageSize: 25, advanced: { ageMin: 18, ageMax: 23 } });
  assert.equal(last.rows.length, 15, "last page holds the remainder");
});

import { playerCounts, resetCountCache } from "../src/server/ghl";
test("dashboard counts ask GHL for one row per tab and cache the result", async () => {
  resetFieldCache(); resetCountCache();
  const totals: Record<string, number> = { "tags:contains:pro_pathway,tags:contains:shortlist_completed,tags:not_contains:program_completed,customFields.ps:not_eq:Pause": 113, "tags:contains:program_completed": 58, "customFields.ps:eq:Pause": 16, "tags:contains:pro_pathway,tags:not_contains:shortlist_completed,customFields.ps:not_exists:": 51 };
  let searches = 0;
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    if (String(input).includes("/locations/")) return Response.json({ customFields: fields });
    searches += 1;
    const body = JSON.parse(String(init?.body));
    assert.equal(body.pageLimit, 1);
    const key = body.filters.slice(1).map((f: { field: string; operator: string; value?: string }) => `${f.field}:${f.operator}:${f.value ?? ""}`).join(",");
    return Response.json({ total: totals[key], contacts: [] });
  }) as unknown as typeof fetch;
  const config = { token: "t", locationId: "l", contactType: "customer", fetchImpl };
  assert.deepEqual(await playerCounts(config), { active: 113, completed: 58, paused: 16, onboarding: 51 });
  await playerCounts(config); assert.equal(searches, 4, "second call is served from cache");
});

import { profileText } from "../src/lib/players";
test("profile text lists name, CV, video and TM, with n/a for missing links", () => {
  assert.equal(profileText({ name: "Andrea Magaton", cvUrl: "https://drive.test/cv", videoUrl: "https://youtu.be/x", tmUrl: "" }),
    "Andrea Magaton\n- CV - https://drive.test/cv\n- Video - https://youtu.be/x\n- TM - n/a");
  assert.equal(profileText({ name: "B", cvUrl: "", videoUrl: "", tmUrl: "" }), "B\n- CV - n/a\n- Video - n/a\n- TM - n/a");
});

test("planFromGhl reads the list or text form in any case; both options give split; anything else is empty (plan 0071)", () => {
  assert.equal(planFromGhl("Full"), "full"); assert.equal(planFromGhl("split"), "split"); assert.equal(planFromGhl(["FULL"]), "full"); assert.equal(planFromGhl(["Split"]), "split");
  assert.equal(planFromGhl(["Full", "Split"]), "split"); assert.equal(planFromGhl("Full, Split"), "split");
  for (const value of ["", [], null, undefined, "Custom", "Paid in Full", ["Monthly"], 3]) assert.equal(planFromGhl(value), "", String(value));
});

test("mapPlayer reads the Payment Plan field; a contact without it has no plan (plan 0071)", () => {
  const defs = matchFieldDefs([{ id: "ps", name: "Program Status" }, { id: "plan", name: "Payment Plan", fieldKey: "contact.payment_plan" }, { id: "other", name: "FXP Payment Type" }, { id: "status", name: "Payment Status" }]);
  assert.deepEqual(defs.paymentPlan.map(field => field.id), ["plan"], "only the Payment Plan field matches");
  assert.equal(mapPlayer({ id: "a", customFields: [{ id: "plan", value: ["Split"] }] }, defs).paymentPlan, "split");
  assert.equal(mapPlayer({ id: "a", customFields: [{ id: "status", value: "Paid in Full" }] }, defs).paymentPlan, "");
  assert.equal(mapPlayer({ id: "a" }, defs).paymentPlan, "");
});
