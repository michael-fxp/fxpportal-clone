import test from "node:test";
import { readQueueFilters } from "../src/lib/opportunity-request-queue";
import { requestPreview, requestPreviewRoute, requestQueuePage } from "../src/server/opportunity-request-queue";
import { changeRequestStatus } from "../src/server/opportunity-requests";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { seedTestPriceList } from "./onboarding-fixtures";
import { openPortalDb } from "./portal-db";

/* Issue #862: the made-up people, opportunities and requests of the Player requests tests, and the server functions they call. */
export const NOW = Date.parse("2026-11-25T10:00:00Z"), HOUR = 3_600_000, ZONE = "Europe/London", ORIGIN = "http://localhost:3000", AT = "2026-11-18T02:00:00Z";
export const NOTE = "Zebra-note: too slow for this club";
export const user = (id: string, role: string, extra: Record<string, unknown> = {}) => ({ id, name: id, email: `${id}@example.test`, role, status: "active", mustChangePassword: false, hubs: [] as string[], ...extra });
export const ADMIN = user("admin-1", "admin"), RECRUITER = user("recruit-1", "staff", { hubs: ["recruitment"] });
type Session = Parameters<typeof requestPreviewRoute>[1];
export const viewer = (value: ReturnType<typeof user> | null) => value as unknown as Session;
export const hoursAgo = (hours: number) => new Date(NOW - hours * HOUR).toISOString();
export const captured = async <T>(work: () => Promise<T>) => {
  const { error, log } = console, lines: string[] = [];
  console.error = console.log = (...parts: unknown[]) => { lines.push(parts.join(" ")); };
  try { return { value: await work(), lines }; } finally { Object.assign(console, { error, log }); }
};
export const quietly = async <T>(work: () => Promise<T>) => (await captured(work)).value;
export const patch = (body: unknown, origin = ORIGIN) => new Request(`${ORIGIN}/api/opportunity-requests/x`, { method: "PATCH", headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });

/** New-flow live strikers: "fit" paid in full, "owing" with the second payment still open. Migrated: "mig" (nothing owed) and "mig-owing" (a balance in the stored copy). */
export const PLAYERS = { fit: "funds_received", owing: "funds_received_split" } as const satisfies Record<string, SeedState>;
export const FIT = `seed-pay-${PLAYERS.fit}`, OWING = `seed-pay-${PLAYERS.owing}`;

