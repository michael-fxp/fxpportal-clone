import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../src/app/api/web-vitals/route";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { VITALS_RATE_LIMIT } from "../src/server/web-vitals";
import { parseVitalsReport, roundVital, VITALS_ROUTES, vitalsRoute } from "../src/lib/web-vitals";
import { openPortalDb, carryOverPasswords } from "./portal-db";

/*
 * Issue #536 (PRD #535, decision 12): web-vitals from page loads into D1, as route pattern, metric, value and time only. The pure checks first, then
 * POST /api/web-vitals through the real route handler with real session cookies on a local D1.
 */
const LOCAL = "http://localhost:3000", PASSWORD = "web-vitals-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");

test("vitalsRoute: the 10 pages of PRD #535 and nothing else", () => {
  assert.equal(VITALS_ROUTES.length, 10);
  for (const route of VITALS_ROUTES.filter(route => route !== "/players/[id]")) {
    assert.equal(vitalsRoute(route), route);
    assert.equal(vitalsRoute(`${route}/`), route, "a trailing slash is ignored");
  }
  assert.equal(vitalsRoute("/players/abc123_X-y"), "/players/[id]");
  for (const other of ["/", "/players/import", "/players/field-check", "/players/a/b", "/players/[id]", "/messages/acc-1", "/approvals/s1", "/player/check-in", "/settingsx", "/players/" + "a".repeat(65), "players"]) {
    assert.equal(vitalsRoute(other), null, other);
  }
});

test("parseVitalsReport: known route and metrics, finite values in range, one per metric, no other keys; values rounded", () => {
  assert.deepEqual(parseVitalsReport({ route: "/players", samples: [{ metric: "FCP", value: 812.345 }, { metric: "CLS", value: 0.012345 }] }),
    { route: "/players", samples: [{ metric: "FCP", value: 812.3 }, { metric: "CLS", value: 0.0123 }] });
  assert.equal(roundVital("LCP", 1000.06), 1000.1);
  const bad: unknown[] = [
    null, [], "x", {}, { route: "/players" }, { route: "/players", samples: [] },
    { route: "/nope", samples: [{ metric: "FCP", value: 1 }] },
    { route: "/players/abc", samples: [{ metric: "FCP", value: 1 }] },
    { route: "/players", samples: [{ metric: "FID", value: 1 }] },
    { route: "/players", samples: [{ metric: "FCP", value: "1" }] },
    { route: "/players", samples: [{ metric: "FCP", value: -1 }] },
    { route: "/players", samples: [{ metric: "FCP", value: Number.POSITIVE_INFINITY }] },
    { route: "/players", samples: [{ metric: "FCP", value: 600_001 }] },
    { route: "/players", samples: [{ metric: "CLS", value: 51 }] },
    { route: "/players", samples: [{ metric: "FCP", value: 1 }, { metric: "FCP", value: 2 }] },
    { route: "/players", samples: [{ metric: "FCP", value: 1, user: "u1" }] },
    { route: "/players", samples: [{ metric: "FCP", value: 1 }], accountId: "u1" },
    { route: "/players", samples: Array.from({ length: 6 }, () => ({ metric: "FCP", value: 1 })) },
  ];
  for (const body of bad) assert.equal(parseVitalsReport(body), null, JSON.stringify(body));
});

async function withBindings<T>(env: Record<string, unknown>, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)")
    .bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }),
  }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
const send = (body: unknown, cookie = "", headers: Record<string, string> = {}) => POST(new Request(`${LOCAL}/api/web-vitals`, {
  method: "POST", headers: { "content-type": "application/json", host: "localhost:3000", ...(cookie ? { cookie } : {}), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body),
}));

test("POST /api/web-vitals: a signed-in report is stored as route, metric, value and time only; bad, foreign, oversize, anonymous and excess reports are refused", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files, APP_URL: LOCAL }, async () => {
      const columns = (await database.prepare("SELECT name FROM pragma_table_info('web_vitals')").all<{ name: string }>()).results.map(row => row.name);
      assert.deepEqual(columns, ["id", "route", "metric", "value", "recorded_at"], "no user, account, session, IP or URL column");

      const report = { route: "/player/home", samples: [{ metric: "FCP", value: 640.04 }, { metric: "TTFB", value: 210 }, { metric: "CLS", value: 0.02 }] };
      assert.equal((await send(report)).status, 401, "signed out");
      const player = await signedIn(database, "player-a", "player");
      assert.equal((await send(report, player, { "sec-fetch-site": "cross-site" })).status, 403, "cross-site");
      assert.equal((await send(report, player, { origin: "https://evil.example" })).status, 403, "foreign origin");
      assert.equal((await send("{not json", player)).status, 400);
      assert.equal((await send({ ...report, route: "/players/import" }, player)).status, 400);
      assert.equal((await send({ route: "/player/home", samples: [{ metric: "FCP", value: 1, note: "x".repeat(2000) }] }, player)).status, 413, "over 1 KB");
      assert.equal((await send(report, player, { "sec-fetch-site": "same-origin", origin: LOCAL })).status, 204);

      const rows = (await database.prepare("SELECT route, metric, value, recorded_at FROM web_vitals ORDER BY metric").all<{ route: string; metric: string; value: number; recorded_at: string }>()).results;
      assert.deepEqual(rows.map(row => [row.route, row.metric, row.value]), [["/player/home", "CLS", 0.02], ["/player/home", "FCP", 640], ["/player/home", "TTFB", 210]]);
      assert.ok(rows.every(row => !Number.isNaN(Date.parse(row.recorded_at))));
      const stored = JSON.stringify(await database.prepare("SELECT * FROM web_vitals").all());
      assert.doesNotMatch(stored, /player-a/, "the user id is not stored with the values");

      // A row past the 30-day window is deleted with the next write.
      await database.prepare("INSERT INTO web_vitals(route,metric,value,recorded_at) VALUES ('/players','FCP',1,'2020-01-01T00:00:00.000Z')").run();
      const staff = await signedIn(database, "admin-a", "admin");
      assert.equal((await send({ route: "/players/p-123", samples: [{ metric: "LCP", value: 1500 }] }, staff)).status, 400, "the client sends the pattern, never a real id");
      assert.equal((await send({ route: "/players/[id]", samples: [{ metric: "LCP", value: 1500 }] }, staff)).status, 204);
      const old = await database.prepare("SELECT COUNT(*) AS n FROM web_vitals WHERE recorded_at < '2021-01-01'").first<{ n: number }>();
      assert.equal(old?.n, 0);

      // The hourly limit per signed-in user.
      for (let sent = 1; sent < VITALS_RATE_LIMIT; sent++) await send({ route: "/settings", samples: [{ metric: "INP", value: 40 }] }, player);
      assert.equal((await send({ route: "/settings", samples: [{ metric: "INP", value: 40 }] }, player)).status, 429);
      assert.equal((await send({ route: "/settings", samples: [{ metric: "INP", value: 40 }] }, staff)).status, 204, "another user has their own limit");
    });
  } finally { await proxy.dispose(); }
});
