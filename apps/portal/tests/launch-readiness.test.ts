import assert from "node:assert/strict";
import test from "node:test";
import { GET as readinessRoute } from "../src/app/api/players/import/readiness/route";
import { POST as exportRoute } from "../src/app/api/players/import/readiness/export/route";
import { READINESS_COUNTS, readinessCsv, readinessRows } from "../src/lib/launch-readiness";
import type { ReadinessCount, ReadinessCounts, ReadinessPlayer, ReadinessRow } from "../src/lib/launch-readiness";
import { EMPTY_BALANCE } from "../src/lib/ghl-balance";
import { planAccounts } from "../src/server/player-accounts";
import { readinessList, readinessSummary } from "../src/server/launch-readiness";
import { audits, cookieFor, importWorld, routeRequest, withBindings } from "./player-import-fixtures";

/*
 * Issue #505: the launch-readiness panel. A local D1 (every migration) with one fixture contact per count, plus a new flow-2 signup and a contact that is not migrated,
 * which never count. The panel numbers, the list rows and the CSV rows must agree. Every address is made up (@example.test).
 */
type Fixture = { id: string; first?: string; email?: string; cv?: boolean; youtube?: boolean; ghlVideo?: boolean; balance?: { totalMinor: number | null; paidMinor: number | null; dueOn: string | null } | null; migrated?: boolean; newFlow?: boolean; number?: number };
const PAID = { totalMinor: 200000, paidMinor: 200000, dueOn: null };
const FIXTURES: Fixture[] = [
  { id: "ready", cv: true, youtube: true, balance: PAID, number: 7 },                              // cv, youtube
  { id: "ghlvid", ghlVideo: true, balance: PAID },                                                  // youtube (GHL highlight link only), missing (no CV)
  { id: "nocv", balance: PAID },                                                                    // missing (neither)
  { id: "shared", email: "twins@example.test", cv: true, youtube: true, balance: PAID },            // shared_email (with the contact that is not migrated)
  { id: "bad", email: "not-an-email", cv: true, youtube: true, balance: PAID },                     // bad_email (not valid)
  { id: "noemail", email: "", cv: true, youtube: true, balance: PAID },                             // bad_email (none)
  { id: "owing", cv: true, youtube: true, balance: { totalMinor: 200000, paidMinor: null, dueOn: "2026-12-31" } }, // owing: total with paid empty counts as owing
  { id: "unknown", first: "=HYPERLINK(\"http://evil.test\")", cv: true, youtube: true, balance: null }, // unknown (no total); a formula-like name
  // Never counted: a contact that is not migrated (shares the email above), and a migrated contact with a flow-2 registration.
  { id: "legacy", email: "twins@example.test", migrated: false },
  { id: "signup", newFlow: true, balance: null },
];
const EXPECTED: ReadinessCounts = { cv: 6, youtube: 7, missing: 2, shared_email: 1, bad_email: 2, owing: 1, unknown: 1 };
const EXPECTED_IDS: Record<ReadinessCount, string[]> = {
  cv: ["bad", "noemail", "owing", "ready", "shared", "unknown"], youtube: ["bad", "ghlvid", "noemail", "owing", "ready", "shared", "unknown"], missing: ["ghlvid", "nocv"],
  shared_email: ["shared"], bad_email: ["bad", "noemail"], owing: ["owing"], unknown: ["unknown"],
};

