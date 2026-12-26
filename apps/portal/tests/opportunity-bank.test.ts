import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { bankRowRoute, bankListRoute, listBank } from "../src/server/opportunity-bank";
import { bankSchema } from "../src/lib/opportunity-bank";
import { breadcrumbsFor } from "../src/lib/nav";
import { openPortalDb } from "./portal-db";

/**
 * Issue #462: the Opportunity Bank's API. Admins and Recruitment staff list, add, edit, archive and restore (no delete); every other role, a partner, a player,
 * a disabled account and a signed-out request get the normal refusal, and a cross-site write is refused before anything else.
 */
const ORIGIN = "http://localhost:3000", NOW = Date.parse("2026-12-07T08:00:00Z");
const request = (path: string, method: string, body?: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ADMIN = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false, hubs: [] };
const RECRUITER = { id: "staff-rec", role: "staff", status: "active", mustChangePassword: false, hubs: ["recruitment"] };
const REFUSED = {
  "non-recruitment staff": { id: "staff-cv", role: "staff", status: "active", hubs: ["player_management", "creatives"] },
  closer: { id: "closer-1", role: "closer", status: "active", hubs: [] },
  partner: { id: "partner-1", role: "partner", status: "active", hubs: [] },
  player: { id: "player-1", role: "player", status: "active", hubs: [] },
  parent: { id: "parent-1", role: "parent", status: "active", hubs: [] },
  "disabled admin": { id: "admin-2", role: "admin", status: "disabled", hubs: [] },
} as const;
const NEW = { country: "se", league: "Division 2 Norra", positions: ["ST", "RW"], passportRule: "Open", passportGroup: "open_non_eu", pay: "SEK 15000/month", perks: "Housing; car", requirements: null, timing: "" };

test("admins and Recruitment staff list, add, edit, archive and restore; there is no delete", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    let ids = 0;
    const deps = { database, now: () => NOW, newId: () => `new-${++ids}` };
    for (const user of [ADMIN, RECRUITER]) {
      const list = await bankListRoute(request("/api/opportunity-bank", "GET"), deps, user);
      assert.equal(list.status, 200);
      assert.equal((await list.json() as { rows: unknown[] }).rows.length >= 141, true, `${user.id} lists the seed rows`);
    }
    const created = await bankListRoute(request("/api/opportunity-bank", "POST", NEW), deps, RECRUITER);
    assert.equal(created.status, 201);
    const { id } = await created.json() as { id: string };
    assert.equal(id, "bank-new-1");
    const row = (await listBank(database)).find(item => item.id === id)!;
    assert.deepEqual(row, { id, country: "SE", region: "target_nordics", league: "Division 2 Norra", positions: ["ST", "RW"], passportRule: "Open", passportGroup: "open_non_eu",
      pay: "SEK 15000/month", perks: "Housing; car", requirements: null, timing: null, archived: false, published: null });
    assert.deepEqual(await database.prepare("SELECT created_by, updated_by, created_at FROM opportunity_bank WHERE id = ?").bind(id).first(), { created_by: "staff-rec", updated_by: "staff-rec", created_at: new Date(NOW).toISOString() });

    const edited = await bankRowRoute(request(`/api/opportunity-bank/${id}`, "PATCH", { ...NEW, league: "Ettan", positions: [], pay: "SEK 20000/month" }), deps, ADMIN, id);
    assert.equal(edited.status, 200);
    const after = (await listBank(database)).find(item => item.id === id)!;
    assert.equal(after.league, "Ettan"); assert.deepEqual(after.positions, [], "no positions is Any"); assert.equal(after.pay, "SEK 20000/month");
    assert.equal((await database.prepare("SELECT updated_by FROM opportunity_bank WHERE id = ?").bind(id).first<{ updated_by: string }>())?.updated_by, "admin-1");

    assert.equal((await bankRowRoute(request("/api/opportunity-bank/bank-001", "PATCH", { archived: true }), deps, RECRUITER, "bank-001")).status, 200);
    assert.equal((await listBank(database)).find(item => item.id === "bank-001")?.archived, true, "archived");
    assert.equal((await bankRowRoute(request("/api/opportunity-bank/bank-001", "PATCH", { archived: false }), deps, ADMIN, "bank-001")).status, 200);
    assert.equal((await listBank(database)).find(item => item.id === "bank-001")?.archived, false, "restored");
    assert.equal((await bankRowRoute(request("/api/opportunity-bank/bank-001", "PATCH", { archived: "yes" }), deps, ADMIN, "bank-001")).status, 400);

    assert.equal((await bankRowRoute(request("/api/opportunity-bank/bank-999", "PATCH", { archived: true }), deps, ADMIN, "bank-999")).status, 404);
    assert.equal((await bankRowRoute(request("/api/opportunity-bank/bad%20id", "PATCH", { archived: true }), deps, ADMIN, "bad id")).status, 404);
    const count = (await database.prepare("SELECT count(*) n FROM opportunity_bank").first<{ n: number }>())?.n;
    assert.equal(count, 142, "nothing was deleted");
    for (const file of ["src/app/api/opportunity-bank/route.ts", "src/app/api/opportunity-bank/[id]/route.ts"]) assert.doesNotMatch(readFileSync(file, "utf8"), /export async function DELETE/, `${file} has no DELETE`);
  } finally { await proxy.dispose(); }
});

