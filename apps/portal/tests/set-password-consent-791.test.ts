import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import { PARENT_NOT_CONNECTED, PRIVACY_TICK_REFUSED, PRIVACY_VERSION } from "../src/lib/privacy";
import type { PrivacyTick } from "../src/lib/privacy";
import { createAccountAuth } from "../src/server/account-auth";
import { inviteLanding } from "../src/server/invite-landing";
import { tokenHash } from "../src/server/password";
import { exportPlayerData } from "../src/server/privacy";
import { tickOfLink } from "../src/server/set-password-consent";
import { applyMigrationFile, openPortalDb } from "./portal-db";

/* Issue #791: a new player ticks the Privacy Policy on the set-password screen; a parent or guardian ticks for a player under 18. The server decides which tick a link needs. */
const ORIGIN = "https://portal.test", PASSWORD = "a-good-password-1";
/** The date of birth of someone `years` old whose birthday was `offset` days ago, in the business zone. A 29 February is moved back, so the date is real in every year. */
const born = (years: number, offset = 0) => {
  const today = new Date(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date())) - offset * 86_400_000);
  return `${today.getUTCFullYear() - years}-${today.toISOString().slice(5, 10).replace("02-29", "02-28")}`;
};

async function world() {
  const opened = await openPortalDb(), { database } = opened;
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  let nr = 0;
  const account = (id: string, role: string, status = "invited") =>
    run("INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (?,?,?,0,?,?,0,0)", id, `Name-${id}`, `${id}@example.test`, role, status);
  /** A player with a new-flow plan that holds this date of birth (null: none on record). */
  const player = async (id: string, dateOfBirth: string | null, status = "invited") => {
    await account(id, "player", status);
    await run("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version,player_account_id,flow_version) VALUES (?,?,?,?,?,'{}','[]','awaiting_payment',1,?,2)",
      `sub-${id}`, "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z", `${id}@example.test`, id);
    if (dateOfBirth) await run("INSERT INTO player_profiles(id,user_id,date_of_birth) VALUES (?,?,?)", `pp-${id}`, id, dateOfBirth);
  };
  const link = async (accountId: string, kind: "invite" | "reset" = "invite") => {
    const token = (++nr).toString(16).padStart(64, "0"), hash = await tokenHash(token);
    if (kind === "invite") await run("INSERT INTO invitations(id,user_id,token_hash,expires_at) VALUES (?,?,?,datetime('now','+7 days'))", `inv-${nr}`, accountId, hash);
    await run("INSERT INTO auth_tokens(token_hash,account_id,kind,expires_at,created_at) VALUES (?,?,?,9999999999,1)", hash, accountId, kind);
    return token;
  };
  const child = (parentId: string, playerId: string) => run("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?,?)", parentId, playerId);
  /** The GHL contact copy linked to a player's login. */
  const contact = async (accountId: string, email: string, dateOfBirth: string, status = "active") => {
    await run("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, contact_json, added_by, created_at, updated_at) VALUES (?,'Plan','P',?,?,?,'admin-1','2026-12-01','2026-12-01')", `c-${accountId}`, email, status, JSON.stringify({ id: `c-${accountId}`, dateOfBirth }));
    await run("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES (?,?,'admin-1')", accountId, `c-${accountId}`);
  };
  const auth = createAccountAuth(database, { APP_URL: ORIGIN, BUSINESS_TIME_ZONE: "Asia/Manila" });
  let ip = 0;
  const submit = (token: string, extra: Record<string, unknown> = {}) => auth.handler(new Request(`${ORIGIN}/api/auth/reset-password`, {
    method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": `10.7.91.${++ip}` }, body: JSON.stringify({ token, newPassword: PASSWORD, ...extra }),
  }));
  const consents = async () => (await database.prepare("SELECT kind, version, actor_account_id, account_id, respondent FROM account_consents ORDER BY account_id").all()).results;
  const state = async (id: string) => [
    await database.prepare("SELECT status FROM account WHERE id=?").bind(id).first<string>("status"),
    await database.prepare("SELECT count(*) n FROM credential WHERE userId=? AND password IS NOT NULL").bind(id).first<number>("n"),
  ];
  const tick = (token: string) => tickOfLink(database, token, Date.now(), "Asia/Manila");
  return { ...opened, run, account, player, contact, link, child, submit, consents, state, tick };
}
const row = (playerId: string, actorId: string, respondent: "player" | "guardian") => ({ kind: "set_password_tick", version: PRIVACY_VERSION, actor_account_id: actorId, account_id: playerId, respondent });

