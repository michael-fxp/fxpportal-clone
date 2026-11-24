import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { activeKeys, orderedLines, struggleOptions } from "../src/lib/line-library";
import { goalsOfRow } from "../src/lib/player-goals";
import { leadPrefill } from "../src/lib/registration";
import { STRUGGLES } from "../src/lib/struggles";
import { lineLibraryRoute, lineRoute, listLines } from "../src/server/line-library";
import { openPortalDb } from "./portal-db";

/* Issue #199 (Addendum A4): the Line library. The seed against A4, the admin-only role check, and an inactive row hidden from the closer form while saved records keep it. */

// Addendum A v1.1 (22/11/2026), A4, word for word: key, struggle, problem line, fix line, group.
const A4 = [
  ["no_cv_video", "No CV or video", "you don't have a video yet that shows what you can do", "we build your highlight video and FXP CV first", 1],
  ["no_game_time", "No game time", "you've been training more than playing", "we target clubs where you'd realistically get minutes", 2],
  ["unsure_leagues", "Unsure which leagues", "you're not sure which leagues fit your level", "we match your shortlist to your level, passport and goal", 2],
  ["passport_visa", "Passport or visa limits", "your passport has narrowed where you can play", "we only go after routes your passport actually allows", 2],
  ["without_club", "Without a club", "you're without a club right now", "we work to the window dates for the regions you've picked", 2],
  ["injury_break", "Injury or a break", "you're coming back from time out of the game", "we build your profile around where you are now, not where you were", 2],
  ["age", "Age", "you've started to feel the clock", "we focus on markets that still sign players at your age", 2],
  ["clubs_no_reply", "Clubs don't reply", "you've messaged clubs that never came back to you", "we go through people who already know those clubs, not cold emails", 3],
  ["let_down", "Let down before", "you've been let down before by someone who promised doors and didn't open them", "you'll see where your profile stands at every stage in your portal", 3],
] as const;

