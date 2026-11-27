import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/*
 * Issue #268 (plan 0116), migration 0079: `account` is rebuilt so its role CHECK also allows 'partner'. A DROP of `account` cascades into, or nulls, every row that
 * points at it, so the migration sets aside and restores every table in the account foreign-key closure. These tests read that closure from the database itself
 * (pragma_foreign_key_list on 0001..0078), so a table the migration misses fails here, and they seed one row in every linked table and check nothing changed.
 */
const BEFORE = "0078_checkins.sql", M0079 = "0079_partner_role.sql";
type Edge = { child: string; parent: string; onDelete: string };

/** Every foreign key between the database's own tables. */
async function edges(database: D1Database): Promise<Edge[]> {
  const tables = (await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'").all<{ name: string }>()).results.map(row => row.name);
  const out: Edge[] = [];
  for (const child of tables) {
    for (const key of (await database.prepare("SELECT \"table\" AS parent, on_delete FROM pragma_foreign_key_list(?)").bind(child).all<{ parent: string; on_delete: string }>()).results) out.push({ child, parent: key.parent, onDelete: key.on_delete });
  }
  return out;
}

/** Every table that references `account`, directly or through another table that does. */
function closure(all: readonly Edge[]): string[] {
  const found = new Set<string>(["account"]);
  for (let grew = true; grew;) {
    grew = false;
    for (const edge of all) if (found.has(edge.parent) && !found.has(edge.child)) { found.add(edge.child); grew = true; }
  }
  found.delete("account");
  return [...found].sort();
}

/** The order the migration restores its stashes in (its INSERT ... FROM _stash_x lines). */
async function restoreOrder() {
  const sql = await readFile(resolve("migrations", M0079), "utf8");
  return [...sql.matchAll(/^INSERT INTO (\w+) SELECT \* FROM _stash_\1;$/gm)].map(match => match[1]!);
}

test("0079 sets aside every table in the account foreign-key closure, read from pragma_foreign_key_list, and restores parents before children", async () => {
  const { proxy, database } = await openPortalDb(BEFORE);
  try {
    const all = await edges(database), linked = closure(all), sql = await readFile(resolve("migrations", M0079), "utf8"), order = await restoreOrder();
    assert.ok(linked.length >= 37, `the closure on main had 37 tables when 0079 was written; found ${linked.length}`);
    for (const table of linked) {
      assert.ok(new RegExp(`^CREATE TABLE _stash_${table} AS SELECT \\* FROM ${table};$`, "m").test(sql), `${table} is set aside`);
      assert.ok(new RegExp(`^DELETE FROM ${table};$`, "m").test(sql), `${table} is emptied before the drop`);
      assert.ok(new RegExp(`^DROP TABLE _stash_${table};$`, "m").test(sql), `the stash of ${table} is dropped`);
    }
    assert.deepEqual([...order].sort(), linked, "every linked table is restored, and nothing else");
    for (const edge of all.filter(edge => linked.includes(edge.child) && linked.includes(edge.parent))) {
      assert.ok(order.indexOf(edge.parent) < order.indexOf(edge.child), `${edge.parent} is restored before its child ${edge.child}`);
    }
    const deletes = [...sql.matchAll(/^DELETE FROM (\w+);$/gm)].map(match => match[1]!);
    for (const edge of all.filter(edge => linked.includes(edge.child) && linked.includes(edge.parent))) {
      assert.ok(deletes.indexOf(edge.child) < deletes.indexOf(edge.parent), `${edge.child} is emptied before its parent ${edge.parent}`);
    }
    const triggers = (await database.prepare("SELECT count(*) n FROM sqlite_master WHERE type IN ('trigger','view')").first<{ n: number }>())?.n;
    assert.equal(triggers, 0, "no trigger or view needs recreating (if one is added, 0079 must recreate it)");
  } finally { await proxy.dispose(); }
});

/** One row in every linked table (and the parents those rows need), as the tables stand after 0078. Values are distinct so a swapped column shows. */
const SEED = [
  "INSERT INTO account(id,name,email,emailVerified,role,status,password_hash,password_reset_required,must_change_password,is_player_approver,lastActiveAt,is_funds_reviewer,notification_sound,is_vat_reviewer,whatsapp,createdAt,updatedAt) VALUES ('admin-a','Ada','ada@example.test',1,'admin','active','h',0,0,1,'2026-11-01T00:00:00Z',1,0,1,'+447700900123','2026-01-01 00:00:00','2026-01-02 00:00:00')",
  "INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password,banned,banReason,image) VALUES ('player-a','Pia','pia@example.test',1,'player','active',0,0,0,NULL,'img')",
  "INSERT INTO account(id,name,email,role,status) VALUES ('parent-a','Pat','pat@example.test','parent','invited')",
  "INSERT INTO account(id,name,email,role,status) VALUES ('closer-a','Cy','cy@example.test','closer','disabled')",
  "INSERT INTO account(id,name,email,role,status) VALUES ('staff-a','Sam','sam@example.test','staff','active')",
  "INSERT INTO session(id,expiresAt,token,userId,ipAddress,userAgent) VALUES ('s-1','2099-01-01T00:00:00.000Z','tok-1','admin-a','203.0.113.1','UA')",
  "INSERT INTO invitations(id,user_id,token_hash,expires_at,sent_at,send_error) VALUES ('inv-1','parent-a','th','2099-01-01 00:00:00','2026-11-01','none')",
  "INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,claim,created_at) VALUES ('hash-1','parent-a','invite',9999999999,NULL,1)",
  "INSERT INTO credential(id,accountId,providerId,userId,password) VALUES ('cr-1','admin-a','credential','admin-a','hash')",
  "INSERT INTO legacy_credentials(id,accountId,providerId,userId,password) VALUES ('lc-1','admin-a','credential','admin-a','old-hash')",
  "INSERT INTO user_hub_access(user_id,hub) VALUES ('staff-a','recruitment')",
  "INSERT INTO sign_in_sessions(id,account_id,location,device,ip_address,created_at,status) VALUES ('sis-1','staff-a','Manila','Chrome','203.0.113.5','2026-10-20T01:00:00.000Z','success')",
  "INSERT INTO audit_events(id,actor_user_id,action,affected_user_id,metadata_json,created_at) VALUES ('aud-1','admin-a','user.updated','staff-a','{\"a\":1}','2026-11-02 00:00:00')",
  "INSERT INTO player_profiles(id,user_id,date_of_birth,guardian_required) VALUES ('pp-1','player-a','2010-01-01',1)",
  "INSERT INTO guardian_contacts(id,player_profile_id,name,email,phone,relationship) VALUES ('gc-1','pp-1','Gail','gail@example.test','5550100','parent')",
  "INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('player-a','contact-1','admin-a')",
  "INSERT INTO parent_links(parent_account_id,player_account_id) VALUES ('parent-a','player-a')",
  "INSERT INTO player_stages(account_id,stage,set_at,set_by,cause) VALUES ('player-a',3,'2026-11-03','admin-a','sent_to_club')",
  "INSERT INTO player_stage_history(id,account_id,stage,set_at,set_by,cause) VALUES ('psh-1','player-a',3,'2026-11-03','admin-a','club_responded')",
  "INSERT INTO player_markets(id,account_id,country,level_tier,sort,active,created_at,updated_at) VALUES ('pm-1','player-a','ES','Semi pro',2,0,'2026-11-04','2026-11-05')",
  "INSERT INTO club_feedback(id,account_id,body,kind,action,created_at) VALUES ('cf-1','player-a','Nice clip','video','upload_extra_clips','2026-11-06')",
  "INSERT INTO player_extra_clips(id,account_id,contact_id,feedback_id,url,created_at) VALUES ('pec-1','player-a','contact-1','cf-1','https://example.test/clip','2026-11-07')",
  "INSERT INTO opportunities(id,country,level_tier,position,kind,opportunity_on,passport,created_at,updated_at) VALUES ('op-1','PT','Low pro','ST','trial','2026-12-01','any','2026-11-01','2026-11-01')",
  "INSERT INTO opportunity_requests(id,opportunity_id,account_id,status,created_at,status_at) VALUES ('or-1','op-1','player-a','sent_to_club','2026-11-08','2026-11-09')",
  "INSERT INTO opportunity_responses(request_id,responded_at,responded_by,deadline_at,answer) VALUES ('or-1','2026-11-10','admin-a','2026-11-17','interested')",
  "INSERT INTO opportunity_request_pauses(account_id,paused_at,paused_by,reason) VALUES ('player-a','2026-11-11','admin-a','busy')",
  "INSERT INTO opportunity_alerts(opportunity_id,account_id,created_at,emailed_at) VALUES ('op-1','player-a','2026-11-12','2026-11-12')",
  "INSERT INTO message_threads(player_account_id,created_at,last_message_at) VALUES ('player-a','2026-11-13','2026-11-14')",
  "INSERT INTO messages(id,player_account_id,sender_side,sender_account_id,body,created_at) VALUES ('m-1','player-a','staff','admin-a','Hello','2026-11-14')",
  "INSERT INTO announcements(id,audience,body,created_at) VALUES ('an-1','live','News','2026-11-15')",
  "INSERT INTO announcement_recipients(announcement_id,account_id,read_at) VALUES ('an-1','player-a','2026-11-16')",
  "INSERT INTO privacy_consents(id,kind,version,accepted_at,account_id,respondent,guardian_agreed) VALUES ('pc-1','guardian','v1','2026-11-17','player-a','guardian',1)",
  "INSERT INTO deletion_requests(id,account_id,status,requested_at) VALUES ('dr-1','player-a','open','2026-11-18')",
  "INSERT INTO deletion_request_events(id,request_id,at,kind,actor_account_id) VALUES ('dre-1','dr-1','2026-11-18','requested','player-a')",
  "INSERT INTO partners(id,name,account_id,created_at,created_by,updated_at,updated_by) VALUES ('pa-1','Agency A','staff-a','2026-11-19','admin-a','2026-11-19','admin-a')",
  "INSERT INTO player_partners(contact_id,partner_id,assigned_by,assigned_at) VALUES ('contact-1','pa-1','admin-a','2026-11-20')",
  "INSERT INTO player_views(id,account_id,name,query,created_at,updated_at) VALUES ('pv-1','admin-a','Mine','tab=all','2026-11-21','2026-11-21')",
  "INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json) VALUES ('sub-1','pia@example.test','{}','{}')",
  "INSERT INTO welcome_pack_versions(id,r2_key,file_name,version_label,size_bytes,sha256,uploaded_by,uploaded_at) VALUES ('wpv-1','k','pack.pdf','v1',10,'sha','admin-a','2026-11-22')",
  "INSERT INTO welcome_pack_sends(id,submission_id,recipient,kind,status,version_id,sent_at) VALUES ('wps-1','sub-1','player','welcome','attached','wpv-1','2026-11-22')",
  "INSERT INTO checkins(id,account_id,cycle_on,due_at,outcome) VALUES ('ci-1','player-a','2026-11-23','2026-11-30','answered')",
  "INSERT INTO checkin_answers(checkin_id,answers_json,created_at) VALUES ('ci-1','{\"q\":1}','2026-11-24')",
  "INSERT INTO checkin_events(id,account_id,checkin_id,kind,at) VALUES ('ce-1','player-a','ci-1','answered','2026-11-24')",
  "INSERT INTO checkin_holds(id,account_id,starts_on,ends_on,reason,created_by,created_at) VALUES ('ch-1','player-a','2026-12-01','2026-12-10','injury','admin-a','2026-11-25')",
  "INSERT INTO checkin_final_notices(id,account_id,sent_at,sent_by,email_status) VALUES ('cfn-1','player-a','2026-11-26','admin-a','sent')",
];

/** Every row of `tables` and of account, as sorted JSON, so the order rows come back in does not matter. */
async function snapshot(database: D1Database, tables: readonly string[]) {
  const out: Record<string, string[]> = {};
  for (const table of ["account", ...tables]) out[table] = (await database.prepare(`SELECT * FROM ${table}`).all()).results.map(row => JSON.stringify(row)).sort();
  return out;
}
const indexes = async (database: D1Database) => (await database.prepare("SELECT name, tbl_name, sql FROM sqlite_master WHERE type='index' ORDER BY name").all()).results.map(row => JSON.stringify(row));
const columns = async (database: D1Database, table: string) => (await database.prepare(`SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${table}') ORDER BY cid`).all()).results;
const foreignKeys = async (database: D1Database, tables: readonly string[]) => {
  const out: Record<string, unknown[]> = {};
  for (const table of tables) out[table] = (await database.prepare("SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq").bind(table).all()).results;
  return out;
};

test("0079 keeps every row and value in all linked tables, their indexes and foreign keys, and every account column; it leaves no stash behind", async () => {
  const { proxy, database } = await openPortalDb(BEFORE);
  try {
    const linked = closure(await edges(database));
    for (const sql of SEED) await database.prepare(sql).run();
    const before = await snapshot(database, linked);
    for (const table of linked) assert.ok(before[table]!.length >= 1, `${table} has a seeded row, so its survival is checked`);
    const indexesBefore = await indexes(database), columnsBefore = await columns(database, "account"), keysBefore = await foreignKeys(database, linked);
    await applyMigrationFile(database, M0079);
    assert.deepEqual(await snapshot(database, linked), before, "every row of account and of each linked table is unchanged (no cascade, no SET NULL)");
    assert.deepEqual(await indexes(database), indexesBefore, "the same indexes on the same tables");
    assert.deepEqual(await columns(database, "account"), columnsBefore, "account keeps all 21 columns with their types, NOT NULL and defaults");
    assert.equal(columnsBefore.length, 21);
    assert.deepEqual(await foreignKeys(database, linked), keysBefore, "every child still points at account (and at each other) with the same ON DELETE");
    assert.equal((await database.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE '\\_stash%' ESCAPE '\\' OR name = 'account_new'").first<{ n: number }>())?.n, 0, "no stash table is left");
    assert.equal((await database.prepare("PRAGMA foreign_key_check").all()).results.length, 0);
  } finally { await proxy.dispose(); }
});

test("after 0079 a partner is a valid role and an unknown role is still refused; the other CHECKs and cascades still hold", async () => {
  const { proxy, database } = await openPortalDb(BEFORE);
  try {
    for (const sql of SEED) await database.prepare(sql).run();
    await applyMigrationFile(database, M0079);
    await database.prepare("INSERT INTO account(id,name,email,role) VALUES ('partner-a','Pa','pa@example.test','partner')").run();
    assert.deepEqual(await database.prepare("SELECT role,status,notification_sound,is_vat_reviewer,whatsapp FROM account WHERE id='partner-a'").first(), { role: "partner", status: "invited", notification_sound: 1, is_vat_reviewer: 0, whatsapp: null });
    await assert.rejects(database.prepare("INSERT INTO account(id,name,email,role) VALUES ('bogus-a','Bo','bo@example.test','bogus')").run(), "an unknown role is refused");
    await assert.rejects(database.prepare("UPDATE account SET status='paused' WHERE id='partner-a'").run(), "status keeps its CHECK");
    await assert.rejects(database.prepare("INSERT INTO account(id,name,email) VALUES ('dupe','D','ADA@example.test')").run(), "email stays unique ignoring case");
    await database.prepare("INSERT INTO session(id,expiresAt,token,userId) VALUES ('s-p','2099-01-01','tok-p','partner-a')").run();
    await database.prepare("DELETE FROM account WHERE id='partner-a'").run();
    assert.equal((await database.prepare("SELECT count(*) n FROM session WHERE userId='partner-a'").first<{ n: number }>())?.n, 0, "sessions still cascade with their account");
    await database.prepare("DELETE FROM user_hub_access WHERE user_id='staff-a'").run();
    await database.prepare("DELETE FROM audit_events").run();
    await database.prepare("UPDATE partners SET account_id=NULL").run();
    await database.prepare("DELETE FROM account WHERE id='staff-a'").run();
    assert.equal((await database.prepare("SELECT account_id FROM sign_in_sessions WHERE id='sis-1'").first<{ account_id: string | null }>())?.account_id, null, "sign-in history is still kept and unlinked");
  } finally { await proxy.dispose(); }
});
