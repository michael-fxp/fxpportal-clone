import assert from "node:assert/strict";
import test from "node:test";
import { activeFilterCount, ageRange, clearFilters, DEFAULT_QUERY, filtersOf, parsePlayerQuery, playerQueryString, sortRows, withChange } from "../src/lib/player-query";
import type { SortableRow } from "../src/lib/player-query";
import { matchesAdvanced } from "../src/lib/players";
import type { Player } from "../src/lib/players";

/* Issue #153 (plan 0115 PR A): the one query parser of the Players page and API, the normalised query string, the filters it gives, and the sort. */

test("an empty query is the default view: All, name A to Z, page 1 of 20, and writes nothing", () => {
  assert.deepEqual(parsePlayerQuery(""), DEFAULT_QUERY);
  assert.equal(DEFAULT_QUERY.tab, "all");
  assert.equal(playerQueryString(DEFAULT_QUERY), "");
});

test("new keys are read and written back in a fixed order with the defaults left out", () => {
  const raw = "pageSize=50&page=3&sort=age&dir=desc&club=signed&tm=1&preferred=Spain&partners=Club%20A&countries=Italian&secondary=1&pos=st&pos=GK&age=22-25&region=Non-EU&q=%20ana%20&tab=paused";
  const query = parsePlayerQuery(raw);
  assert.deepEqual(query, {
    tab: "paused", q: "ana", region: "Non-EU", age: "22-25", pos: ["GK", "ST"], secondary: true, countries: ["Italian"], partners: ["Club A"], preferred: ["Spain"],
    tm: "1", club: "signed", sort: "age", dir: "desc", page: 3, pageSize: 50, level: "", view: "table", cols: null, issues: "", manager: "", vsl: "",
    heightMin: null, heightMax: null, weightMin: null, weightMax: null,
  });
  assert.equal(playerQueryString(query), "tab=paused&q=ana&region=Non-EU&age=22-25&pos=GK&pos=ST&secondary=1&countries=Italian&partners=Club+A&preferred=Spain&tm=1&club=signed&sort=age&dir=desc&page=3&pageSize=50");
  assert.deepEqual(parsePlayerQuery(playerQueryString(query)), query, "round trip");
  assert.equal(playerQueryString({ ...DEFAULT_QUERY, sort: "added", dir: "desc" }), "sort=added", "a key in its own default direction writes no dir");
  assert.equal(playerQueryString({ ...DEFAULT_QUERY, dir: "desc" }), "sort=name&dir=desc");
  assert.equal(playerQueryString({ ...DEFAULT_QUERY, secondary: true }), "", "secondary means nothing without a position");
});

test("bad or unknown values fall back to their defaults, never an error", () => {
  const query = parsePlayerQuery("tab=archived&region=Asia&age=old&pos=XX&tm=yes&club=maybe&sort=speed&dir=up&page=0&pageSize=500&q=" + "x".repeat(150) + "&unknown=1");
  assert.deepEqual({ ...query, q: "" }, DEFAULT_QUERY);
  assert.equal(query.q.length, 100, "the search is cut to 100 characters");
  assert.equal(parsePlayerQuery("page=abc&pageSize=-1").page, 1);
  assert.equal(parsePlayerQuery("sort=level").dir, "desc", "a sort key without dir takes its own default direction (level: high first)");
  assert.deepEqual(parsePlayerQuery("countries=%20&countries=a&countries=A&countries=" + "y".repeat(81)).countries, ["a"], "blanks, repeats and long values are dropped");
});

test("legacy keys: status is the region, positions is pos with secondary, ageMin/ageMax is the age; a new key wins over its legacy key", () => {
  assert.equal(parsePlayerQuery("status=EU").region, "EU");
  assert.equal(parsePlayerQuery("status=EU&region=Non-EU").region, "Non-EU");
  const legacy = parsePlayerQuery("positions=CB&positions=ST");
  assert.deepEqual([legacy.pos, legacy.secondary], [["CB", "ST"], true], "legacy positions matched any position, so secondary is on");
  const both = parsePlayerQuery("positions=CB&pos=GK");
  assert.deepEqual([both.pos, both.secondary], [["GK"], false], "pos and its own secondary value win; positions is ignored");
  assert.equal(parsePlayerQuery("ageMin=18&ageMax=21").age, "18-21", "a pair that is a band selects it");
  assert.equal(parsePlayerQuery("ageMin=30").age, "30+");
  assert.equal(parsePlayerQuery("ageMin=19&ageMax=24").age, "19-24", "any other pair is a custom range");
  assert.equal(parsePlayerQuery("ageMin=24&ageMax=19").age, "19-24", "a reversed pair is ordered");
  assert.equal(parsePlayerQuery("ageMin=18&ageMax=21&age=u18").age, "u18");
  assert.equal(playerQueryString(parsePlayerQuery("status=EU&positions=CB&ageMin=18&ageMax=21&tab=active")), "tab=active&region=EU&age=18-21&pos=CB&secondary=1", "the normalised query uses the new keys only");
});

test("age bands and custom ranges become the matcher's range", () => {
  assert.deepEqual(ageRange("u18"), { min: 0, max: 17 });
  assert.deepEqual(ageRange("30+"), { min: 30, max: 120 });
  assert.deepEqual(ageRange("19-24"), { min: 19, max: 24 });
  assert.equal(ageRange(""), null);
  assert.deepEqual(filtersOf(parsePlayerQuery("region=EU&age=18-21&pos=CB&countries=Italian&tm=0&club=free_agent")),
    { countries: ["Italian"], positions: ["CB"], ageMin: 18, ageMax: 21, tm: false, club: "free_agent", status: "EU" });
  assert.deepEqual(filtersOf(DEFAULT_QUERY), {});
});

