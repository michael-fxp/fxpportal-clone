import assert from "node:assert/strict";
import test from "node:test";
import { HUB_KEYS } from "../src/lib/hubs";
import type { ApprovalViewer } from "../src/lib/player-approvals";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { decideApproval } from "../src/server/player-approvals";
import { runSync } from "../src/server/player-sync";
import { parsePlayerQuery } from "../src/lib/player-query";
import { playerCounts, playerStatus, queryPlayers } from "../src/server/players-store";
import { validAnswers } from "./onboarding-fixtures";
import { applyMigrationFile, openPortalDb } from "./portal-db";
import { configFor, fakeGhl, ghlFetch, person, ACTIVE } from "./player-import-fixtures";

/* Approved players on read-only GHL (staging): the approval lists them in `player_contacts` from the submission; migration 0028 backfills older ones. */
const ORIGIN = "https://portal.test";
const APPROVER: ApprovalViewer = { id: "approver-1", email: "approver@example.com", name: "Approver", role: "admin", status: "active", mustChangePassword: false, hubs: HUB_KEYS, isPlayerApprover: true };

/** GHL that answers reads (no duplicate, no fields) and records writes. `readOnly` is staging. */
function ghl(readOnly: boolean) {
  const writes: string[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const url = new URL(String(input)), method = init?.method ?? "GET";
    if (method !== "GET") writes.push(`${method} ${url.pathname}`);
    if (url.pathname.startsWith("/locations/")) return Response.json({ customFields: [] });
    if (method === "POST" && url.pathname === "/contacts/") return Response.json({ contact: { id: "c-real" } });
    return Response.json({});
  }) as unknown as typeof fetch;
  const config: GhlConfig = { token: "t", locationId: "loc", contactType: "customer", fetchImpl, readOnly };
  return { writes, config };
}

