import assert from "node:assert/strict";
import test from "node:test";
import { allIssues, issuesText, matchesIssues, playerIssues } from "../src/lib/player-issues";
import type { IssueInput } from "../src/lib/player-issues";
import { DEFAULT_QUERY, activeFilterCount, clearFilters, moreFilterCount, parsePlayerQuery, playerQueryString, SORT_OPTIONS, sortRows } from "../src/lib/player-query";
import type { SortableRow } from "../src/lib/player-query";
import { defaultColumns } from "../src/lib/player-columns";
import { joinAnd, roleLine } from "../src/lib/role-line";
import type { Player } from "../src/lib/players";

/* Issue #356: the pure parts: `playerIssues`, the `issues` and `manager` URL keys, the `issues` sort, the Manager column defaults and `roleLine`. */

const player = (patch: Partial<IssueInput["player"]> = {}): IssueInput["player"] => ({
  id: "c1", passportRegion: "EU", positions: ["ST"], age: 22, level: "Entry Pro", payment: { plan: "Full", state: "Paid in full" }, video: "OK", ...patch,
});
const codes = (input: IssueInput) => { const found = playerIssues(input); return { issues: found.issues.map(item => item.code), critical: found.critical.map(item => item.code) }; };

test("a complete player has no issues; each of the 4 data gaps is one issue with a link to the player's edit", () => {
  assert.deepEqual(codes({ player: player() }), { issues: [], critical: [] });
  assert.deepEqual(codes({ player: player({ passportRegion: "" }) }).issues, ["passport_missing"]);
  assert.deepEqual(codes({ player: player({ positions: [] }) }).issues, ["position_missing"]);
  assert.deepEqual(codes({ player: player({ age: null }) }).issues, ["dob_missing"]);
  assert.deepEqual(codes({ player: player({ level: "" }) }).issues, ["level_missing"]);
  assert.deepEqual(codes({ player: player({ level: undefined }) }).issues, ["level_missing"], "no level after the plan override");
  const all = playerIssues({ player: player({ passportRegion: "", positions: [], age: null, level: "" }) });
  assert.deepEqual(all.issues.map(item => item.code), ["passport_missing", "position_missing", "dob_missing", "level_missing"]);
  assert.ok(all.issues.every(item => item.href === "/players/c1?edit=1"), "each gap links to the Edit player modal");
  assert.deepEqual(all.issues.map(item => item.label), ["Passport not recorded", "No positions", "Date of birth missing", "Level not set"]);
});

test("an older snapshot with positions but no main/secondary split is not a gap", () => {
  const older = player({ positions: ["CM", "ST"] }) as IssueInput["player"] & Partial<Pick<Player, "primaryPositions">>;
  assert.equal(older.primaryPositions, undefined);
  assert.deepEqual(codes({ player: older }), { issues: [], critical: [] });
});

test("each of the 4 critical rules is one critical item, with a link to where it is fixed", () => {
  const one = (input: IssueInput) => playerIssues(input).critical;
  assert.deepEqual(one({ player: player({ video: "Broken" }) }), [{ code: "video_broken", label: "Video broken: files missing", href: "/players/c1?tab=video" }]);
  assert.deepEqual(one({ player: player({ payment: { plan: "Split", state: "Overdue" } }) }), [{ code: "payment_overdue", label: "Payment overdue", href: "/players/c1?tab=payments" }]);
  assert.deepEqual(one({ player: player(), facts: { onboardByPassed: true, submissionId: "s 1" } }), [{ code: "onboard_by_passed", label: "Onboard-by date passed", href: "/approvals/s%201" }]);
  const registration = player({ id: "r1", registration: { status: "funds_received", submittedAt: "t" }, passportRegion: "", positions: [], age: null, level: "", video: undefined });
  assert.deepEqual(one({ player: registration, facts: { paidLocked: true, submissionId: "r1" } }), [{ code: "paid_locked", label: "Paid but locked: not in GHL", href: "/approvals/r1" }]);
  assert.deepEqual(playerIssues({ player: registration }).issues, [], "a registration has no data gaps (no record to edit yet)");
  assert.deepEqual(one({ player: { ...registration, payment: { plan: "Split", state: "Overdue" } } }).map(item => item.href), ["/approvals/r1"], "a registration's overdue payment opens its Approvals record");
  // Payment states other than Overdue, and video states other than Broken, are not critical.
  for (const state of ["Paid in full", "Payment recorded", "No payment", "No schedule"] as const) assert.deepEqual(one({ player: player({ payment: { plan: "Full", state } }) }), [], state);
  for (const video of ["OK", "In progress", "Link only", "None"] as const) assert.deepEqual(one({ player: player({ video }) }), [], video);
});

test("counts, order (critical first), the CSV text and the issues filter", () => {
  const found = playerIssues({ player: player({ age: null, level: "", video: "Broken", payment: { plan: "Split", state: "Overdue" } }), facts: { onboardByPassed: true, submissionId: "s1" } });
  assert.deepEqual([found.critical.length, found.issues.length], [3, 2]);
  assert.deepEqual(allIssues(found).map(item => item.code), ["video_broken", "payment_overdue", "onboard_by_passed", "dob_missing", "level_missing"]);
  assert.equal(issuesText(found), "Video broken: files missing; Payment overdue; Onboard-by date passed; Date of birth missing; Level not set");
  assert.equal(issuesText(undefined), "");
  const gapsOnly = playerIssues({ player: player({ age: null }) }), none = playerIssues({ player: player() });
  assert.deepEqual([matchesIssues(found, "critical"), matchesIssues(gapsOnly, "critical"), matchesIssues(gapsOnly, "any"), matchesIssues(none, "any"), matchesIssues(none, "")], [true, false, true, false, true]);
  assert.equal(matchesIssues(undefined, "any"), false, "a failed lookup matches no issues filter");
});

