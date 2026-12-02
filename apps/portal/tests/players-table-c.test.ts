import assert from "node:assert/strict";
import test from "node:test";
import { POST as exportRoute } from "../src/app/api/players/export/route";
import { POST as copyRoute } from "../src/app/api/players/copy/route";
import { GET as listViewsRoute, POST as createViewRoute } from "../src/app/api/players/views/route";
import { DELETE as deleteViewRoute, PATCH as patchViewRoute } from "../src/app/api/players/views/[id]/route";
import { ClipboardRefused, copyFetched } from "../src/lib/clipboard";
import { cellText, copyText, csvField, exportColumns, guardFormula, playersCsv, toCsv } from "../src/lib/player-export";
import { parsePlayerQuery } from "../src/lib/player-query";
import type { Player, PlayerTab } from "../src/lib/players";
import { openPortalDb, sessionCookieFor } from "./portal-db";

/*
 * Issue #153 (plan 0115 PR C): the CSV writer, the clipboard path, Export and Copy through the real route handlers (120 players, pageSize 20) and saved views,
 * with real session cookies on a local D1. Any fetch fails the test: these routes never call GHL.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000";
const CONTEXT = Symbol.for("__cloudflare-context__");
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async () => { throw new Error("Network is off: Players reads D1 only."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

// ---------- CSV writer ----------

test("CSV: every field quoted, inner quotes doubled, formulas neutralised, BOM and CRLF; a name with a comma, a quote and a newline stays one cell", () => {
  assert.equal(csvField('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  for (const lead of ["=", "+", "-", "@", "\t", "\r"]) assert.equal(guardFormula(`${lead}1`), `'${lead}1`, JSON.stringify(lead));
  assert.equal(guardFormula("Ana-Maria"), "Ana-Maria", "a dash inside is kept");
  const name = 'Ana, "the wall"\nSilva';
  const csv = toCsv([["Player", "Club"], [name, '=HYPERLINK("x")']]);
  assert.ok(csv.startsWith("\uFEFF"), "UTF-8 BOM");
  assert.ok(csv.endsWith("\r\n"));
  assert.equal(csv.slice(1).split("\r\n")[0], '"Player","Club"');
  // Round trip with a minimal RFC 4180 reader: two rows, the name back as written.
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false;
  const body = csv.slice(1);
  for (let index = 0; index < body.length; index++) {
    const char = body[index];
    if (quoted) { if (char === '"' && body[index + 1] === '"') { field += '"'; index++; } else if (char === '"') quoted = false; else field += char; }
    else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\r" && body[index + 1] === "\n") { row.push(field); rows.push(row); row = []; field = ""; index++; }
    else field += char;
  }
  assert.deepEqual(rows, [["Player", "Club"], [name, `'=HYPERLINK("x")`]]);
});

const base: Player = {
  id: "c1", name: "Ana Silva", window: "Single", passportRegion: "EU", passportCountry: ["Portugal", "Brazil"], positions: ["ST", "LW"], partners: ["Agency One", "Club Two"],
  cvUrl: "https://cv.test/a", videoUrl: "", tmUrl: "https://tm.test/a", age: 21, preferredCountries: [], club: "FC Test", paymentPlan: "split", status: "active",
  primaryPositions: ["ST"], secondaryPositions: ["LW"], level: "Semi pro", playerNumber: 42, youtubeUrl: "https://youtu.be/x", payment: { plan: "Split", state: "Overdue" }, video: "OK",
};

test("CSV cells: badges as plain text, dashes as blanks, no Actions column and no contact details", () => {
  const all = exportColumns({ tab: "all", cols: ["name", "status", "playerId", "age", "passport", "positions", "level", "payment", "issues", "video", "youtube", "partners", "window", "actions"] });
  assert.ok(!all.includes("actions"));
  assert.deepEqual(all.map(key => cellText(base, key)), ["Ana Silva", "Active", "00042", "21", "EU (Portugal, Brazil)", "ST; secondary: LW", "Semi pro", "Split (Overdue)", "", "OK", "https://youtu.be/x", "Agency One, Club Two", "Single"]);
  const unknown = { ...base, primaryPositions: undefined, secondaryPositions: undefined, passportRegion: "", age: null, payment: undefined, video: undefined, playerNumber: null, level: "" as const };
  assert.deepEqual(["positions", "passport", "age", "payment", "video", "playerId", "level"].map(key => cellText(unknown, key as never)), ["ST, LW", "Portugal, Brazil", "", "", "", "", ""]);
  const registration = { ...base, status: undefined, registration: { status: "pending_review" as const, submittedAt: "t" } };
  assert.notEqual(cellText(registration, "status"), "");
  // The default columns of All: no email or phone anywhere in the file.
  const csv = playersCsv([base], exportColumns(parsePlayerQuery("")));
  assert.match(csv, /^\uFEFF"Player","Club","Status","Age","Passport","Positions","Level","Manager","Payment","Issues","Video","Partners"\r\n/, "issue #356 adds Manager");
  assert.doesNotMatch(csv, /@|cv\.test|tm\.test/);
});

test("issue #356: the CSV Issues column holds the labels, critical first, joined with '; '; Manager holds the name", () => {
  const flagged: Player = { ...base, manager: { id: "acc-1", name: "Jaden M" }, issues: {
    issues: [{ code: "dob_missing", label: "Date of birth missing", href: "/players/c1?edit=1" }],
    critical: [{ code: "payment_overdue", label: "Payment overdue", href: "/players/c1?tab=payments" }, { code: "video_broken", label: "Video broken: files missing", href: "/players/c1?tab=video" }],
  } };
  assert.equal(cellText(flagged, "issues"), "Payment overdue; Video broken: files missing; Date of birth missing");
  assert.equal(cellText(flagged, "manager"), "Jaden M");
  assert.equal(cellText({ ...base, manager: null }, "manager"), "");
  const csv = playersCsv([flagged], ["name", "manager", "issues"]);
  assert.equal(csv, '\uFEFF"Player","Club","Manager","Issues"\r\n"Ana Silva","FC Test","Jaden M","Payment overdue; Video broken: files missing; Date of birth missing"\r\n');
  // Copy blocks end with the same manager and issues text.
  assert.equal(copyText([flagged]).text, "Ana Silva\n- CV - https://cv.test/a\n- Video - n/a\n- TM - https://tm.test/a\n- Manager - Jaden M\n- Issues - Payment overdue; Video broken: files missing; Date of birth missing");
});

test("Copy text: one profile block per player, a blank line between; registrations have no profile", () => {
  const { text, count } = copyText([base, { ...base, id: "r1", registration: { status: "pending_review", submittedAt: "t" } }, { ...base, id: "c2", name: "Bea" }]);
  assert.equal(count, 2);
  assert.equal(text, "Ana Silva\n- CV - https://cv.test/a\n- Video - n/a\n- TM - https://tm.test/a\n\nBea\n- CV - https://cv.test/a\n- Video - n/a\n- TM - https://tm.test/a");
});

// ---------- Clipboard ----------

class FakeItem { constructor(readonly items: Record<string, Blob | Promise<Blob>>) {} }
test("copyFetched: writes a ClipboardItem with the fetch's promise at once (Safari); falls back to writeText when refused or missing; a failed fetch keeps its error", async () => {
  const calls: string[] = [];
  let written = "";
  const clipboard = {
    write: async (items: never[]) => { calls.push("write"); written = await ((items[0] as unknown as FakeItem).items["text/plain"] as Promise<Blob>).then(blob => blob.text()); },
    writeText: async (text: string) => { calls.push("writeText"); written = text; },
  };
  let resolve!: (text: string) => void;
  const pending = new Promise<string>(done => { resolve = done; });
  const copying = copyFetched(pending, { clipboard, Item: FakeItem });
  assert.deepEqual(calls, ["write"], "write is called before the fetch answers (inside the click)");
  resolve("profiles");
  assert.equal(await copying, "profiles");
  assert.equal(written, "profiles");

  calls.length = 0;
  const refusing = { ...clipboard, write: async () => { calls.push("write"); throw new DOMException("Refused", "NotAllowedError"); } };
  assert.equal(await copyFetched(Promise.resolve("again"), { clipboard: refusing, Item: FakeItem }), "again");
  assert.deepEqual(calls, ["write", "writeText"], "a refused write falls back to writeText");

  calls.length = 0;
  assert.equal(await copyFetched(Promise.resolve("old"), { clipboard }), "old");
  assert.deepEqual(calls, ["writeText"], "no ClipboardItem: writeText after the fetch");

  await assert.rejects(copyFetched(Promise.reject(new Error("Not allowed.")), { clipboard: refusing, Item: FakeItem }), /Not allowed\./);
  await assert.rejects(copyFetched(Promise.resolve("x"), { clipboard: { writeText: async () => { throw new Error("denied"); } } }), ClipboardRefused);
  await assert.rejects(copyFetched(Promise.resolve("x"), {}), ClipboardRefused);
});

// ---------- Routes ----------

async function withBindings<T>(env: Record<string, unknown>, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try { return await run(); } finally { global[CONTEXT] = previous; }
}
async function account(database: D1Database, id: string, role: string, status = "active") {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (?,?,?,?,?,1,0,0)")
    .bind(id, id, `${id}@example.test`, role, status).run();
  return sessionCookieFor(database, id, LOCAL);
}
/** 120 contacts: c001 to c120, Active, names in order; every third one is EU. A club that is a formula and a name with a comma, quote and newline are among them. */
async function seed(database: D1Database) {
  await database.prepare("INSERT OR IGNORE INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'apply-1','admin','t')").run();
  for (let index = 1; index <= 120; index++) {
    const id = `c${String(index).padStart(3, "0")}`, status: PlayerTab = index === 120 ? "paused" : "active";
    const name = index === 7 ? 'Ana, "the wall"\nSilva' : `Player ${id}`;
    const snapshot = { id, name, window: "Single", passportRegion: index % 3 === 0 ? "EU" : "Non-EU", passportCountry: [], positions: ["ST"], primaryPositions: ["ST"], secondaryPositions: [], partners: [],
      paymentPlan: "", preferredCountries: [], club: index === 9 ? '=HYPERLINK("x")' : "", cvUrl: `https://cv.test/${id}`, videoUrl: "", tmUrl: "", dateOfBirth: null };
    await database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,?,?,'apply-1','t','t')")
      .bind(id, "Player", id, `${id}@example.test`, status, JSON.stringify(snapshot)).run();
  }
}
const post = (route: (request: Request) => Promise<Response>, path: string, body: unknown, cookie: string, origin = ORIGIN) =>
  route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { host: "portal.test", origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }));