test("an adult player: no tick (a page opened before the release) or the wrong tick is refused with nothing written and the link still open; the tick sets the password and stores one record", async () => {
  const w = await world(), logged: string[] = [], { log, error, warn } = console;
  try {
    const birth = born(20);
    await w.player("ada", birth);
    const token = await w.link("ada");
    assert.equal(await w.tick(token), "player");
    console.log = console.error = console.warn = (...parts: unknown[]) => { logged.push(parts.join(" ")); };
    for (const extra of [{}, { privacyTick: null }, { privacyTick: true }, { privacyTick: "guardian" }, { privacyTick: "parent" }]) {
      const refused = await w.submit(token, extra);
      assert.deepEqual([refused.status, await refused.json(), refused.headers.get("set-cookie")], [400, PRIVACY_TICK_REFUSED, null], JSON.stringify(extra));
      assert.deepEqual([await w.state("ada"), await w.consents()], [["invited", 0], []]);
      assert.equal((await inviteLanding(w.database, token, Date.now())).state, "open", "the link still works");
    }
    const before = Date.now(), done = await w.submit(token, { privacyTick: "player" });
    assert.deepEqual([done.status, await done.json()], [200, { status: true, redirectTo: "/player/home" }]);
    assert.deepEqual([await w.state("ada"), await w.consents()], [["active", 1], [row("ada", "ada", "player")]]);
    const at = Date.parse((await w.database.prepare("SELECT accepted_at FROM account_consents").first<string>("accepted_at"))!);
    assert.ok(at >= before && at <= Date.now(), "the time of the tick");
    assert.equal((await w.submit(token, { privacyTick: "player" })).status, 400, "a used link");
    assert.equal((await w.consents()).length, 1);
    for (const secret of ["ada@example.test", "Name-ada", token, birth]) assert.ok(!logged.join("\n").includes(secret), "no personal data in the log");
  } finally { Object.assign(console, { log, error, warn }); await w.proxy.dispose(); }
});

test("which tick: under 18 (17 included), no date of birth, or marked as needing a guardian is a guardian's; the 18th birthday is the player's own", async () => {
  const w = await world();
  try {
    const cases: [string, string | null, PrivacyTick][] = [["p12", born(12), "guardian"], ["p17", born(17), "guardian"], ["eve", born(18, -2), "guardian"], ["day", born(18), "player"], ["p30", born(30), "player"], ["none", null, "guardian"]];
    for (const [id, date, expected] of cases) {
      await w.player(id, date);
      assert.equal(await w.tick(await w.link(id)), expected, id);
    }
    await w.player("flag", born(25)); await w.run("UPDATE player_profiles SET guardian_required = 1 WHERE user_id = 'flag'");
    assert.equal(await w.tick(await w.link("flag")), "guardian", "marked as needing a guardian");
    await w.player("plan", null);
    await w.run("UPDATE player_profiles SET date_of_birth = NULL WHERE user_id = 'plan'");
    await w.contact("plan", "plan@example.test", born(19));
    assert.equal(await w.tick(await w.link("plan")), "player", "the date of birth of the GHL contact copy");
  } finally { await w.proxy.dispose(); }
});

test("a player of 17: only the guardian tick is accepted, and the record says a guardian agreed; the player's data export shows it", async () => {
  const w = await world();
  try {
    await w.player("kid", born(17));
    const token = await w.link("kid");
    assert.equal((await w.submit(token, { privacyTick: "player" })).status, 400);
    assert.equal((await w.submit(token, { privacyTick: "guardian" })).status, 200);
    assert.deepEqual(await w.consents(), [row("kid", "kid", "guardian")]);
    await w.run("INSERT INTO privacy_consents(id,kind,version,accepted_at,submission_id,respondent,guardian_agreed) VALUES ('old','closer_tick','draft','2026-12-01T00:00:00.000Z','sub-kid','guardian',1)");
    const { consents } = (await exportPlayerData(w.database, "kid"))! as unknown as { consents: Record<string, unknown>[] };
    assert.deepEqual(consents.map(({ accepted_at, ...rest }) => { assert.ok(accepted_at); return rest; }), [
      { kind: "closer_tick", version: "draft", respondent: "guardian", guardian_agreed: 1 }, { kind: "set_password_tick", version: PRIVACY_VERSION, respondent: "guardian", guardian_agreed: 1 }]);
  } finally { await w.proxy.dispose(); }
});