test("URL: issues=any|critical and manager=none|me|<id> are read and written back; bad values fall back to no filter", () => {
  const query = parsePlayerQuery("manager=acc_1-x&issues=critical&tab=active");
  assert.deepEqual([query.issues, query.manager], ["critical", "acc_1-x"]);
  assert.equal(playerQueryString(query), "tab=active&issues=critical&manager=acc_1-x");
  assert.deepEqual(parsePlayerQuery(playerQueryString(query)), query, "round trip");
  for (const value of ["none", "me"]) assert.equal(parsePlayerQuery(`manager=${value}`).manager, value);
  assert.equal(parsePlayerQuery("issues=any").issues, "any");
  for (const bad of ["issues=all", "issues=", "issues=CRITICAL"]) assert.equal(parsePlayerQuery(bad).issues, "", bad);
  for (const bad of ["manager=a%20b", "manager=" + "x".repeat(65), "manager=%3Cscript%3E"]) assert.equal(parsePlayerQuery(bad).manager, "", bad);
  assert.equal(playerQueryString(DEFAULT_QUERY), "", "the defaults write nothing");
  // Both are filters: Clear resets them and they count in the panel's badges (Manager and Issues sit in More filters).
  const filtered = parsePlayerQuery("issues=any&manager=me");
  assert.equal(activeFilterCount(filtered), 2);
  assert.equal(moreFilterCount(filtered), 2);
  assert.deepEqual([clearFilters(filtered).issues, clearFilters(filtered).manager], ["", ""]);
});

test("sort=issues: by the critical count, then the issue count, then the name; descending by default", () => {
  const row = (name: string, critical: number, gaps: number): SortableRow => ({ firstName: name, lastName: "", added: "", player: {
    id: name, name, issues: { critical: Array.from({ length: critical }, () => ({ code: "video_broken", label: "", href: "" })), issues: Array.from({ length: gaps }, () => ({ code: "dob_missing", label: "", href: "" })) },
  } as unknown as Player });
  const rows = [row("Cy", 0, 2), row("Al", 1, 0), row("Bo", 1, 3), row("Di", 0, 0), row("Ab", 0, 2)];
  assert.equal(parsePlayerQuery("sort=issues").dir, "desc");
  assert.deepEqual(sortRows(rows, "issues", "desc").map(item => item.player.name), ["Bo", "Al", "Ab", "Cy", "Di"]);
  assert.deepEqual(sortRows(rows, "issues", "asc").map(item => item.player.name), ["Di", "Ab", "Cy", "Al", "Bo"], "ties stay A to Z in both directions");
  assert.ok(SORT_OPTIONS.some(option => option.value === "issues:desc") && SORT_OPTIONS.some(option => option.value === "issues:asc"));
});

test("the default columns follow the owner's second mockup: Manager and Partners are in the picker, hidden, on every tab", () => {
  assert.deepEqual(defaultColumns("all"), ["name", "status", "age", "passport", "positions", "level", "payment", "issues", "video", "actions"]);
  for (const tab of ["all", "active", "onboarding", "paused", "completed"] as const) {
    assert.ok(!defaultColumns(tab).includes("manager") && !defaultColumns(tab).includes("partners"), tab);
  }
});

test("roleLine: built from can() and the settings, for admin, each setting, closer, partner and staff", () => {
  assert.equal(roleLine({ role: "admin" }), "Admin: you can edit players, set managers and export.");
  assert.equal(roleLine({ role: "admin", isPlayerApprover: true }), "Admin · player approver: you can approve players.");
  assert.equal(roleLine({ role: "admin", fundsReviewer: true }), "Admin · funds reviewer: you can confirm payments.");
  assert.equal(roleLine({ role: "admin", vatReviewer: true }), "Admin · VAT reviewer: you can decide VAT.");
  assert.equal(roleLine({ role: "admin", isPlayerApprover: true, fundsReviewer: true }), "Admin · player approver · funds reviewer: you can approve players and confirm payments.");
  assert.equal(roleLine({ role: "admin", isPlayerApprover: true, fundsReviewer: true, fundsApprover: true }),
    "Admin · player approver · funds reviewer · funds approver: you can approve players, confirm payments and approve payment exceptions.");
  assert.equal(roleLine({ role: "closer" }), "Closer: you see only players you onboarded.");
  assert.equal(roleLine({ role: "partner" }), "Partner: you see only players assigned to you.");
  assert.equal(roleLine({ role: "staff", hubs: ["recruitment"] }), "Staff: you see the player pages your hubs allow.");
  assert.equal(roleLine({ role: "staff", hubs: [] }), "", "staff with no player hub: no line");
  assert.equal(roleLine({ role: "closer", isPlayerApprover: true }), "Closer: you see only players you onboarded.", "a setting gives a closer nothing here");
  assert.equal(roleLine({ role: "player" }), "");
  assert.equal(roleLine(null), "");
  assert.deepEqual([joinAnd([]), joinAnd(["a"]), joinAnd(["a", "b"]), joinAnd(["a", "b", "c"])], ["", "a", "a and b", "a, b and c"]);
});
