import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { userOfGate } from "../src/server/app-gate";
import type { AppGate, SectionGuard } from "../src/server/app-gate";
import { approvalsPanel, isApprovalsPanel } from "../src/server/approvals-panels";
import type { ApprovalsUser } from "../src/server/approvals-panels";
import { CardCount, RoleLine, VatCount } from "../src/components/staff-page-sections";
import { panelUrl } from "../src/components/approvals-panel";
import { openPortalDb } from "./portal-db";

/*
 * Issue #540 (PRD #535, slice 5): the staff pages. Approvals awaits only the reads that decide its tabs, streams the tab counts and reads each other tab's data when the tab
 * opens (`/api/approvals/panels`); the Messages lists stream and the archived groups load when their view opens (tests/staff-inbox.test.ts); the Players role line streams.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const user = (id: string, role: string, extra: Record<string, unknown> = {}) =>
  ({ id, name: id, email: `${id}@example.test`, role, status: "active", mustChangePassword: false, hubs: [], isPlayerApprover: false, ...extra }) as ApprovalsUser;
const ADMIN = user("admin-1", "admin"), REVIEWER = user("admin-2", "admin"), CLOSER = user("closer-1", "closer"), PLAYER = user("player-1", "player"), STAFF = user("staff-1", "staff");
const guardOf = (gate: AppGate): SectionGuard => async options => userOfGate(gate, options);

async function seeded() {
  const opened = await openPortalDb(), { database } = opened;
  for (const [who, funds] of [[ADMIN, 0], [REVIEWER, 1], [CLOSER, 0], [PLAYER, 0], [STAFF, 0]] as const) {
    await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required,is_funds_reviewer) VALUES (?,?,?,1,?,'active',0,0,0,?)")
      .bind(who.id, who.name, who.email, who.role, funds).run();
  }
  return opened;
}

test("approvals panels: each view checks the page's rules; the report needs a funds reviewer and takes a valid month", async () => {
  const { proxy, database } = await seeded();
  try {
    const now = Date.parse("2026-12-14T10:00:00Z");
    assert.equal((await approvalsPanel(database, null, "cards", null, now)).status, 401);
    assert.equal((await approvalsPanel(database, PLAYER, "cards", null, now)).status, 403, "a player");
    assert.equal((await approvalsPanel(database, STAFF, "cards", null, now)).status, 403, "staff without Approvals");
    assert.equal((await approvalsPanel(database, { ...ADMIN, mustChangePassword: true }, "cards", null, now)).status, 403, "a password to change");
    assert.equal((await approvalsPanel(database, ADMIN, "nope", null, now)).status, 400);
    assert.deepEqual(await approvalsPanel(database, ADMIN, "cards", null, now), { status: 200, body: { view: "cards", rows: [], now } });
    assert.deepEqual(await approvalsPanel(database, CLOSER, "cards", null, now), { status: 200, body: { view: "cards", rows: [], now } }, "a closer: their own");
    assert.equal((await approvalsPanel(database, CLOSER, "vat", null, now)).status, 403, "the VAT queue is for admins");
    assert.deepEqual(await approvalsPanel(database, ADMIN, "vat", null, now), { status: 200, body: { view: "vat", rows: [], canDecide: false } });
    assert.equal((await approvalsPanel(database, ADMIN, "report", null, now)).status, 403, "not a funds reviewer");
    assert.equal((await approvalsPanel(database, CLOSER, "report", null, now)).status, 403);
    const report = await approvalsPanel(database, REVIEWER, "report", "2026-11", now);
    assert.equal(report.status, 200);
    assert.equal(report.body.view === "report" && report.body.report.month, "2026-11");
    const fallback = await approvalsPanel(database, REVIEWER, "report", "2026-13", now);
    assert.equal(fallback.body.view === "report" && fallback.body.report.month, "2026-12", "a bad month: the current one");
  } finally { await proxy.dispose(); }
});

test("approvals panels: the views and their URLs", () => {
  for (const view of ["cards", "vat", "report"]) assert.ok(isApprovalsPanel(view), view);
  for (const view of ["registrations", "", null, undefined, "__proto__"]) assert.ok(!isApprovalsPanel(view), String(view));
  assert.equal(panelUrl("cards"), "/api/approvals/panels?view=cards");
  assert.equal(panelUrl("cards", "2026-11"), "/api/approvals/panels?view=cards", "only the report takes a month");
  assert.equal(panelUrl("report", "2026-11"), "/api/approvals/panels?view=report&month=2026-11");
  assert.equal(panelUrl("report"), "/api/approvals/panels?view=report");
});

test("the staff page sections refuse a session the gates send away, or a role that may not see them, without reading anything", async () => {
  // No D1 or Cloudflare context exists here: a section that read anything before refusing would throw.
  for (const gate of [{ kind: "redirect", to: "/login" }, { kind: "redirect", to: "/partner" }] as AppGate[]) {
    const guard = guardOf(gate);
    assert.equal(await CardCount({ guard }), null);
    assert.equal(await VatCount({ guard }), null);
    assert.equal(await RoleLine({ guard }), null);
  }
  const open = (who: ApprovalsUser): SectionGuard => guardOf({ kind: "open", user: who as never, deps: null, screen: null, home: null, invoice: false, locked: false, messaging: false });
  assert.equal(await CardCount({ guard: open(PLAYER) }), null, "a player: no card count");
  assert.equal(await VatCount({ guard: open(CLOSER) }), null, "a closer: no VAT count");
  assert.equal(await RoleLine({ guard: open(CLOSER) }), null, "the role line is for the Players page (admins)");
});

test("approvals: only the tab-deciding reads run before the page, side by side; the other tabs load when they open and their counts stream", () => {
  const page = read("src/app/(app)/approvals/page.tsx"), body = page.slice(page.indexOf("export default async function"));
  assert.deepEqual(body.match(/await [\w.]+/g), ["await appPage", "await Promise.all", "await Promise.all"]);
  assert.match(body, /reportTab\(database, user\),\n\s+admin \? null : approvalCards\(database, user\)/, "the funds reviewer check and a closer's own requests, together");
  for (const read of ["cardQueue", "vatQueue", "monthlyReport", "isVatReviewer"]) assert.doesNotMatch(page, new RegExp(`\\b${read}\\(`), `${read} is not read with the page`);
  assert.match(body, /<PanelTabs [^>]*\blazy\b/, "a tab mounts when it opens");
  for (const view of ["cards", "vat", "report"]) assert.match(body, new RegExp(`<ApprovalsPanel view="${view}"`));
  assert.match(body, /countSlot: <Suspense fallback=\{COUNT_PLACEHOLDER\}><CardCount \/><\/Suspense>/);
  assert.match(body, /countSlot: <Suspense fallback=\{COUNT_PLACEHOLDER\}><VatCount \/><\/Suspense>/);
  assert.doesNotMatch(page, /approvals\/\[id\]/, "the approval detail (#543) is not touched");
});

test("players: the header paints before the role line's D1 read, which streams with a one-line placeholder", () => {
  const page = read("src/app/(app)/players/page.tsx");
  assert.doesNotMatch(page, /db\(\)|prepare\(/, "no D1 read in the page");
  assert.deepEqual(page.slice(page.indexOf("export default async function")).match(/await [\w.]+/g), ["await staffPage"]);
  assert.match(page, /<Suspense fallback=\{<Skeleton variant="line"[^}]*\}><RoleLine \/><\/Suspense>/);
  assert.match(read("src/app/globals.css"), /\.players-head__role\{[^}]*min-height:1\.4em/, "the line keeps its height while it loads");
});