/** The file as bytes decoded (keeping the BOM, which `text()` would drop), checked for the BOM, then split into rows (a newline inside quotes stays). */
const csvText = async (response: Response) => {
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.arrayBuffer());
  assert.ok(text.startsWith("\uFEFF"), "UTF-8 BOM");
  return text.slice(1);
};
const csvRows = async (response: Response) => (await csvText(response)).trimEnd().split(/\r\n(?=")/);
const ids = (rows: string[]) => rows.slice(1).map(row => /c\d{3}/.exec(row)?.[0] ?? row);

test("POST /api/players/export and /copy: the whole filtered set ignoring page and pageSize, a selection across pages, a foreign id, select all matching, and admins only", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files, APP_URL: LOCAL }, async () => {
      const admin = await account(database, "admin-a", "admin"), staff = await account(database, "staff-a", "staff"), off = await account(database, "admin-off", "admin", "disabled");
      await seed(database);

      // Header Export: the query only, page 3 of 20 asked, every Active row written, in list order (name), header first.
      const whole = await post(exportRoute, "/api/players/export", { query: "tab=active&page=3&pageSize=20" }, admin);
      assert.equal(whole.status, 200);
      assert.match(whole.headers.get("content-type") ?? "", /^text\/csv/);
      assert.match(whole.headers.get("content-disposition") ?? "", /^attachment; filename="players-\d{4}-\d{2}-\d{2}\.csv"$/);
      assert.equal(whole.headers.get("x-skipped-count"), "0");
      const all = await csvRows(whole);
      assert.equal(all.length, 1 + 119, "119 Active players, not one page of 20");
      assert.equal(all[0], '"Player","Club","Age","Passport","Positions","Level","Manager","Payment","Issues","Video","Partners"', "Active's default columns (Manager since issue #356), no Status and no Actions");
      assert.ok(all.some(row => row.startsWith(`"Ana, ""the wall""\nSilva"`)), "the name stays one cell");
      assert.ok(!all.join("").includes("@example.test"), "no email in the file");

      // A filter narrows it: EU only (every third).
      const eu = await csvRows(await post(exportRoute, "/api/players/export", { query: "tab=active&region=EU" }, admin));
      assert.equal(eu.length - 1, 39);

      // Results bar with a selection spanning page 1 and page 3, a paused player (not in Active) and an unknown id: the two foreign ids are skipped.
      const selection = ["c002", "c045", "c050", "c120", "nobody", "c002"];
      const picked = await post(exportRoute, "/api/players/export", { query: "tab=active&page=2", ids: selection }, admin);
      assert.equal(picked.headers.get("x-skipped-count"), "2");
      assert.deepEqual(ids(await csvRows(picked)), ["c002", "c045", "c050"]);

      // Columns follow `cols`: Player ID and the club formula guard.
      const withCols = await csvRows(await post(exportRoute, "/api/players/export", { query: "tab=active&cols=playerId,partners", ids: ["c009"] }, admin));
      assert.deepEqual(withCols, ['"Player","Club","Player ID","Partners"', `"Player c009","'=HYPERLINK(""x"")","",""`], "the club formula is neutralised");

      // Copy: the same rows; select all matching sends the query only.
      const copied = await post(copyRoute, "/api/players/copy", { query: "tab=active&pageSize=20", ids: ["c001", "c120"] }, admin);
      assert.equal(copied.status, 200);
      const one = await copied.json() as { text: string; count: number; skipped: number };
      assert.deepEqual({ count: one.count, skipped: one.skipped }, { count: 1, skipped: 1 });
      assert.equal(one.text, "Player c001\n- CV - https://cv.test/c001\n- Video - n/a\n- TM - n/a\n- Issues - Date of birth missing; Level not set", "issue #356: the block ends with the issues");
      const every = await (await post(copyRoute, "/api/players/copy", { query: "tab=all&page=5" }, admin)).json() as { count: number; skipped: number };
      assert.deepEqual(every, { ...every, count: 120, skipped: 0 });

      // Refusals: signed out, not an admin, an inactive admin, another origin, too many ids, a bad body.
      for (const route of [exportRoute, copyRoute]) {
        const path = route === exportRoute ? "/api/players/export" : "/api/players/copy";
        assert.equal((await post(route, path, { query: "" }, "")).status, 401, `${path} signed out`);
        assert.equal((await post(route, path, { query: "" }, staff)).status, 403, `${path} staff`);
        assert.equal((await post(route, path, { query: "" }, off)).status, 401, `${path} inactive admin`);
        assert.equal((await post(route, path, { query: "" }, admin, "https://evil.test")).status, 403, `${path} cross-origin`);
        assert.equal((await post(route, path, { query: "", ids: Array.from({ length: 1001 }, (_, index) => `c${index}`) }, admin)).status, 400, `${path} 1001 ids`);
        assert.equal((await post(route, path, { ids: [] }, admin)).status, 400, `${path} no query`);
      }

      // One audit event per export, with counts only.
      const events = await database.prepare("SELECT metadata_json FROM audit_events WHERE action = 'players.exported' ORDER BY rowid").all<{ metadata_json: string }>();
      assert.equal(events.results.length, 4);
      assert.deepEqual(JSON.parse(events.results[2].metadata_json), { rows: "3", skipped: "2", scope: "selected", tab: "active", columns: "name,age,passport,positions,level,manager,payment,issues,video,partners" });
    });
  } finally { await proxy.dispose(); }
});

