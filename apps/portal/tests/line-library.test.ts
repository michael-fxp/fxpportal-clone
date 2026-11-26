import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { activeKeys, letterLines, orderedLines, struggleOptions } from "../src/lib/line-library";
import { goalsOfRow } from "../src/lib/player-goals";
import { leadPrefill } from "../src/lib/registration";
import { STRUGGLES } from "../src/lib/struggles";
import { lineLibraryRoute, lineRoute, listLines } from "../src/server/line-library";
import { openPortalDb } from "./portal-db";

/* Issue #199 (Addendum A4): the Line library. The seed (issue #243: the pack's 7 rows, the 9 A4 rows kept inactive), the admin-only role check, and an inactive row hidden from
   the closer form while saved records keep it. */

// Portal Pack ch. 5 §4, word for word: key, tick box, "What we found", "What we do about it", fix group (1 video and CV, 2 targeting, 3 contacts and transparency).
const PACK = [
  ["no_mens_minutes", "No men's minutes", "No men's minutes on your CV yet", "We target clubs that give young players first team minutes, so your next season builds real numbers.", 2],
  ["weak_video", "Weak or no video", "Your current clips do not show your full level", "We rebuild your highlight video around your best actions, edited and labelled the way scouts watch them.", 1],
  ["no_network", "No network", "No direct contacts with clubs abroad", "Your profile goes to clubs and scouts across our network, with curated shortlists for your level.", 3],
  ["passport_limits", "Passport limits", "Your passport limits some leagues", "We focus on leagues and clubs where your passport works for you, not against you.", 2],
  ["unsure_level", "Unsure of level", "You are not sure where your level fits", "We place you against the right tier and adjust from real club feedback.", 2],
  ["bad_experience", "Bad past experience", "Past agents or trials did not deliver", "You see every step in your portal: your status, your opportunities and club feedback.", 3],
  ["free_agent", "Free agent or released", "You are without a club right now", "We move fast on clubs that need players this window.", 2],
] as const;
// Addendum A v1.1 (22/11/2026), A4, word for word: key, struggle, problem line, fix line, group. Inactive since #243.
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

test("seed matches the pack: the 7 rows word for word, in pack order, active, keyed and labelled as lib/struggles.ts; the 9 A4 rows kept, inactive, after them; Other is not a row", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const lines = await listLines(database);
    assert.deepEqual(lines.map(line => [line.key, line.label, line.problemLine, line.fixLine, line.fixGroup]), [...PACK, ...A4].map(row => [...row]));
    assert.deepEqual(lines.map(line => line.sortOrder), [1, 2, 3, 4, 5, 6, 7, 101, 102, 103, 104, 105, 106, 107, 108, 109]);
    assert.deepEqual(lines.map(line => line.active), [...PACK.map(() => true), ...A4.map(() => false)]);
    assert.ok(lines.every(line => line.updatedBy === null));
    assert.deepEqual(lines.slice(0, 7).map(line => [line.key, line.label]), STRUGGLES.map(item => [item.value, item.label]));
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
    assert.equal(((await (await lineLibraryRoute(get(), deps, admin)).json()) as { rows: unknown[] }).rows.length, 16);
    const layout = readFileSync(resolve("src/app/(app)/line-library/layout.tsx"), "utf8");
    assert.ok(layout.includes('if (!current || !can(current.user, "lineLibrary.manage")) redirect("/forbidden");'));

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

test("inactive rows hidden from the form: not offered or prefilled; a saved record keeps its struggle, still ticked; fixes print in group, then sort order; at most 3 letter rows", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = { database };
    assert.equal((await lineRoute(patch("passport_limits", edit({ active: false, sortOrder: 4 })), deps, admin, "passport_limits")).status, 200);
    const lines = await listLines(database), offered = struggleOptions(lines).map(option => option.value);
    assert.deepEqual(offered, ["no_mens_minutes", "weak_video", "no_network", "unsure_level", "bad_experience", "free_agent"], "active rows in order; no Other (#243)");
    assert.ok(!activeKeys(lines).includes("passport_limits") && !activeKeys(lines).includes("age"));
    assert.deepEqual(struggleOptions(lines, ["other"]).map(option => option.value).at(-1), "other", "Other listed only for an old plan that has it");

    // GHL prefill: the inactive label is recognised but not filled.
    const fields = [{ id: "f-str", fieldKey: "contact.struggles", name: "Struggles", dataType: "TEXT" }];
    assert.equal(leadPrefill({ id: "lead-1", customFields: [{ id: "f-str", value: "Passport limits; No network" }] }, fields, activeKeys(lines)).goals.struggles, "no_network");

    // A saved record with the now-inactive struggle: read back, shown, and still listed (ticked) when the plan's form is reopened.
    const saved = goalsOfRow({ move_key: "step_up", move_other: null, purposes_json: '["get_seen"]', purpose_other: null, regions_json: '["central_europe"]', struggles_json: '["passport_limits","bad_experience"]', struggle_other: null });
    assert.deepEqual(saved.struggles, ["passport_limits", "bad_experience"]);
    assert.ok(struggleOptions(lines, saved.struggles).some(option => option.value === "passport_limits"));

    // Fix order: group 1, then 2, then 3, whatever order they were ticked; inactive kept for a saved record; Other and unknown keys left out.
    assert.deepEqual(orderedLines(lines, ["bad_experience", "passport_limits", "other", "nope"]).map(line => line.key), ["passport_limits", "bad_experience"]);
    assert.deepEqual(orderedLines(lines, ["no_network", "weak_video"]).map(line => line.key), ["weak_video", "no_network"]);
    // Issue #243: the letter prints at most 3 rows, the first in library sort order, whatever order they were ticked.
    assert.deepEqual(letterLines(lines, ["free_agent", "bad_experience", "unsure_level", "no_network", "weak_video", "other"]).map(line => line.key), ["weak_video", "no_network", "unsure_level"]);
    assert.deepEqual(letterLines(lines, ["free_agent", "other"]).map(line => line.key), ["free_agent"]);
    await lineRoute(patch("no_mens_minutes", { problemLine: "a", fixLine: "b", fixGroup: 2, sortOrder: 50, active: true }), deps, admin, "no_mens_minutes");
    assert.deepEqual(orderedLines(await listLines(database), ["no_mens_minutes", "free_agent"]).map(line => line.key), ["free_agent", "no_mens_minutes"], "same group: library sort order");
  } finally { await proxy.dispose(); }
});
