import assert from "node:assert/strict";
import test from "node:test";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { GET as listPlayers } from "../src/app/api/closers/players/route";
import { GET as readPlayer } from "../src/app/api/closers/players/[id]/route";
import { POST as submitOnboarding } from "../src/app/api/onboarding/route";
import { REGISTRATION_LABEL, REGISTRATION_TONE, formatMoney, isOutstanding, remainingBalance, startingTab } from "../src/lib/closers";
import type { CloserListing, CloserPlayerDetail } from "../src/lib/closers";
import { applyMigrationFile, openPortalDb, carryOverPasswords } from "./portal-db";
import { validAnswers } from "./onboarding-fixtures";

/*
 * Closer Dashboard (plan 0031), checked through the real route handlers with a real session cookie from the local D1. No GHL call is made.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "closer-test-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");

async function withBindings<T>(env: { DB: D1Database; PORTAL_FILES: R2Bucket }, run: () => Promise<T>) {
  const global = globalThis as unknown as Record<symbol, unknown>;
  const previous = global[CONTEXT];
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

const get = (path: string, cookie = "", extra: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}), ...extra } });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const list = async (cookie: string, query = "") => { const response = await listPlayers(get(`/api/closers/players${query}`, cookie)); return { status: response.status, body: await response.json() as CloserListing }; };

type Seed = { id: string; by: string | null; status: string; price?: string; paid?: string; first?: string; at?: string };
async function seed(database: D1Database, rows: Seed[]) {
  for (const row of rows) {
    const answers = validAnswers({ firstName: row.first ?? "Pat", lastName: row.id, playerEmail: `${row.id}@example.test`, currency: "EUR", totalPrice: row.price ?? "", amountPaid: row.paid ?? "" });
    const at = row.at ?? "2026-10-20T10:00:00.000Z";
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,ghl_contact_id,submitted_by_user_id,submitted_by_email) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .bind(row.id, at, at, at, `${row.id}@example.test`, JSON.stringify(answers), "[]", row.status, row.status === "approved" ? "c-1" : null, row.by, row.by ? `${row.by}@example.test` : null).run();
  }
}

test("a waiting submission reads Pending Approval on the dashboard and the player page; the other labels and the stored value are unchanged (plan 0039); Awaiting payment is new (plan 0067)", () => {
  assert.deepEqual(REGISTRATION_LABEL, {
    awaiting_payment: "Awaiting payment", pending_review: "Pending Approval", approved: "Approved", changes_requested: "Changes requested", rejected: "On hold",
    proof_uploaded: "Proof uploaded", card_requested: "Card requested", card_link_sent: "Card link sent", funds_received: "Funds received",
  }, "plan 0108: the new flow's statuses have their own labels");
  assert.deepEqual(Object.keys(REGISTRATION_TONE).sort(), Object.keys(REGISTRATION_LABEL).sort(), "every status has a badge tone");
});

test("balance maths: price minus paid, never negative, blank when either is missing; outstanding means approved with a balance", () => {
  assert.equal(remainingBalance({ totalPrice: "1000", amountPaid: "400.50" }), 599.5);
  assert.equal(remainingBalance({ totalPrice: "1000", amountPaid: "1200" }), 0);
  assert.equal(remainingBalance({ totalPrice: "", amountPaid: "400" }), undefined);
  assert.equal(remainingBalance({ totalPrice: "1000", amountPaid: "" }), undefined);
  assert.equal(formatMoney(599.5, "EUR"), "€599.50");
  assert.equal(formatMoney("1000", "EUR"), "€1,000.00");
  assert.equal(formatMoney("", "EUR"), undefined);
  assert.equal(isOutstanding("approved", { totalPrice: "1000", amountPaid: "400" }), true);
  assert.equal(isOutstanding("approved", { totalPrice: "1000", amountPaid: "1000" }), false);
  assert.equal(isOutstanding("pending_review", { totalPrice: "1000", amountPaid: "400" }), false);
  assert.equal(isOutstanding("approved", { totalPrice: "", amountPaid: "" }), false);
});

test("a closer only ever receives their own players; an admin sees every closer's and can filter; staff and signed-out callers are refused", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const [ann, bob, admin, staff] = [await signedIn(database, "ann", "closer"), await signedIn(database, "bob", "closer"), await signedIn(database, "ada", "admin"), await signedIn(database, "sam", "staff")];
      await seed(database, [{ id: "a1", by: "ann", status: "pending_review" }, { id: "a2", by: "ann", status: "approved" }, { id: "b1", by: "bob", status: "approved" }]);

      const mine = await list(ann);
      assert.equal(mine.status, 200);
      assert.deepEqual(mine.body.rows.map(row => row.id).sort(), ["a1", "a2"]);
      assert.equal(mine.body.isAdmin, false); assert.deepEqual(mine.body.closers, [], "a closer is not shown the other closers");
      assert.deepEqual((await list(ann, `?closer=bob`)).body.rows.map(row => row.id).sort(), ["a1", "a2"], "a closer cannot ask for another closer's rows");
      assert.deepEqual((await list(bob)).body.rows.map(row => row.id), ["b1"]);

      const all = await list(admin);
      assert.deepEqual(all.body.rows.map(row => row.id).sort(), ["a1", "a2", "b1"]);
      assert.equal(all.body.isAdmin, true); assert.deepEqual(all.body.closers.map(closer => closer.id), ["ann", "bob"]);
      assert.deepEqual((await list(admin, "?closer=bob")).body.rows.map(row => row.id), ["b1"]);

      assert.equal((await readPlayer(get("/api/closers/players/a1", ann), params("a1"))).status, 200);
      assert.equal((await readPlayer(get("/api/closers/players/b1", ann), params("b1"))).status, 404, "another closer's player looks like a missing one");
      assert.equal((await readPlayer(get("/api/closers/players/b1", admin), params("b1"))).status, 200, "an admin may open any");
      assert.equal((await readPlayer(get("/api/closers/players/..%2Fx", ann), params("../x"))).status, 404);

      assert.equal((await list(staff)).status, 403, "staff are refused");
      assert.equal((await readPlayer(get("/api/closers/players/a1", staff), params("a1"))).status, 403);
      assert.equal((await list("")).status, 401, "signed out");
      assert.equal((await listPlayers(get("/api/closers/players", ann, { "sec-fetch-site": "cross-site" }))).status, 403, "a page on another site cannot read it with the cookie");
      await database.prepare("UPDATE account SET must_change_password=1 WHERE id='ann'").run();
      assert.equal((await list(ann)).status, 401, "a closer on the default password is refused (no session while the password must change)");
    });
  } finally { await proxy.dispose(); }
});

test("tabs, counts, balances and search follow the stored amounts; a corrected submission replaces the one it corrects", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const ann = await signedIn(database, "ann", "closer");
      await seed(database, [
        { id: "p1", by: "ann", status: "pending_review", price: "1000", paid: "400", first: "Pia", at: "2026-10-26T10:00:00.000Z" },
        { id: "c1", by: "ann", status: "changes_requested", first: "Cleo", at: "2026-10-25T10:00:00.000Z" },
        { id: "o1", by: "ann", status: "approved", price: "1000", paid: "400", first: "Otto", at: "2026-10-24T10:00:00.000Z" },
        { id: "f1", by: "ann", status: "approved", price: "1000", paid: "1000", first: "Fay", at: "2026-10-23T10:00:00.000Z" },
        { id: "n1", by: "ann", status: "approved", first: "Nia", at: "2026-10-22T10:00:00.000Z" },
        { id: "r1", by: "ann", status: "rejected", first: "Rex", at: "2026-10-21T10:00:00.000Z" },
        { id: "old", by: "ann", status: "changes_requested", first: "Old", at: "2026-10-19T10:00:00.000Z" },
        { id: "new", by: "ann", status: "pending_review", first: "Old", at: "2026-10-27T10:00:00.000Z" },
      ]);
      await database.prepare("UPDATE onboarding_submissions SET resubmitted_from='old' WHERE id='new'").run();

      const all = await list(ann);
      assert.deepEqual(all.body.counts, { all: 7, pending: 3, approved: 3, outstanding: 1, changesRequested: 1 }, "the replaced submission is not counted, nor is it a change still to make");
      assert.deepEqual(all.body.rows.map(row => row.id), ["new", "p1", "c1", "o1", "f1", "n1", "r1"], "newest first");
      assert.deepEqual((await list(ann, "?tab=pending")).body.rows.map(row => row.id), ["new", "p1", "c1"], "pending covers pending review and changes requested");
      assert.deepEqual((await list(ann, "?tab=approved")).body.rows.map(row => row.id), ["o1", "f1", "n1"]);
      const outstanding = await list(ann, "?tab=outstanding");
      assert.deepEqual(outstanding.body.rows.map(row => [row.id, row.remaining]), [["o1", 600]], "approved with a balance above zero only");
      const byId = Object.fromEntries(all.body.rows.map(row => [row.id, row.remaining]));
      assert.deepEqual([byId.f1, byId.n1, byId.c1], [0, null, null], "paid in full is 0, missing amounts are blank");
      assert.deepEqual((await list(ann, "?q=otto")).body.rows.map(row => row.id), ["o1"]);
      assert.equal((await list(ann, "?q=%25")).body.total, 0, "search characters are escaped");
      assert.equal((await list(ann, "?tab=bogus")).status, 400);
      assert.equal((await list(ann, "?pageSize=500")).status, 400);

      const detail = await (await readPlayer(get("/api/closers/players/c1", ann), params("c1"))).json() as CloserPlayerDetail;
      assert.equal(detail.status, "changes_requested"); assert.equal(detail.canResubmit, true);
      const replaced = await (await readPlayer(get("/api/closers/players/old", ann), params("old"))).json() as CloserPlayerDetail;
      assert.equal(replaced.canResubmit, false, "already corrected");
      assert.ok(!JSON.stringify(detail).includes("receipt"), "no receipt data is returned");
    });
  } finally { await proxy.dispose(); }
});

test("issue #718: a new-flow registration's player page shows the plan's program, payment plan and price; an old registration with no price still has none", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const ann = await signedIn(database, "ann", "closer"), at = "2026-12-20T10:00:00.000Z";
      // As the onboarding route stores a new-flow registration: the answers keep the old program name and empty payment fields; the plan row holds the money.
      const answers = validAnswers({ firstName: "Mateo", lastName: "Demo", playerEmail: "nf@example.test", program: "Double Window", currency: "EUR", totalPrice: "", paymentPlan: "", amountPaid: "" });
      await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,flow_version) VALUES ('nf',?,?,?,'nf@example.test',?,'[]','funds_received','ann','ann@example.test',2)")
        .bind(at, at, at, JSON.stringify(answers)).run();
      await database.prepare(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, created_at, updated_at)
        VALUES ('nf', 'NF0001', 'REF-NF', 'two_window', '[]', 'full', 250000, 250000, 0, '2026-12-31', 'PH', 'EUR', 'Payer', 'nf@example.test', '+63900', ?, ?)`).bind(at, at).run();
      await seed(database, [{ id: "old", by: "ann", status: "pending_review" }]);
      const read = async (id: string) => await (await readPlayer(get(`/api/closers/players/${id}`, ann), params(id))).json() as CloserPlayerDetail;
      const rows = (detail: CloserPlayerDetail) => Object.fromEntries(detail.groups.flatMap(group => group.rows).map(row => [row.label, row.value]));

      const plan = await read("nf");
      assert.deepEqual([rows(plan).Program, rows(plan)["Payment plan"], rows(plan).Currency, rows(plan)["Total program price"]], ["Two Window", "Full", "EUR", "€2,500.00"], "the same plan and price as the player's wizard");
      assert.deepEqual(plan.plan, { priceMinor: 250000, verifiedMinor: 0, remainingMinor: 250000 }, "the Payments card's figures come from the plan, not the old ledger");
      const listed = (await list(ann)).body.rows.find(row => row.id === "nf");
      assert.deepEqual([listed?.program, listed?.totalPrice], ["Two Window", "2500.00"], "My Players names the plan's package too");

      const old = await read("old");
      assert.equal(old.plan, null, "an old registration keeps the ledger Payments card, which says it has no price");
      assert.deepEqual([rows(old).Program, rows(old)["Payment plan"], rows(old)["Total program price"]], ["Single Window", "", ""], "and its answers as typed");
    });
  } finally { await proxy.dispose(); }
});

test("the Needs Changes count (plan 0050) covers only submissions sent back and not yet corrected, in the viewer's scope", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const [ann, bob, admin] = [await signedIn(database, "ann", "closer"), await signedIn(database, "bob", "closer"), await signedIn(database, "ada", "admin")];
      await seed(database, [
        { id: "a1", by: "ann", status: "changes_requested" }, { id: "a2", by: "ann", status: "changes_requested" }, { id: "a3", by: "ann", status: "pending_review" },
        { id: "a4", by: "ann", status: "approved" }, { id: "b1", by: "bob", status: "changes_requested" }, { id: "b2", by: "bob", status: "rejected" },
        { id: "a5", by: "ann", status: "pending_review" },
      ]);
      await database.prepare("UPDATE onboarding_submissions SET resubmitted_from='a2' WHERE id='a5'").run();
      assert.deepEqual((await list(ann)).body.counts, { all: 4, pending: 3, approved: 1, outstanding: 0, changesRequested: 1 }, "a closer counts their own: a2 was corrected, so only a1 is left");
      assert.deepEqual((await list(bob)).body.counts, { all: 2, pending: 1, approved: 0, outstanding: 0, changesRequested: 1 });
      assert.equal((await list(admin)).body.counts.changesRequested, 2, "an admin counts everyone's");
      assert.equal((await list(admin, "?closer=bob")).body.counts.changesRequested, 1, "narrowing to one closer narrows the count, like the other counts");
      assert.equal((await list(ann, "?tab=approved&q=nobody")).body.counts.changesRequested, 1, "the tab and the search do not change it");
    });
  } finally { await proxy.dispose(); }
});

test("My Players opens on the tab in the address when it is one of the four, else on All (plan 0050)", () => {
  for (const tab of ["all", "pending", "approved", "outstanding"] as const) assert.equal(startingTab(tab), tab);
  for (const bad of [undefined, "", "commissions", "ALL", "constructor", "pending ", ["pending", "approved"], 7]) assert.equal(startingTab(bad), "all", `${String(bad)} is ignored`);
});

test("a closer corrects a sent-back submission: only their own, only while changes are requested, only once", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const [ann, bob] = [await signedIn(database, "ann", "closer"), await signedIn(database, "bob", "closer")];
      await seed(database, [{ id: "c1", by: "ann", status: "changes_requested" }, { id: "p1", by: "ann", status: "pending_review" }]);
      // The route needs a content length, so the form is encoded first.
      const post = async (cookie: string, from?: string) => {
        const probe = new Request(`${ORIGIN}/x`, { method: "POST", body: (() => { const form = new FormData(); form.set("answers", JSON.stringify(validAnswers({ playerEmail: "fixed@example.test" }))); if (from !== undefined) form.set("from", from); return form; })() });
        const bytes = new Uint8Array(await probe.arrayBuffer());
        return submitOnboarding(new Request(`${ORIGIN}/api/onboarding`, { method: "POST", headers: { host: "portal.test", origin: ORIGIN, cookie, "content-type": probe.headers.get("content-type")!, "content-length": String(bytes.length) }, body: bytes }));
      };
      assert.equal((await post(bob, "c1")).status, 409, "another closer cannot correct it");
      assert.equal((await post(ann, "p1")).status, 409, "only a sent-back submission can be corrected");
      assert.equal((await post(ann, "nope")).status, 409, "an unknown id is refused");
      assert.equal((await post(ann, "bad id!")).status, 400, "a malformed id is refused");
      assert.equal((await database.prepare("SELECT count(*) n FROM onboarding_submissions").first<{ n: number }>())?.n, 2, "refusals store nothing");

      const accepted = await post(ann, "c1");
      assert.equal(accepted.status, 200);
      const stored = await database.prepare("SELECT status,resubmitted_from,submitted_by_user_id FROM onboarding_submissions WHERE resubmitted_from='c1'").first();
      assert.deepEqual(stored, { status: "awaiting_payment", resubmitted_from: "c1", submitted_by_user_id: "ann" });
      assert.deepEqual((await list(ann)).body.rows.map(row => row.id).includes("c1"), false, "the corrected one drops out of the list");
      assert.equal((await post(ann, "c1")).status, 409, "it can be corrected once");
    });
  } finally { await proxy.dispose(); }
});

test("migration 0012 removes only the Closers hub rows and adds the correction link", async () => {
  const { proxy, database } = await openPortalDb("0011_closer_role.sql");
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('s1','S','s1@example.test','staff','active',1,'x',0,0)").run();
    await database.batch(["closers", "recruitment", "creatives"].map(hub => database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES ('s1',?)").bind(hub)));
    await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json) VALUES ('x','x@example.test','{}','[]')").run();
    await applyMigrationFile(database, "0012_closers_hub_not_for_staff.sql");
    assert.deepEqual((await database.prepare("SELECT hub FROM user_hub_access ORDER BY hub").all<{ hub: string }>()).results.map(row => row.hub), ["creatives", "recruitment"]);
    assert.deepEqual(await database.prepare("SELECT id,resubmitted_from FROM onboarding_submissions").first(), { id: "x", resubmitted_from: null }, "existing submissions keep a null link");
  } finally { await proxy.dispose(); }
});

test("issue #637: a 100-character search term is not a server error (D1 refuses a LIKE pattern over 50 bytes) and still finds the row it spells", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    await withBindings({ DB: database, PORTAL_FILES: files }, async () => {
      const ann = await signedIn(database, "ann", "closer"), long = "x".repeat(90);
      await seed(database, [{ id: "p1", by: "ann", status: "pending_review", first: long }, { id: "p2", by: "ann", status: "pending_review", first: "Pia" }]);
      const found = await list(ann, `?q=${long.toUpperCase()}`);
      assert.deepEqual([found.status, found.body.rows.map(row => row.id)], [200, ["p1"]], "case-insensitive, found by its long name");
      const none = await list(ann, `?q=${"y".repeat(100)}`);
      assert.deepEqual([none.status, none.body.total], [200, 0]);
      assert.deepEqual((await list(ann, "?q=pia")).body.rows.map(row => row.id), ["p2"], "a short term works as before");
      for (const term of ["p1".repeat(60), "x".repeat(500)]) assert.deepEqual([(await list(ann, `?q=${term}`)).status, (await list(ann, `?q=${term}`)).body.total], [200, 0], "issue #642: a term over 100 characters is cut to 100, not refused");
    });
  } finally { await proxy.dispose(); }
});