test("saved views: an admin saves, lists, renames and deletes their own views; another admin sees none and gets 404; 20 at most; names unique ignoring case", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files, APP_URL: LOCAL }, async () => {
      const a = await account(database, "admin-a", "admin"), b = await account(database, "admin-b", "admin"), staff = await account(database, "staff-a", "staff");
      const send = (method: string, path: string, cookie: string, body?: unknown, origin = ORIGIN) => {
        const request = new Request(`${ORIGIN}${path}`, { method, headers: { host: "portal.test", origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        const id = path.split("/").pop()!;
        if (path === "/api/players/views") return method === "GET" ? listViewsRoute(request) : createViewRoute(request);
        return (method === "PATCH" ? patchViewRoute : deleteViewRoute)(request, { params: Promise.resolve({ id }) });
      };
      const list = async (cookie: string) => (await (await send("GET", "/api/players/views", cookie)).json() as { views: { id: string; name: string; query: string }[] }).views;

      const created = await send("POST", "/api/players/views", a, { name: "  EU   strikers ", query: "?tab=active&region=EU&pos=ST&page=4&pageSize=50&view=cards&cols=playerId&level=semi%20pro&bogus=1" });
      assert.equal(created.status, 201);
      const { view } = await created.json() as { view: { id: string; name: string; query: string } };
      assert.equal(view.name, "EU strikers");
      assert.equal(view.query, "tab=active&region=EU&pos=ST&level=Semi+pro&pageSize=50&view=cards&cols=playerId", "normalised, without the page or unknown keys");
      assert.deepEqual((await list(a)).map(item => item.name), ["EU strikers"]);
      assert.deepEqual(await list(b), [], "another admin does not see it");

      assert.equal((await send("POST", "/api/players/views", a, { name: "eu STRIKERS", query: "" })).status, 409, "duplicate name, ignoring case");
      assert.equal((await send("POST", "/api/players/views", a, { name: "   ", query: "" })).status, 400);
      assert.equal((await send("POST", "/api/players/views", a, { name: "x".repeat(61), query: "" })).status, 400);
      assert.equal((await send("POST", "/api/players/views", b, { name: "EU strikers", query: "" })).status, 201, "names are per admin");

      // Another admin cannot rename or delete it.
      assert.equal((await send("PATCH", `/api/players/views/${view.id}`, b, { name: "Mine now" })).status, 404);
      assert.equal((await send("DELETE", `/api/players/views/${view.id}`, b)).status, 404);
      const renamed = await send("PATCH", `/api/players/views/${view.id}`, a, { name: "Strikers" });
      assert.equal(renamed.status, 200);
      assert.equal((await renamed.json() as { view: { name: string; query: string } }).view.query, view.query, "a rename keeps the query");
      assert.equal((await send("PATCH", `/api/players/views/${view.id}`, a, { query: "tab=paused" })).status, 200);
      assert.equal((await list(a))[0].query, "tab=paused");

      // The limit of 20.
      for (let index = 2; index <= 20; index++) assert.equal((await send("POST", "/api/players/views", a, { name: `View ${index}`, query: "" })).status, 201);
      const over = await send("POST", "/api/players/views", a, { name: "View 21", query: "" });
      assert.equal(over.status, 409);
      assert.match((await over.json() as { error: string }).error, /up to 20 views/);

      assert.equal((await send("DELETE", `/api/players/views/${view.id}`, a)).status, 204);
      assert.equal((await send("DELETE", `/api/players/views/${view.id}`, a)).status, 404);
      assert.equal((await list(a)).length, 19);

      // Admins only, active session, same origin for changes.
      assert.equal((await send("GET", "/api/players/views", "")).status, 401);
      assert.equal((await send("GET", "/api/players/views", staff)).status, 403);
      assert.equal((await send("POST", "/api/players/views", staff, { name: "Nope", query: "" })).status, 403);
      assert.equal((await send("POST", "/api/players/views", a, { name: "Elsewhere", query: "" }, "https://evil.test")).status, 403);
      assert.equal((await send("PATCH", "/api/players/views/../../x", a, { name: "x" })).status, 404);

    });
  } finally { await proxy.dispose(); }
});