async function submit(database: D1Database, id: string, first: string, last: string, email: string, extra: { status?: string; ghl?: string; plan?: string } = {}) {
  const answers = validAnswers({ firstName: first, lastName: last, playerEmail: email, paymentPlan: extra.plan ?? "split" });
  const at = "2026-11-01T09:00:00.000Z";
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,version,decided_at) VALUES (?,?,?,?,?,?,?,'[]',?,1,?)")
    .bind(id, at, at, at, email, extra.ghl ?? null, JSON.stringify(answers), extra.status ?? "pending_review", extra.status === "approved" ? at : null).run();
}
async function approve(database: D1Database, id: string, config: GhlConfig) {
  const request = new Request(`${ORIGIN}/api/approvals/${id}/decision`, {
    method: "POST", body: JSON.stringify({ decision: "approve", version: 1, paymentCheck: true }), headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json" },
  });
  return decideApproval(request, { database, session: async () => APPROVER, ghl: async () => config, now: () => Date.parse("2026-11-12T10:00:00Z") }, id);
}
const seedMarker = (database: D1Database) => database.prepare("INSERT OR IGNORE INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();

test("read-only GHL: an approval lists the player in Onboarding, searchable by name and email, counted, with the submission's contact ID", async () => {
  const { proxy, database } = await openPortalDb(); resetFieldCache();
  try {
    await seedMarker(database);
    await submit(database, "s1", "Zoë", "Staging", "zoe@example.test");
    const { writes, config } = ghl(true);
    assert.equal((await approve(database, "s1", config)).status, 200);
    assert.deepEqual(writes, [], "read-only GHL is never written");
    const contactId = (await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = 's1'").first<{ ghl_contact_id: string }>())!.ghl_contact_id;
    assert.match(contactId, /^skipped-/);
    const row = await database.prepare("SELECT first_name, last_name, email, status, added_by FROM player_contacts WHERE contact_id = ?").bind(contactId).first();
    assert.deepEqual(row, { first_name: "Zoë", last_name: "Staging", email: "zoe@example.test", status: "onboarding", added_by: "portal-approval" });
    assert.equal(await playerStatus(database, contactId), "onboarding");
    assert.equal((await playerCounts(database)).onboarding, 1);
    for (const q of ["Zoë Staging", "staging", "zoe@example"]) {
      const page = await queryPlayers(database, parsePlayerQuery({ tab: "onboarding", q }));
      assert.deepEqual(page.rows.map(player => [player.id, player.name, player.paymentPlan]), [[contactId, "Zoë Staging", "split"]], q);
    }
    assert.equal((await queryPlayers(database, parsePlayerQuery("tab=active"))).total, 0, "not in another tab");
    const tab = await queryPlayers(database, parsePlayerQuery("tab=onboarding"));
    assert.deepEqual(tab.rows.map(player => player.id), [contactId], "the Onboarding tab lists it once (no longer as a registration)");
  } finally { await proxy.dispose(); }
});

test("production (GHL writable): an approval adds no player_contacts row; the sync adds the real contact later as before", async () => {
  const { proxy, database } = await openPortalDb(); resetFieldCache();
  try {
    await submit(database, "s1", "Real", "Player", "real@example.test");
    const { config } = ghl(false);
    assert.equal((await approve(database, "s1", config)).status, 200);
    assert.equal((await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id = 's1'").first<{ ghl_contact_id: string }>())?.ghl_contact_id, "c-real");
    assert.equal((await database.prepare("SELECT count(*) AS n FROM player_contacts").first<{ n: number }>())?.n, 0);
  } finally { await proxy.dispose(); }
});

test("a GHL sync run neither removes nor overwrites a portal-only player", async () => {
  const { proxy, database } = await openPortalDb(); resetFieldCache();
  const realFetch = globalThis.fetch, state = fakeGhl([person("c-act", "Act", "New", { tags: ACTIVE })]);
  globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(state)(input as string, init)) as typeof fetch;
  try {
    await seedMarker(database);
    await submit(database, "s1", "Kept", "Player", "kept@example.test", { status: "approved", ghl: "skipped-1" });
    await applyMigrationFile(database, "0028_portal_only_players.sql");
    const before = await database.prepare("SELECT * FROM player_contacts WHERE contact_id = 'skipped-1'").first();
    const run = await runSync(database, "cron", async () => configFor(state));
    assert.equal(run.status, "done");
    assert.deepEqual(await database.prepare("SELECT * FROM player_contacts WHERE contact_id = 'skipped-1'").first(), before);
    // Issue #532: the sync adds no player, so the GHL contact c-act is not added.
    assert.deepEqual(await playerCounts(database), { onboarding: 1, active: 0, paused: 0, completed: 0 });
  } finally { globalThis.fetch = realFetch; await proxy.dispose(); }
});

test("migration 0028 backfills approved skipped- submissions only, and running it again changes nothing", async () => {
  const { proxy, database } = await openPortalDb("0027_player_account_contacts.sql");
  try {
    await submit(database, "a", "Ann", "Old", "ann@example.test", { status: "approved", ghl: "skipped-a", plan: "full" });
    await submit(database, "b", "Ben", "Real", "ben@example.test", { status: "approved", ghl: "c-ben" });
    await submit(database, "c", "Cat", "Rejected", "cat@example.test", { status: "rejected", ghl: "skipped-c" });
    await submit(database, "d", "Dan", "Pending", "dan@example.test");
    await applyMigrationFile(database, "0028_portal_only_players.sql");
    const rows = async () => (await database.prepare("SELECT contact_id, status, list_json FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; status: string; list_json: string }>()).results;
    const first = await rows();
    assert.deepEqual(first.map(row => [row.contact_id, row.status]), [["skipped-a", "onboarding"]]);
    assert.deepEqual([JSON.parse(first[0].list_json).name, JSON.parse(first[0].list_json).paymentPlan], ["Ann Old", "full"]);
    await database.prepare("UPDATE player_contacts SET status = 'active' WHERE contact_id = 'skipped-a'").run();
    await applyMigrationFile(database, "0028_portal_only_players.sql");
    assert.deepEqual((await rows()).map(row => [row.contact_id, row.status]), [["skipped-a", "active"]], "a status set since stays");
  } finally { await proxy.dispose(); }
});