test("a parent ticks once, recorded for each linked player under 18, never for an adult, disabled or unlinked one; with none under 18 there is no tick", async () => {
  const w = await world();
  try {
    await w.account("mum", "parent"); await w.account("dad", "parent");
    await w.player("kid-a", born(17)); await w.player("kid-b", null, "active"); await w.player("grown", born(19)); await w.player("gone", born(12), "disabled"); await w.player("other", born(12));
    for (const id of ["kid-a", "kid-b", "grown", "gone"]) await w.child("mum", id);
    await w.child("dad", "grown");
    const mum = await w.link("mum");
    assert.equal(await w.tick(mum), "parent");
    assert.deepEqual(await (await w.submit(mum)).json(), PRIVACY_TICK_REFUSED);
    assert.deepEqual([await w.state("mum"), await w.consents()], [["invited", 0], []]);
    const done = await w.submit(mum, { privacyTick: "parent" });
    assert.deepEqual([done.status, await done.json()], [200, { status: true, redirectTo: "/parent" }]);
    assert.deepEqual(await w.consents(), [row("kid-a", "mum", "guardian"), row("kid-b", "mum", "guardian")]);
    const dad = await w.link("dad");
    assert.equal(await w.tick(dad), null);
    assert.equal((await w.submit(dad)).status, 200);
    assert.equal((await w.consents()).length, 2, "an adult player agrees on their own screen");
  } finally { await w.proxy.dispose(); }
});

test("a parent's invite with no linked player whose account is not disabled is refused before anything is written, with its own message; it works again once staff connect the player", async () => {
  const w = await world();
  try {
    await w.player("kid", born(12)); await w.account("mum", "parent"); await w.child("mum", "kid");
    const token = await w.link("mum");
    const refused = async (why: string) => {
      assert.equal(await w.tick(token), "not_connected", why);
      for (const extra of [{}, { privacyTick: "parent" }, { privacyTick: "not_connected" }]) {
        const answer = await w.submit(token, extra);
        assert.deepEqual([answer.status, await answer.json(), answer.headers.get("set-cookie")], [400, PARENT_NOT_CONNECTED, null], why);
      }
      assert.deepEqual([await w.state("mum"), await w.consents()], [["invited", 0], []], why);
      assert.equal((await inviteLanding(w.database, token, Date.now())).state, "open", why);
    };
    await w.run("DELETE FROM parent_links WHERE parent_account_id = 'mum'"); await refused("staff removed the parent");
    await w.child("mum", "kid"); await w.run("UPDATE account SET status = 'disabled' WHERE id = 'kid'"); await refused("the only linked player is disabled");
    await w.run("UPDATE account SET status = 'invited' WHERE id = 'kid'");
    assert.equal(await w.tick(token), "parent");
    assert.deepEqual(await (await w.submit(token)).json(), PRIVACY_TICK_REFUSED, "connected again: the normal tick applies");
    assert.equal((await w.submit(token, { privacyTick: "parent" })).status, 200);
    assert.deepEqual(await w.consents(), [row("kid", "mum", "guardian")]);
    await w.run("DELETE FROM parent_links WHERE parent_account_id = 'mum'");
    const reset = await w.link("mum", "reset");
    assert.equal(await w.tick(reset), null);
    assert.equal((await w.submit(reset)).status, 200, "a password reset of an active parent is unchanged");
  } finally { await w.proxy.dispose(); }
});

test("a player who had a password, was disabled and is onboarded again ticks again: a second record is stored and the first stays; a reset link of the same account asks nothing", async () => {
  const w = await world();
  try {
    await w.player("ada", born(20));
    assert.equal((await w.submit(await w.link("ada"), { privacyTick: "player" })).status, 200);
    const read = async () => (await w.database.prepare("SELECT * FROM account_consents ORDER BY rowid").all()).results, first = await read();
    // As `ensurePlayerAccount` does for a new registration of a disabled player.
    await w.run("UPDATE account SET status = 'disabled' WHERE id = 'ada'");
    await w.run("UPDATE account SET status = 'invited', password_reset_required = 1, emailVerified = 0 WHERE id = 'ada'");
    const again = await w.link("ada");
    assert.equal(await w.tick(again), "player");
    assert.deepEqual(await (await w.submit(again)).json(), PRIVACY_TICK_REFUSED);
    assert.equal((await w.submit(again, { privacyTick: "player" })).status, 200);
    const both = await read();
    assert.deepEqual([both.length, both[0]], [2, first[0]]);
    assert.deepEqual(await w.consents(), [row("ada", "ada", "player"), row("ada", "ada", "player")]);
    const reset = await w.link("ada", "reset");
    assert.equal(await w.tick(reset), null);
    assert.equal((await w.submit(reset)).status, 200);
    assert.deepEqual(await read(), both);
  } finally { await w.proxy.dispose(); }
});

