import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { signInHistory, signInMetadata } from "../src/server/sign-in-sessions";
import { relativeSignInTime } from "../src/lib/sign-in-sessions";
import { carryOverPasswords } from "./portal-db";

test("sign-in metadata uses trusted context, parses common devices and handles missing values", () => {
  const request = new Request("https://portal.test", { headers: { "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "1.2.3.4", "cf-ipcountry": "US", "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36" } });
  assert.deepEqual(signInMetadata(request), { location: "Unknown", device: "Chrome - Windows", ip_address: "Unknown" });
  assert.deepEqual(signInMetadata(request, { country: "PH", city: "Manila" }), { location: "Manila, Philippines", device: "Chrome - Windows", ip_address: "203.0.113.9" });
  assert.deepEqual(signInMetadata(new Request("https://portal.test")), { location: "Unknown", device: "Unknown", ip_address: "Unknown" });
  for (const [ua, device] of [["Mozilla (iPhone) Version/18 Safari/605", "Safari - iOS"], ["Mozilla (Macintosh) Firefox/130", "Firefox - macOS"], ["Mozilla (Android) Chrome/130 EdgA/130", "Edge - Android"], ["Mozilla (Linux) Chrome/130 OPR/12", "Opera - Linux"]]) {
    assert.equal(signInMetadata(new Request("https://portal.test", { headers: { "user-agent": ua, "cf-connecting-ip": "invalid" } }), {}).device, device);
  }
  assert.equal(relativeSignInTime("2026-10-21T00:00:00Z", Date.parse("2026-10-21T00:02:00Z")), "2 minutes ago");
});

test("login history records outcomes and rate limits; API isolates accounts and pages each time range", async () => {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: resolve("wrangler.jsonc"), persist: false });
  const database = proxy.env.DB;
  try {
    for (const filename of ["0001_identity.sql", "0002_account_auth.sql", "0003_roles_hub_access.sql", "0004_must_change_password.sql", "0005_sign_in_sessions.sql", "0010_player_approver.sql", "0023_better_auth_credential.sql"]) {
      const sql = await readFile(resolve("migrations", filename), "utf8");
      await database.batch(sql.replace(/--[^\n]*/g, "").split(";").map(s => s.trim()).filter(Boolean).map(s => database.prepare(s)));
    }
    const password = "History-test-pass-123", hash = await hashPassword(password);
    for (const id of ["viewer", "other"]) await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required) VALUES (?,?,?,'staff','active',1,?,0)").bind(id, id, `${id}@example.test`, hash).run();
    await carryOverPasswords(database);
    const auth = createAccountAuth(database, { APP_URL: "http://localhost:3000", cf: { country: "PH", city: "Manila" } });
    const post = (body: unknown) => auth.handler(new Request("http://localhost:3000/api/auth/sign-in/email", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", "cf-connecting-ip": "203.0.113.7", "user-agent": "Mozilla (Windows NT 10) Chrome/130 Safari/537" }, body: JSON.stringify(body) }));
    const login = await post({ email: "VIEWER@example.test", password });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    assert.equal((await post({ email: "viewer@example.test", password: "wrong" })).status, 401);
    assert.equal((await post({ email: "viewer@example.test" })).status, 401);
    const unknown = await post({ email: "absent@example.test", password: "wrong" });
    assert.equal(unknown.status, 401);
    assert.deepEqual(await unknown.json(), { error: "Invalid email or password" });
    for (let i = 0; i < 8; i++) await post({ email: "viewer@example.test", password: "wrong" });
    assert.equal((await post({ email: "viewer@example.test", password })).status, 429);
    const records = (await database.prepare("SELECT * FROM sign_in_sessions").all()).results;
    assert.equal(records.length, 13);
    assert.equal(records.filter(row => row.status === "success").length, 1);
    assert.equal(records.filter(row => row.account_id === null).length, 1);
    assert.equal(records.at(-1)!.status, "failure");
    assert.ok(records.every(row => row.location === "Manila, Philippines" && row.device === "Chrome - Windows" && row.ip_address === "203.0.113.7"));
    assert.equal(JSON.stringify(records).includes(password), false);
    assert.equal(JSON.stringify(records).includes(cookie.split("=")[1]), false);
    const history = (query = "", sessionCookie = cookie) => signInHistory(database, auth, new Request(`http://localhost:3000/api/sign-in-sessions${query}`, { headers: { cookie: sessionCookie } }));
    assert.equal((await history("", "")).status, 401);
    for (const query of ["?range=all", "?range=constructor", "?page=0", "?page=1.5", "?page=10001", "?pageSize=0", "?pageSize=101", "?pageSize=1.5", "?pageSize=abc"]) assert.equal((await history(query)).status, 400);
    await database.prepare("DELETE FROM sign_in_sessions").run();
    const insert = (id: string, account: string | null, hours: number, status = "success") => database.prepare("INSERT INTO sign_in_sessions(id,account_id,location,device,ip_address,created_at,status) VALUES (?,?,'Unknown','Unknown','Unknown',?,?)").bind(id, account, new Date(Date.now() - hours * 3600000).toISOString(), status);
    await database.batch([
      ...Array.from({ length: 26 }, (_, i) => insert(`recent-${String(i).padStart(2, "0")}`, "viewer", 0.1, i % 2 ? "success" : "failure")),
      insert("day", "viewer", 2), insert("week", "viewer", 48), insert("month", "viewer", 240), insert("old", "viewer", 800), insert("private", "other", 0), insert("anonymous", null, 0),
    ]);
    const firstResponse = await history("?account_id=other");
    assert.equal(firstResponse.headers.get("cache-control"), "no-store");
    const first = await firstResponse.json() as { rows: { id: string; created_at: string }[]; total: number };
    assert.equal(first.total, 26); assert.equal(first.rows.length, 25);
    assert.ok(first.rows.every(row => row.id.startsWith("recent-")));
    const second = await (await history("?page=2")).json() as typeof first;
    assert.equal(second.rows.length, 1); assert.equal(new Set([...first.rows, ...second.rows].map(row => row.id)).size, 26);
    assert.deepEqual(first.rows.map(row => row.created_at), first.rows.map(row => row.created_at).sort().reverse());
    const smallPage = await (await history("?pageSize=10&page=2")).json() as typeof first;
    assert.equal(smallPage.total, 26); assert.equal(smallPage.rows.length, 10);
    assert.deepEqual(smallPage.rows.map(row => row.id), first.rows.slice(10, 20).map(row => row.id));
    const largePage = await (await history("?pageSize=100")).json() as typeof first;
    assert.equal(largePage.rows.length, 26);

    for (const [range, total] of [["24h", 27], ["7d", 28], ["30d", 29]] as const) assert.equal((await (await history(`?range=${range}`)).json() as typeof first).total, total);
    await database.prepare("UPDATE account SET must_change_password=1 WHERE id='viewer'").run();
    assert.equal((await history()).status, 401, "no session while the password must change");
    await database.prepare("UPDATE account SET must_change_password=0,status='disabled' WHERE id='viewer'").run();
    assert.equal((await history()).status, 401);
  } finally { await proxy.dispose(); }
});