const player = (patch: Partial<Player> = {}): Player => ({
  id: "c1", name: "Ana Silva", window: "Single", passportRegion: "EU", passportCountry: ["Italian"], positions: ["CB", "ST"], partners: [], cvUrl: "", videoUrl: "", tmUrl: "",
  age: 20, preferredCountries: [], club: "", paymentPlan: "", status: "active", ...patch,
});
const registration = (patch: Partial<Player> = {}) => player({ id: "r1", passportRegion: "", passportCountry: [], positions: [], age: null, status: undefined, registration: { status: "awaiting_payment", submittedAt: "t" }, ...patch });

test("filters on rows: a position matches any of the row's positions until PR B splits them; registrations are left out by club and TM filters", () => {
  const match = (raw: string, row: Player) => matchesAdvanced(row, filtersOf(parsePlayerQuery(raw)));
  assert.equal(match("pos=ST", player()), true, "a second listed position still matches (the split is unknown on every snapshot today)");
  assert.equal(match("positions=ST", player()), true, "legacy positions: same list as before");
  assert.equal(match("pos=GK", player()), false);
  for (const raw of ["club=signed", "club=free_agent", "tm=1", "tm=0"]) assert.equal(match(raw, registration()), false, `a registration under ${raw}`);
  assert.equal(match("club=free_agent", player()), true, "a contact with a blank club is still a free agent");
  assert.equal(match("tm=0", player()), true);
  for (const raw of ["region=EU", "age=18-21", "pos=CB", "countries=Italian"]) assert.equal(match(raw, registration()), false, `a registration has no value for ${raw}`);
  assert.equal(match("", registration()), true);
});

test("Clear resets every filter and the search, keeps the tab, sort and page size; any change but the page goes back to page 1", () => {
  const query = parsePlayerQuery("tab=onboarding&q=ana&region=EU&age=u18&pos=GK&countries=x&partners=y&preferred=z&tm=1&club=signed&sort=age&dir=desc&page=4&pageSize=50");
  assert.equal(activeFilterCount(query), 9);
  const cleared = clearFilters(query);
  assert.deepEqual(cleared, { ...DEFAULT_QUERY, tab: "onboarding", sort: "age", dir: "desc", pageSize: 50 });
  assert.equal(activeFilterCount(cleared), 0);
  assert.equal(withChange(query, { region: "" }).page, 1);
  assert.equal(withChange(query, { page: 2 }).page, 2);
  assert.equal(withChange(query, { sort: "added" }).dir, "desc", "a new sort key starts in its own direction");
});

const row = (id: string, patch: Partial<Player>, added: string, first = id, last = ""): SortableRow => ({ player: player({ id, name: `${first} ${last}`.trim(), ...patch }), added, firstName: first, lastName: last });
const ids = (rows: SortableRow[]) => rows.map(item => item.player.id);

test("sort by name, age, level, status and date added, both ways, blanks last; ties by first name, last name and id", () => {
  const rows = [
    row("c-bo", { age: 30, status: "paused" }, "2026-01-03", "Bo"),
    row("c-ana", { age: 20, status: "completed" }, "2026-01-01", "ana"),
    row("c-noage", { age: null, status: "onboarding" }, "", "Cy"),
    row("r-await", { age: null, status: undefined, registration: { status: "awaiting_payment", submittedAt: "2026-02-01" } }, "2026-02-01", "Di"),
    row("r-pending", { age: null, status: undefined, registration: { status: "pending_review", submittedAt: "2026-01-02" } }, "2026-01-02", "Ed"),
    row("c-eve", { age: 20, status: "active" }, "2026-01-05", "Eve"),
  ];
  assert.deepEqual(ids(sortRows(rows, "name", "asc")), ["c-ana", "c-bo", "c-noage", "r-await", "r-pending", "c-eve"], "case does not matter");
  assert.deepEqual(ids(sortRows(rows, "name", "desc")), ["c-eve", "r-pending", "r-await", "c-noage", "c-bo", "c-ana"]);
  assert.deepEqual(ids(sortRows(rows, "age", "asc")), ["c-ana", "c-eve", "c-bo", "c-noage", "r-await", "r-pending"], "equal ages by first name; no age last");
  assert.deepEqual(ids(sortRows(rows, "age", "desc")), ["c-bo", "c-ana", "c-eve", "c-noage", "r-await", "r-pending"], "no age still last");
  assert.deepEqual(ids(sortRows(rows, "status", "asc")), ["c-eve", "c-bo", "c-noage", "r-await", "r-pending", "c-ana"], "tab order; registrations after onboarding contacts, in status order");
  assert.deepEqual(ids(sortRows(rows, "status", "desc")), ["c-ana", "r-pending", "r-await", "c-noage", "c-bo", "c-eve"]);
  assert.deepEqual(ids(sortRows(rows, "added", "desc")), ["r-await", "c-eve", "c-bo", "r-pending", "c-ana", "c-noage"], "newest first; no date last");
  assert.deepEqual(ids(sortRows(rows, "added", "asc")), ["c-ana", "r-pending", "c-bo", "c-eve", "r-await", "c-noage"]);
  // Level has no value until PR B: every row is blank, so the tie-breaker orders them.
  assert.deepEqual(ids(sortRows(rows, "level", "desc")), ["c-ana", "c-bo", "c-noage", "r-await", "r-pending", "c-eve"]);
  // Issue #844: the sort key is the [lower, upper] rank pair; a single level has both ends the same.
  const leveled = rows.map((item, index) => ({ ...item, level: index % 2 ? [index, index] as const : null }));
  assert.deepEqual(ids(sortRows(leveled, "level", "desc")), ["c-eve", "r-await", "c-ana", "c-bo", "c-noage", "r-pending"], "the level seam: high first, blanks last");
});