test("a parent ticks for a paused player under 18: pausing is a program status and the player's account stays enabled", async () => {
  const w = await world();
  try {
    await w.player("kid", born(15), "active"); await w.contact("kid", "kid@example.test", born(15), "paused"); await w.account("mum", "parent"); await w.child("mum", "kid");
    const token = await w.link("mum");
    assert.equal(await w.tick(token), "parent");
    assert.equal((await w.submit(token)).status, 400);
    assert.equal((await w.submit(token, { privacyTick: "parent" })).status, 200);
    assert.deepEqual(await w.consents(), [row("kid", "mum", "guardian")]);
  } finally { await w.proxy.dispose(); }
});

test("the date of birth of a linked contact with another email is never used: it may be a sibling's or a parent's, so a child could tick as an adult", async () => {
  const w = await world();
  try {
    await w.player("ada", null); await w.contact("ada", "ada@example.test", born(30));
    const token = await w.link("ada");
    assert.equal(await w.tick(token), "player", "the contact has the login's email");
    await w.run("UPDATE account SET email = 'ada.new@example.test' WHERE id = 'ada'");
    assert.equal(await w.tick(token), "guardian", "the login email was corrected: not proven to be 18");
    assert.equal((await w.submit(token, { privacyTick: "player" })).status, 400);
    assert.equal((await w.submit(token, { privacyTick: "guardian" })).status, 200);
    assert.deepEqual(await w.consents(), [row("ada", "ada", "guardian")]);
  } finally { await w.proxy.dispose(); }
});

test("staff, closer, admin and partner invites and every password reset need no tick and store nothing", async () => {
  const w = await world();
  try {
    for (const role of ["staff", "closer", "admin", "partner"]) {
      await w.account(`new-${role}`, role);
      const token = await w.link(`new-${role}`);
      assert.equal(await w.tick(token), null, role);
      assert.equal((await w.submit(token)).status, 200, role);
    }
    await w.player("kid", born(12), "active"); await w.account("mum", "parent", "active"); await w.child("mum", "kid"); await w.account("sam", "staff", "active");
    for (const id of ["kid", "mum", "sam"]) {
      const token = await w.link(id, "reset");
      assert.equal(await w.tick(token), null, id);
      const done = await w.submit(token);
      assert.deepEqual([done.status, await done.json()], [200, { status: true }], id);
    }
    assert.deepEqual(await w.consents(), []);
    for (const token of [null, "", "nope", "f".repeat(64)]) assert.equal(await tickOfLink(w.database, token, Date.now()), null);
  } finally { await w.proxy.dispose(); }
});

test("two requests at once give one password and one record; a record that cannot be stored leaves the password unset and the link open", async () => {
  const w = await world();
  try {
    await w.player("two", born(20)); await w.player("fail", born(20));
    const token = await w.link("two"), answers = await Promise.all([1, 2, 3].map(() => w.submit(token, { privacyTick: "player" })));
    assert.deepEqual(answers.map(answer => answer.status).sort(), [200, 400, 400]);
    assert.deepEqual(await w.consents(), [row("two", "two", "player")]);
    const failing = await w.link("fail");
    await w.database.prepare("CREATE TRIGGER no_consent BEFORE INSERT ON account_consents BEGIN SELECT RAISE(ABORT, 'refused'); END").run();
    assert.equal((await w.submit(failing, { privacyTick: "player" })).status, 400);
    assert.deepEqual(await w.state("fail"), ["invited", 0]);
    assert.equal((await inviteLanding(w.database, failing, Date.now())).state, "open");
    await w.database.prepare("DROP TRIGGER no_consent").run();
    assert.equal((await w.submit(failing, { privacyTick: "player" })).status, 200, "the same link works afterwards");
  } finally { await w.proxy.dispose(); }
});

test("the migration only adds a table: every consent row and the table it is in stay as they were", async () => {
  const migration = readdirSync("migrations").find(name => name.endsWith("_account_consents.sql"))!, { proxy, database } = await openPortalDb(migration.slice(0, 4));
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status) VALUES ('p','P','p@example.test','player','active')").run();
    await database.batch(["closer_tick", "pay_form_tick", "guardian"].map((kind, index) => database.prepare("INSERT INTO privacy_consents(id,kind,version,accepted_at,account_id,respondent,guardian_agreed) VALUES (?,?,'draft',?,'p','player',0)").bind(`c-${index}`, kind, `2026-11-0${index + 1}`)));
    const read = async () => [(await database.prepare("SELECT rowid, * FROM privacy_consents ORDER BY rowid").all()).results, (await database.prepare("SELECT name, sql FROM sqlite_master WHERE name <> 'account_consents' AND tbl_name <> 'account_consents' ORDER BY name").all()).results];
    const before = await read();
    assert.equal(before[0]!.length, 3);
    await applyMigrationFile(database, migration);
    assert.deepEqual(await read(), before);
  } finally { await proxy.dispose(); }
});