const ORIGIN = "http://portal.test";
const admin = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const get = () => new Request(`${ORIGIN}/api/line-library`);
const patch = (key: string, body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}/api/line-library/${key}`, { method: "PATCH", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
const edit = (patch: Record<string, unknown> = {}) => ({ problemLine: "you've started to feel the clock", fixLine: "we focus on markets that still sign players at your age", fixGroup: 2, sortOrder: 7, active: true, ...patch });
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

test("seed matches A4: the 9 rows word for word, in A4 order, all active, keyed and labelled as lib/struggles.ts; Other is not a row", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const lines = await listLines(database);
    assert.deepEqual(lines.map(line => [line.key, line.label, line.problemLine, line.fixLine, line.fixGroup]), A4.map(row => [...row]));
    assert.deepEqual(lines.map(line => line.sortOrder), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.ok(lines.every(line => line.active && line.updatedBy === null));
    assert.deepEqual(lines.map(line => [line.key, line.label]), STRUGGLES.filter(item => item.value !== "other").map(item => [item.value, item.label]));
    await assert.rejects(database.prepare("UPDATE struggle_lines SET fix_group = 4 WHERE key = 'age'").run(), "group is 1, 2 or 3");
    await assert.rejects(database.prepare("UPDATE struggle_lines SET fix_line = '   ' WHERE key = 'age'").run(), "a line is never empty");
  } finally { await proxy.dispose(); }
});

test("role check: only an active admin who changed the password reads and edits; the page sends anyone else to /forbidden; invalid input refused; no create, no delete", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = { database, now: () => Date.parse("2026-11-24T10:00:00.000Z") };
    for (const user of [{ ...admin, role: "closer" }, { ...admin, role: "staff" }, { ...admin, role: "player" }, { ...admin, mustChangePassword: true }]) {
      assert.equal((await lineLibraryRoute(get(), deps, user)).status, 403, `${user.role} GET`);
      assert.equal((await lineRoute(patch("age", edit()), deps, user, "age")).status, 403, `${user.role} PATCH`);
    }
    assert.equal((await lineLibraryRoute(get(), deps, null)).status, 401);
    assert.equal((await lineRoute(patch("age", edit(), "https://evil.test"), deps, admin, "age")).status, 403, "a write needs the same origin");
    assert.equal(((await (await lineLibraryRoute(get(), deps, admin)).json()) as { rows: unknown[] }).rows.length, 9);
    const layout = readFileSync(resolve("src/app/(app)/line-library/layout.tsx"), "utf8");
    assert.ok(layout.includes('if (current?.user.role !== "admin") redirect("/forbidden");'));

    // Invalid input: an empty or too long line, a group outside 1 to 3, no sort order. Errors are keyed by field (shown under it).
    const refused = await lineRoute(patch("age", edit({ problemLine: "   ", fixLine: "x".repeat(201), fixGroup: 4, sortOrder: "" })), deps, admin, "age");
    assert.equal(refused.status, 400);
    assert.deepEqual(Object.keys(((await refused.json()) as { errors: Record<string, string> }).errors).sort(), ["fixGroup", "fixLine", "problemLine", "sortOrder"]);
    assert.equal((await lineRoute(patch("ghost", edit()), deps, admin, "ghost")).status, 404, "no create");
    assert.equal((await quietly(() => lineRoute(patch("age", edit()), deps, admin, "../x"))).status, 404);

    // A valid edit: trimmed, saved with the time and the admin; the label never changes.
    assert.equal((await lineRoute(patch("age", edit({ problemLine: "  you feel   the clock ", label: "Renamed" })), deps, admin, "age")).status, 200);
    const age = (await listLines(database)).find(line => line.key === "age")!;
    assert.deepEqual([age.label, age.problemLine, age.updatedAt, age.updatedBy], ["Age", "you feel the clock", "2026-11-24T10:00:00.000Z", "admin-1"]);
  } finally { await proxy.dispose(); }
});

test("inactive rows hidden from the form: not offered or prefilled; a saved record keeps its struggle, still selected; fixes print in group, then sort order", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = { database };
    assert.equal((await lineRoute(patch("age", edit({ active: false })), deps, admin, "age")).status, 200);
    const lines = await listLines(database), offered = struggleOptions(lines).map(option => option.value);
    assert.deepEqual(offered, ["no_cv_video", "no_game_time", "unsure_leagues", "passport_visa", "without_club", "injury_break", "clubs_no_reply", "let_down", "other"], "active rows in order, then Other");
    assert.ok(!activeKeys(lines).includes("age"));

    // GHL prefill: the inactive label is recognised (it does not become Other) but not filled.
    const fields = [{ id: "f-str", fieldKey: "contact.struggles", name: "Struggles", dataType: "TEXT" }];
    assert.equal(leadPrefill({ id: "lead-1", customFields: [{ id: "f-str", value: "Age; No game time" }] }, fields, activeKeys(lines)).goals.struggles, "no_game_time");

    // A saved record with the now-inactive struggle: read back, shown, and still listed (selected) when the plan's form is reopened.
    const saved = goalsOfRow({ move_key: "step_up", move_other: null, purposes_json: '["get_seen"]', purpose_other: null, regions_json: '["europe"]', struggles_json: '["age","let_down"]', struggle_other: null });
    assert.deepEqual(saved.struggles, ["age", "let_down"]);
    assert.ok(struggleOptions(lines, saved.struggles).some(option => option.value === "age"));

    // Fix order: group 1, then 2, then 3, whatever order they were ticked; inactive kept for a saved record; Other and unknown keys left out.
    assert.deepEqual(orderedLines(lines, ["let_down", "age", "other", "nope"]).map(line => line.key), ["age", "let_down"]);
    assert.deepEqual(orderedLines(lines, ["let_down", "no_cv_video"]).map(line => line.key), ["no_cv_video", "let_down"]);
    await lineRoute(patch("no_game_time", { problemLine: "a", fixLine: "b", fixGroup: 2, sortOrder: 50, active: true }), deps, admin, "no_game_time");
    assert.deepEqual(orderedLines(await listLines(database), ["no_game_time", "without_club"]).map(line => line.key), ["without_club", "no_game_time"], "same group: library sort order");
  } finally { await proxy.dispose(); }
});