async function world() {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const batch = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  await batch(seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const [id, name, role, status] of [["admin-1", "Ada Admin", "admin", "active"], ["admin-off", "Gone Admin", "admin", "disabled"], ["recruit-1", "Rae Recruit", "staff", "active"], ["recruit-off", "Old Recruit", "staff", "disabled"],
    ["creative-1", "Cleo Creative", "staff", "active"], ["closer-1", "Clay Closer", "closer", "active"], ["guard-1", "Gwen Guardian", "parent", "active"], ["mig", "Mika Migrated", "player", "active"], ["mig-owing", "Otto Owing", "player", "active"]])
    await run("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES (?,?,?,?,?,1)", id, name, `${id}@example.test`, role, status);
  await run("INSERT INTO user_hub_access(user_id, hub) VALUES ('recruit-1','recruitment'), ('recruit-off','recruitment'), ('creative-1','creatives')");
  for (const state of Object.values(PLAYERS)) {
    await batch(seedPlayerSql(state, { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn: "2026-11-27" }));
    const submission = seedSubmissionId(state);
    await run("UPDATE payment_plans SET playing_level = 'Semi Pro', offer_zone = ?, profile_json = ? WHERE submission_id = ?", ZONE, JSON.stringify({ dateOfBirth: "2005-03-01", passports: "Brazil", positions: ["ST"] }), submission);
    await run("INSERT INTO payment_plan_extras(submission_id, profile_live_at, club_outreach_started_at) VALUES (?1, ?2, ?2) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at, club_outreach_started_at = excluded.club_outreach_started_at", submission, AT);
    await run(`INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES (?1,'','',?2,'active','portal','t','t') ON CONFLICT(contact_id) DO UPDATE SET status = 'active'`, seedContactId(state), `${state}@example.test`);
  }
  await run("UPDATE account SET name = 'Fia Fit' WHERE id = ?", FIT); await run("UPDATE account SET name = 'Uma Unpaid' WHERE id = ?", OWING);
  for (const [id, balance] of [["mig", null], ["mig-owing", { totalMinor: 500000, paidMinor: 100000, dueOn: "2026-12-01" }]] as const) {
    await run(`INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,ghl_status,list_json) VALUES (?,'M','M',?,'active','import','t','t',?,'active',?)`,
      `c-${id}`, `${id}@example.test`, AT, JSON.stringify({ level: "Amateur", ...(balance ? { balance } : {}) }));
    await run("INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES (?,?,'admin')", id, `c-${id}`);
  }
  const role = (id: string, { country = "SE", division = "Division 2", status = "open", archived = false, passport = "any" } = {}) => run(`INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, updated_at, division,
    positions_json, status, archived_at) VALUES (?,?,'Semi Pro','ST','trial','2026-11-24',?,?,?,?,'["ST"]',?,?)`, id, country, passport, AT, AT, division, status, archived ? AT : null);
  await role("se-open"); await role("no-closed", { country: "NO", division: "Second League", status: "closed" }); await role("dk-arch", { country: "DK", division: "Third Tier", status: "closed", archived: true });
  /** A request as an earlier step left it. */
  const ask = async (id: string, account: string, { opportunity = "se-open", status = "requested", at = hoursAgo(1), by = null as string | null } = {}) => {
    await run("INSERT INTO opportunity_requests(id, opportunity_id, account_id, status, created_at, status_at, status_by, requested_by) VALUES (?,?,?,?,?,?,?,?)", id, opportunity, account, status, at, at, by ?? account, by ?? account);
    return id;
  };
  let clock = NOW;
  const flow: FlowDeps = { database, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => clock };
  const deps = { database, zone: ZONE, now: () => clock };
  const set = (id: string, status: string, note?: string, actor: { id: string } = ADMIN) => quietly(() => changeRequestStatus(deps, actor, id, status, note));
  const statusOf = async (id: string) => (await database.prepare("SELECT status FROM opportunity_requests WHERE id = ?").bind(id).first<{ status: string }>())!.status;
  const decisions = async (id: string) => (await database.prepare("SELECT from_status, status, by_id, note FROM opportunity_request_decisions WHERE request_id = ? ORDER BY at, rowid").bind(id).all<{ from_status: string; status: string; by_id: string; note: string | null }>()).results;
  const notices = async (kind: string) => (await database.prepare("SELECT account_id, title, body, href FROM notifications WHERE kind = ? ORDER BY account_id").bind(kind).all<{ account_id: string; title: string; body: string | null; href: string }>()).results;
  const count = async (sql: string) => (await database.prepare(sql).first<{ n: number }>())!.n;
  /** Everything a status change writes: nothing of it may move on a refusal. */
  const written = async () => Object.fromEntries(await Promise.all(["opportunity_request_decisions", "plan_events", "notifications", "opportunity_responses", "opportunity_request_pauses"].map(async table => [table, await count(`SELECT COUNT(*) n FROM ${table}`)] as const)));
  const list = (query = "") => requestQueuePage(deps, readQueueFilters(new URLSearchParams(query)));
  const ids = async (query = "") => (await list(query)).rows.map(row => row.id);
  const preview = (id: string, hosted = false) => requestPreview({ ...deps, hostedCv: async () => hosted }, id);
  return { ...opened, database, run, role, ask, flow, deps, set, statusOf, decisions, notices, count, written, list, ids, preview, setClock: (ms: number) => { clock = ms; } };
}
export type World = Awaited<ReturnType<typeof world>>;
export const withWorld = (name: string, work: (w: World) => Promise<void>) => test(name, async () => {
  const w = await world();
  try { await work(w); } finally { await w.proxy.dispose(); }
});
