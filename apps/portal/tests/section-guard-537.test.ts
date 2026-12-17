import assert from "node:assert/strict";
import test from "node:test";
import { gateFor, gateRedirect, userOfGate } from "../src/server/app-gate";
import type { PortalResolution } from "../src/server/portal-context";
import type { AppGate, SectionGuard } from "../src/server/app-gate";
import { contactsSection, countedNavSection, ghlSyncSection, identitySection, inboxSection, journeySection } from "../src/server/shell-sections";
import { InvoiceSection, UpgradeSection } from "../src/components/layout-sections";

/*
 * Issue #537 (PRD #535, decision 11, AC 10.1): a client navigation runs the same server code as a full load: the `(app)` layout's gates (`appGate` → `gateFor`), the page and
 * every streamed section, each of which asks the per-request guard (`sectionUser` → `userOfGate`) itself. These tests call that code with sessions that may not see a page
 * and check that the gates send them away and that every streamed section answers its empty value without reading anything. No D1 or Cloudflare context exists here, so a
 * section that read anything before refusing would throw.
 */
type User = Parameters<typeof gateRedirect>[0] & object;
const user = (role: string, extra: Record<string, unknown> = {}) => ({ id: `acc-${role}`, name: role, email: `${role}@example.test`, role, status: "active", hubs: [], ...extra }) as unknown as User;
const open = (who: User, locked = false): AppGate => ({ kind: "open", user: who, deps: null, screen: null, home: null, invoice: locked, locked, messaging: false, guardian: null });
/** What `portalForPage` answers for a session: a player acts as themselves, a parent has not picked a child (issue #605), any other role passes through. */
const resolution = (session: User | null): PortalResolution => !session || session.status === "disabled" ? { kind: "signed_out" }
  : session.role === "player" ? { kind: "context", context: { actor: session, player: { ...session, actorId: session.id, actorName: session.name }, guardian: false }, children: [] }
  : session.role === "parent" ? { kind: "refused", reason: "choose", actor: session, children: [] } : { kind: "other", user: session };
const guardOf = (gate: AppGate): SectionGuard => async options => userOfGate(gate, options);

const refused = [
  ["signed out", null, "/login"],
  ["disabled", user("admin", { status: "disabled" }), "/login"],
  ["a parent", user("parent"), "/parent"],
  ["a partner", user("partner"), "/partner"],
  ["a password to change", user("player", { mustChangePassword: true }), "/change-password"],
] as const;

test("the gates send a session that may not see an (app) page away before any read", async () => {
  for (const [who, session, to] of refused) {
    assert.equal(gateRedirect(session), to, who);
    assert.deepEqual(await gateFor(resolution(session)), { kind: "redirect", to }, who);
  }
  assert.deepEqual(await gateFor({ kind: "signed_out" }), { kind: "redirect", to: "/login" });
  // Issue #605: a guardian with no linked child gets the not-found page; one who has not picked, or whose cookie names a child who is not linked, goes to /parent to pick.
  const parent = user("parent");
  assert.deepEqual(await gateFor({ kind: "refused", reason: "no_child", actor: parent, children: [] }), { kind: "not_found" });
  for (const reason of ["choose", "unlinked"] as const) assert.deepEqual(await gateFor({ kind: "refused", reason, actor: parent, children: [] }), { kind: "redirect", to: "/parent" }, reason);
  for (const role of ["admin", "staff", "player"]) assert.equal(gateRedirect(user(role)), null, `${role} passes on to the redirect gates`);
});

test("the section guard gives no user when the gates refuse, and none to an unlocked-only section while a gate holds the pages", () => {
  for (const [who, , to] of refused) {
    assert.equal(userOfGate({ kind: "redirect", to }), null, who);
    assert.equal(userOfGate({ kind: "redirect", to }, { unlocked: true }), null, who);
  }
  const player = user("player");
  assert.equal(userOfGate(open(player, true), { unlocked: true }), null, "locked: no page data");
  assert.equal(userOfGate(open(player, true)), player, "locked: the gate's own sections (the invoice form) still render");
  assert.equal(userOfGate(open(player)), player);
});

test("every streamed section refuses a session the gates send away, without reading anything", async () => {
  for (const [who, , to] of refused) {
    const guard = guardOf({ kind: "redirect", to });
    assert.deepEqual(await inboxSection("staff", guard), { live: false, unread: 0 }, who);
    assert.deepEqual(await inboxSection("player", guard), { live: false, unread: 0 }, who);
    assert.equal(await countedNavSection(true, guard), null, who);
    assert.deepEqual(await journeySection(true, guard), { tracker: null }, who);
    assert.deepEqual(await identitySection(guard), { countries: [] }, who);
    assert.equal(await contactsSection(guard), null, who);
    assert.equal(await ghlSyncSection(guard), undefined, who);
    assert.equal(await UpgradeSection({ guard }), null, who);
    assert.equal(await InvoiceSection({ guard }), null, who);
  }
});

test("a player on a staff page gets none of the staff sections, and staff get none of a player's", async () => {
  const player = guardOf(open(user("player")));
  assert.deepEqual(await inboxSection("staff", player), { live: false, unread: 0 }, "the team inbox count");
  assert.equal(await countedNavSection(true, player), null, "the approvals and payment task counts");
  assert.equal(await ghlSyncSection(player), undefined, "the GHL sync tag");
  for (const role of ["admin", "staff", "closer"]) {
    const staff = guardOf(open(user(role)));
    assert.deepEqual(await inboxSection("player", staff), { live: false, unread: 0 }, `${role}: a player's inbox`);
    assert.deepEqual(await journeySection(true, staff), { tracker: null }, `${role}: a player's journey`);
    assert.deepEqual(await identitySection(staff), { countries: [] }, `${role}: a player's identity`);
    assert.equal(await contactsSection(staff), null, `${role}: a player's contacts`);
    assert.equal(await UpgradeSection({ guard: staff }), null, `${role}: the upgrade offer`);
    assert.equal(await InvoiceSection({ guard: staff }), null, `${role}: the invoice form`);
  }
});

test("while a gate holds a player's pages, the page sections read nothing", async () => {
  const locked = guardOf(open(user("player"), true));
  assert.deepEqual(await inboxSection("player", locked), { live: false, unread: 0 });
  assert.deepEqual(await journeySection(true, locked), { tracker: null });
  assert.equal(await UpgradeSection({ guard: locked }), null);
});