async function world() {
  const opened = await importWorld(), { database } = opened;
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  for (const f of FIXTURES) {
    const contact = `c-${f.id}`, email = f.email ?? `${f.id}@example.test`;
    const list = { videoUrl: f.ghlVideo ? "https://youtu.be/ghl" : "", ...(f.balance ? { balance: f.balance } : {}) };
    await run(`INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,list_json) VALUES (?,?,?,?,'active','import','t','t',?,?)`,
      contact, f.first ?? f.id, "Test", email, f.migrated === false ? null : "2026-12-01", JSON.stringify(list));
    if (f.cv) await run("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES (?,?,?,'own','approved','t','t')", contact, `p-${f.id}`, f.id);
    if (f.youtube) {
      await run("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES (?,?,?,'done','t','t')", `v-${f.id}`, contact, f.id);
      await run("INSERT INTO player_video_youtube(video_id,url,set_at,set_by) VALUES (?,'https://youtu.be/abc','t','admin-1')", `v-${f.id}`);
    }
    if (f.number) await run("INSERT INTO player_numbers(contact_id,player_number,program_start,assigned_at,assigned_by) VALUES (?,?,'2026-01-01','t','admin-1')", contact, f.number);
    if (f.newFlow) await run(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,flow_version)
      VALUES (?,'t','t','t',?,?,'{}','{}','awaiting_payment','admin-1','admin-1@example.test',2)`, `sub-${f.id}`, email, contact);
  }
  return opened;
}

const ids = (rows: readonly { contactId: string }[]) => rows.map(row => row.contactId.slice(2)).sort();
/** The CSV's data rows (header dropped), each field unquoted. */
const csvRows = (csv: string) => csv.replace(/^﻿/, "").trimEnd().split("\r\n").slice(1).map(line => line.slice(1, -1).split('","').map(cell => cell.replaceAll('""', '"')));

test("one fixture per count: the panel numbers, the list rows and the CSV rows agree; new signups and contacts that are not migrated never count", async () => {
  const { proxy, database, files } = await world();
  try {
    const summary = await readinessSummary(database);
    assert.equal(summary.total, 8, "8 migrated players: the flow-2 signup and the contact that is not migrated are left out");
    assert.deepEqual(summary.counts, EXPECTED);
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1");
      const panel = await (await readinessRoute(routeRequest("/api/players/import/readiness", undefined, admin, "GET"))).json() as { total: number; counts: ReadinessCounts };
      assert.deepEqual(panel, summary, "the route answers the server function");
      for (const count of READINESS_COUNTS) {
        const list = await readinessRoute(routeRequest(`/api/players/import/readiness?count=${count}`, undefined, admin, "GET"));
        const rows = (await list.json() as { players: ReadinessRow[] }).players;
        assert.deepEqual(ids(rows), EXPECTED_IDS[count], `${count}: the list`);
        assert.equal(rows.length, panel.counts[count], `${count}: list rows = panel number`);
        const csv = await exportRoute(routeRequest("/api/players/import/readiness/export", { count }, admin));
        assert.equal(csv.status, 200);
        assert.match(csv.headers.get("content-type") ?? "", /^text\/csv/);
        assert.match(csv.headers.get("content-disposition") ?? "", /^attachment; filename="launch-readiness-[a-z-]+-\d{4}-\d{2}-\d{2}\.csv"$/);
        const lines = csvRows(await csv.text());
        assert.equal(lines.length, panel.counts[count], `${count}: CSV rows = panel number`);
        assert.deepEqual(lines.map(line => line[0].slice(2)).sort(), EXPECTED_IDS[count], `${count}: CSV contact IDs = list`);
      }
      const exported = await audits(database, "players.readiness_export");
      assert.deepEqual(exported.map(row => row.metadata), READINESS_COUNTS.map(count => ({ count })), "one audit row per export, the count name only");
      assert.ok(exported.every(row => row.actor_user_id === "admin-1"));
    });
  } finally { await proxy.dispose(); }
});

test("the count's own column, the player ID and the CSV header", async () => {
  const { proxy, database } = await world();
  try {
    const value = async (count: ReadinessCount, id: string) => (await readinessList(database, count)).find(row => row.contactId === `c-${id}`)!;
    assert.equal((await value("owing", "owing")).value, "€2,000 owing (€0 of €2,000 paid), due 31 Dec 2026");
    assert.equal((await value("unknown", "unknown")).value, "Balance unknown");
    assert.equal((await value("youtube", "ghlvid")).value, "GHL highlight");
    assert.equal((await value("youtube", "ready")).value, "Portal");
    assert.equal((await value("missing", "ghlvid")).value, "Approved CV");
    assert.equal((await value("missing", "nocv")).value, "Approved CV and YouTube link");
    assert.equal((await value("bad_email", "noemail")).value, "No email");
    assert.equal((await value("bad_email", "bad")).value, "Not a valid email");
    const ready = await value("cv", "ready");
    assert.deepEqual(ready, { contactId: "c-ready", playerId: "00007", name: "ready Test", email: "ready@example.test", status: "Active", value: "Approved" });
    const header = readinessCsv([], "owing").replace(/^﻿/, "").split("\r\n")[0];
    assert.equal(header, '"Contact ID","Player ID","Name","Email","Status","Balance"');
  } finally { await proxy.dispose(); }
});

test("the email counts follow planAccounts: what it skips as shared, invalid or no email is what the panel counts", async () => {
  const { proxy, database } = await world();
  try {
    const plan = await planAccounts(database, { environment: "local", testRecipients: "" });
    // planAccounts runs over every player contact: the contact that is not migrated shares the email too, and the signup has none of these problems.
    assert.equal(plan.skipped.shared_email, 2);
    assert.equal(plan.skipped.invalid_email + plan.skipped.no_email, (await readinessSummary(database)).counts.bad_email);
  } finally { await proxy.dispose(); }
});

test("CSV formula injection: a cell starting with =, +, - or @ gets a leading quote", () => {
  const player = (name: string, email: string): ReadinessPlayer => ({
    contactId: "c-x", playerNumber: null, name, email, status: "active", cvApproved: true, portalYoutube: false, ghlVideo: false, emailProblem: null, balance: EMPTY_BALANCE,
  });
  const rows = readinessRows(["=1+1", "+SUM(A1)", "-2", "@cmd", "Ana"].map((name, index) => player(name, `p${index}@example.test`)), "cv");
  const csv = readinessCsv(rows, "cv");
  for (const cell of ['"\'=1+1"', '"\'+SUM(A1)"', '"\'-2"', '"\'@cmd"', '"Ana"']) assert.ok(csv.includes(cell), cell);
});

test("admins only: 401 signed out, 403 for staff on the counts, the list and the export (and cross-origin on the export); 400 for an unknown count", async () => {
  const { proxy, database, files } = await world();
  try {
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1"), staff = await cookieFor(database, "staff-1");
      assert.equal((await readinessRoute(routeRequest("/api/players/import/readiness", undefined, "", "GET"))).status, 401);
      assert.equal((await readinessRoute(routeRequest("/api/players/import/readiness", undefined, staff, "GET"))).status, 403);
      assert.equal((await readinessRoute(routeRequest("/api/players/import/readiness?count=owing", undefined, staff, "GET"))).status, 403);
      assert.equal((await exportRoute(routeRequest("/api/players/import/readiness/export", { count: "owing" }, staff))).status, 403);
      assert.equal((await exportRoute(routeRequest("/api/players/import/readiness/export", { count: "owing" }, admin, "POST", "https://evil.test"))).status, 403);
      assert.equal((await readinessRoute(routeRequest("/api/players/import/readiness?count=nope", undefined, admin, "GET"))).status, 400);
      assert.equal((await exportRoute(routeRequest("/api/players/import/readiness/export", { count: "nope" }, admin))).status, 400);
      assert.deepEqual(await audits(database, "players.readiness_export"), [], "a refused export writes no audit row");
    });
  } finally { await proxy.dispose(); }
});