test("add and edit refuse a missing required field, a long text, an unknown country, position or group, and extra fields", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = { database, now: () => NOW };
    const refuse = async (body: unknown, message: RegExp) => {
      const response = await bankListRoute(request("/api/opportunity-bank", "POST", body), deps, ADMIN);
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match((await response.json() as { error: string }).error, message);
    };
    await refuse({ ...NEW, country: "" }, /Choose the country/);
    await refuse({ ...NEW, country: "XX" }, /Choose the country/);
    await refuse({ ...NEW, league: "  " }, /Enter the league or tier/);
    await refuse({ ...NEW, league: "x".repeat(61) }, /league or tier to 60/);
    await refuse({ ...NEW, passportRule: "" }, /Enter the passport rule/);
    await refuse({ ...NEW, passportRule: "x".repeat(121) }, /passport rule to 120/);
    await refuse({ ...NEW, passportGroup: "eu" }, /passport group/);
    await refuse({ ...NEW, pay: "" }, /Enter the pay/);
    await refuse({ ...NEW, pay: "x".repeat(81) }, /pay to 80/);
    await refuse({ ...NEW, perks: "x".repeat(121) }, /perks to 120/);
    await refuse({ ...NEW, requirements: "x".repeat(201) }, /requirements to 200/);
    await refuse({ ...NEW, timing: "x".repeat(81) }, /timing to 80/);
    await refuse({ ...NEW, positions: ["FB"] }, /listed position/);
    await refuse({ ...NEW, salary: 1 }, /./);
    const edit = await bankRowRoute(request("/api/opportunity-bank/bank-002", "PATCH", { ...NEW, pay: "" }), deps, ADMIN, "bank-002");
    assert.equal(edit.status, 400, "an edit validates the same way");
    assert.equal(bankSchema.safeParse({ ...NEW, league: "Real Madrid CF" }).success, true, "a club-looking league is a warning in the form, not a refusal");
  } finally { await proxy.dispose(); }
});

test("other roles, partners, players, a disabled account, signed out and a cross-site write are refused", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const deps = { database, now: () => NOW };
    for (const [who, user] of Object.entries(REFUSED)) {
      const status = who === "disabled admin" ? 401 : 403;
      assert.equal((await bankListRoute(request("/api/opportunity-bank", "GET"), deps, user)).status, status, `${who}: list`);
      assert.equal((await bankListRoute(request("/api/opportunity-bank", "POST", NEW), deps, user)).status, status, `${who}: add`);
      assert.equal((await bankRowRoute(request("/api/opportunity-bank/bank-001", "PATCH", { archived: true }), deps, user, "bank-001")).status, status, `${who}: archive`);
    }
    assert.equal((await bankListRoute(request("/api/opportunity-bank", "GET"), deps, null)).status, 401, "signed out");
    assert.equal((await bankListRoute(request("/api/opportunity-bank", "POST", NEW, "https://evil.example"), deps, ADMIN)).status, 403, "cross-site write");
    assert.equal((await bankListRoute(request("/api/opportunity-bank", "GET"), deps, { ...ADMIN, mustChangePassword: true })).status, 403, "must change password first");
    assert.equal((await listBank(database)).filter(row => row.archived).length, 0, "nothing changed");
  } finally { await proxy.dispose(); }
});

test("the breadcrumb names the page", () => {
  assert.deepEqual(breadcrumbsFor("/opportunity-bank", "admin"), [{ label: "Dashboard", href: "/" }, { label: "Opportunity Bank" }]);
});
