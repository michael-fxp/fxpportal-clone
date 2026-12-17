import assert from "node:assert/strict";
import test from "node:test";
import { HUB_KEYS } from "../src/lib/hubs";
import { SIGNATURES, validAnswers } from "./onboarding-fixtures";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { decideApproval, getApproval, getReceipt, listApprovals, pendingApprovalCount } from "../src/server/player-approvals";
import type { ApprovalDeps } from "../src/server/player-approvals";
import type { ApprovalViewer } from "../src/lib/player-approvals";
import type { OnboardingAnswers } from "../src/lib/onboarding";
import { openPortalDb } from "./portal-db";
import { formatMoney } from "../src/lib/closers";
import { approvalStatusLabel } from "../src/lib/player-approvals";
import { handleOnboarding } from "../src/server/onboarding";
import { addPayment, approvePaymentSchedule, editPrice, listPayments, verifyPayment } from "../src/server/payments";
import type { PaymentsDeps } from "../src/server/payments";
import { LEDGER_CHECK_SQL } from "../src/server/payments-ledger";
import type { PaymentsDetail } from "../src/lib/payments";
import { receiptUploaded } from "./onboarding-fixtures";

const ORIGIN = "https://portal.test";
const NOW = Date.parse("2026-10-22T10:00:00Z");
/** The Player Approver is an active admin with the flag. Admins without the flag can read but not decide; staff cannot open Approvals at all. */
const ADMIN: ApprovalViewer = { id: "admin-1", email: "admin@example.com", name: "Ada Admin", role: "admin", status: "active", mustChangePassword: false, hubs: HUB_KEYS, isPlayerApprover: false };
const APPROVER: ApprovalViewer = { id: "approver-1", email: "Jaden@Example.com", name: "Jaden Approver", role: "admin", status: "active", mustChangePassword: false, hubs: HUB_KEYS, isPlayerApprover: true };
const STAFF: ApprovalViewer = { id: "staff-1", email: "staff@example.com", name: "Sam Staff", role: "staff", status: "active", mustChangePassword: false, hubs: ["recruitment"], isPlayerApprover: false };
const CLOSER: ApprovalViewer = { id: "closer-9", email: "closer9@example.com", name: "Cy Closer", role: "closer", status: "active", mustChangePassword: false, hubs: [], isPlayerApprover: false };
const CLOSER_B: ApprovalViewer = { ...CLOSER, id: "closer-8", email: "closer8@example.com", name: "Bo Closer" };
const NO_HUB: ApprovalViewer = { ...STAFF, id: "closer-1", email: "closer@example.com", hubs: ["closers"] };
const PROGRAM_STATUS = [{ id: "f_status", name: "Program Status" }, { id: "f_prog", name: "Program" }, { id: "f_pay", name: "Payment Method" }, { id: "f_guard", name: "Guardian Email" }];
const LOOKUP = "/contacts/search/duplicate";

type Call = { method: string; path: string; body?: Record<string, unknown> };
/**
 * Mocked GHL. Records every call and answers from `fail` when it returns a status. No request leaves the process.
 * `existing` maps emails to the contact id GHL's duplicate search finds for them (none by default, so the approval creates `c1`).
 * Failures use 403, which GHL's client does not retry, so the tests stay fast.
 */
function mockGhl(fail: (call: Call) => number | undefined = () => undefined, fields: readonly { id: string; name: string }[] = PROGRAM_STATUS, existing: Record<string, string> = {}) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const url = new URL(String(input));
    const call: Call = { method: init?.method ?? "GET", path: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const status = fail(call);
    if (status) return new Response("upstream details", { status });
    if (call.path.startsWith("/locations/")) return Response.json({ customFields: fields });
    if (url.pathname === LOOKUP) { const id = existing[url.searchParams.get("email") ?? url.searchParams.get("number") ?? ""]; return Response.json(id ? { contact: { id } } : {}); }
    if (call.method === "POST" && url.pathname === "/contacts/") return Response.json({ contact: { id: "c1" } });
    return Response.json({});
  }) as unknown as typeof fetch;
  const config: GhlConfig = { token: "t0k3n", locationId: "loc", contactType: "customer", fetchImpl };
  return { calls, ghl: async () => config };
}
const writes = (calls: Call[]) => calls.filter(call => call.method !== "GET").map(call => `${call.method} ${call.path}`);
/** The emails and phone numbers looked up, in order. */
const lookups = (calls: Call[]) => calls.filter(call => call.path.startsWith(LOOKUP)).map(call => { const query = new URLSearchParams(call.path.split("?")[1]); return query.get("email") ?? query.get("number"); });
const PHONE = "+12025550147";
const CREATE = "POST /contacts/", TAG = "POST /contacts/c1/tags";

type Options = { viewer?: ApprovalViewer | null; ghl?: ReturnType<typeof mockGhl>; files?: R2Bucket; database: D1Database };
function deps(options: Options): ApprovalDeps {
  const ghl = options.ghl ?? mockGhl();
  let ids = 0;
  return {
    database: options.database,
    files: options.files,
    session: async () => options.viewer === undefined ? APPROVER : options.viewer,
    ghl: ghl.ghl,
    now: () => NOW,
    newId: () => `decision-${++ids}`,
  };
}

const get = (path: string, headers: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", "sec-fetch-site": "same-origin", ...headers } });
/**
 * An approval carries the approver's payment tick (plan 0039); the older tests are about other things, so `decide` adds it to an approval that does not mention it.
 * A test of the tick itself names `paymentCheck` in the body (`undefined` leaves it out of the JSON).
 */
const withTick = (body: unknown) => (typeof body === "object" && body !== null && (body as { decision?: unknown }).decision === "approve" && !("paymentCheck" in body) ? { ...body, paymentCheck: true } : body);
const decide = (id: string, body: unknown, headers: Record<string, string> = {}) => new Request(`${ORIGIN}/api/approvals/${id}/decision`, {
  method: "POST", body: JSON.stringify(withTick(body)), headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json", ...headers },
});

/** The answer keys added by plan 0025. A `legacy` seed leaves them out, as rows stored before it do. */
const PAYMENT_KEYS = ["currency", "totalPrice", "paymentPlan", "amountPaid", "paymentDate", "paymentNotes"] as const;

/** Inserts a submission the way the submit route does, plus an optional receipt in the private bucket. */
async function seed(database: D1Database, files: R2Bucket | undefined, row: {
  id: string; status?: string; version?: number; email?: string; first?: string; last?: string; program?: string; submitted?: string; guardian?: boolean; ghl?: string; receipt?: boolean; decidedBy?: string; /** The closer who onboarded it (plan 0053) and the submission it replaces. */ by?: string; from?: string;
  payment?: Partial<OnboardingAnswers>; legacy?: boolean;
}) {
  const answers: Partial<OnboardingAnswers> = validAnswers({ firstName: row.first ?? "Test", lastName: row.last ?? "Player", playerEmail: row.email ?? `${row.id}@example.com`, program: row.program ?? "Single Window", ...(row.guardian ? { respondentRole: "guardian", guardianEmail: "parent@example.com" } : {}), ...row.payment });
  // A legacy row predates the payment details (plan 0025) and the parent name (plan 0027).
  if (row.legacy) for (const key of [...PAYMENT_KEYS, "parentName"] as const) delete answers[key];
  const at = row.submitted ?? "2026-10-20T09:00:00.000Z";
  let files_json = "[]";
  if (row.receipt && files) {
    const key = `submissions/${row.id}/0123456789abcdef0123456789abcdef.png`;
    const bytes = new Uint8Array(2048).fill(0x41); bytes.set(SIGNATURES.png);
    await files.put(key, bytes, { httpMetadata: { contentType: "image/png" } });
    files_json = JSON.stringify([{ key, name: "Slip (Ünïcode).png", size: 2048, type: "image/png" }]);
  }
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json,status,version,reviewed_by_user_id,decided_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(row.id, at, at, at, answers.playerEmail!, answers.guardianEmail || null, row.ghl ?? null, JSON.stringify(answers), files_json, row.status ?? "pending_review", row.version ?? 1, row.decidedBy ?? null, row.status && row.status !== "pending_review" ? at : null).run();
  if (row.by || row.from) await database.prepare("UPDATE onboarding_submissions SET submitted_by_user_id = ?, submitted_by_email = ?, resubmitted_from = ? WHERE id = ?").bind(row.by ?? null, row.by ? `${row.by}@example.com` : null, row.from ?? null, row.id).run();
}
/** Inserts the account a viewer stands for, so the database side of the approver banner sees the flag. */
async function seedAccount(database: D1Database, viewer: ApprovalViewer) {
  await database.prepare("INSERT INTO account(id,name,email,emailVerified,role,status,must_change_password,is_player_approver,password_reset_required) VALUES (?,?,?,1,?,?,?,?,0)")
    .bind(viewer.id, viewer.name, viewer.email, viewer.role, viewer.status, viewer.mustChangePassword ? 1 : 0, viewer.isPlayerApprover ? 1 : 0).run();
}
/** A D1 database whose `batch` or `prepare` fails, for the failure paths. Other members pass through to the real database. */
function failing(database: D1Database, method: "batch" | "prepare"): D1Database {
  return new Proxy(database, {
    get(target, property) {
      if (property === method) return () => { throw new Error("database down"); };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
const count = async (database: D1Database, sql: string) => (await database.prepare(sql).first<{ n: number }>())!.n;
const quiet = async <T>(run: () => Promise<T>) => { const original = console.error; console.error = () => undefined; try { return await run(); } finally { console.error = original; } };

test("authorisation: 401 without a session, 403 without the hub, 403 for a hub user who is not the approver, 200 for the approver", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "s1" });
    const anonymous = deps({ database, files: bucket, viewer: null });
    assert.equal((await listApprovals(get("/api/approvals"), anonymous)).status, 401);
    assert.equal((await getApproval(get("/api/approvals/s1"), anonymous, "s1")).status, 401);
    assert.equal((await decideApproval(decide("s1", { decision: "reject", reason: "x", version: 1 }), anonymous, "s1")).status, 401);
    assert.equal((await getReceipt(get("/api/approvals/s1/receipt"), anonymous, "s1")).status, 401);

    const closer = deps({ database, files: bucket, viewer: NO_HUB });
    assert.equal((await listApprovals(get("/api/approvals"), closer)).status, 403);
    assert.equal((await getApproval(get("/api/approvals/s1"), closer, "s1")).status, 403);
    assert.equal((await decideApproval(decide("s1", { decision: "reject", reason: "x", version: 1 }), closer, "s1")).status, 403);
    assert.equal((await getReceipt(get("/api/approvals/s1/receipt"), closer, "s1")).status, 403);

    const staff = deps({ database, files: bucket, viewer: STAFF });
    assert.equal((await listApprovals(get("/api/approvals"), staff)).status, 403, "staff cannot see the queue, whatever hubs they hold");
    assert.equal((await getApproval(get("/api/approvals/s1"), staff, "s1")).status, 403);
    assert.equal((await getReceipt(get("/api/approvals/s1/receipt"), staff, "s1")).status, 403);

    const staffNotApprover = deps({ database, files: bucket, viewer: ADMIN });
    assert.equal((await listApprovals(get("/api/approvals"), staffNotApprover)).status, 200, "an admin without the flag can see the queue");
    const detail = await getApproval(get("/api/approvals/s1"), staffNotApprover, "s1");
    assert.equal(detail.status, 200);
    const detailBody = await detail.json() as { canDecide: boolean; canViewReceipt: boolean; receipt: unknown };
    assert.equal(detailBody.canDecide, false, "read-only without the flag");
    assert.equal(detailBody.canViewReceipt, true, "every admin can open the receipt");
    const ghl = mockGhl();
    assert.equal((await decideApproval(decide("s1", { decision: "approve", version: 1 }), deps({ database, files: bucket, viewer: ADMIN, ghl }), "s1")).status, 403, "non-approver cannot approve");
    assert.equal((await decideApproval(decide("s1", { decision: "reject", reason: "no", version: 1 }), staffNotApprover, "s1")).status, 403, "non-approver cannot reject");
    assert.equal(ghl.calls.length, 0, "a refused decision touches nothing");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0);

    const admin = deps({ database, files: bucket, viewer: ADMIN, ghl });
    assert.equal((await decideApproval(decide("s1", { decision: "reject", reason: "no", version: 1 }), admin, "s1")).status, 403, "an admin who is not the approver cannot decide");

    const approver = deps({ database, files: bucket, viewer: APPROVER, ghl });
    const approved = await decideApproval(decide("s1", { decision: "approve", version: 1 }), approver, "s1");
    assert.equal(approved.status, 200, "the flagged admin can approve");
  } finally { await proxy.dispose(); }
});

test("a closer (plans 0026, 0053) can never decide, even with the approver flag; nothing reaches GHL and nothing is recorded", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "s3", by: CLOSER.id });
    const ghl = mockGhl();
    for (const viewer of [CLOSER, { ...CLOSER, isPlayerApprover: true }]) {
      const closer = deps({ database, files: bucket, viewer, ghl });
      assert.equal((await decideApproval(decide("s3", { decision: "approve", version: 1 }), closer, "s3")).status, 403);
      assert.equal((await decideApproval(decide("s3", { decision: "reject", reason: "no", version: 1 }), closer, "s3")).status, 403);
      assert.equal((await decideApproval(decide("s3", { decision: "request_changes", reason: "no", version: 1 }), closer, "s3")).status, 403);
      assert.equal((await decideApproval(decide("nope", { decision: "reject", reason: "no", version: 1 }), closer, "nope")).status, 403, "refused before the id is looked up");
    }
    assert.equal(ghl.calls.length, 0, "nothing reaches GHL");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0);
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_submissions WHERE status = 'pending_review'"), 1, "the submission stays pending");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_submissions WHERE reviewed_by_user_id IS NOT NULL"), 0);
  } finally { await proxy.dispose(); }
});

test("authorisation: a suspended, unverified or password-change-pending account, a cross-origin POST and a cross-site GET are refused; no approver configured means nobody decides", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "s2" });
    assert.equal((await listApprovals(get("/api/approvals"), deps({ database, files: bucket, viewer: { ...APPROVER, mustChangePassword: true } }))).status, 403);
    assert.equal((await listApprovals(get("/api/approvals"), deps({ database, files: bucket, viewer: { ...APPROVER, status: "disabled" } }))).status, 401);
    const cross = await decideApproval(decide("s2", { decision: "reject", reason: "no", version: 1 }, { origin: "https://evil.test" }), deps({ database, files: bucket }), "s2");
    assert.equal(cross.status, 403, "cross-origin POST");
    assert.equal((await listApprovals(get("/api/approvals", { "sec-fetch-site": "cross-site" }), deps({ database, files: bucket }))).status, 403, "cross-site read");
    const unset = deps({ database, files: bucket, viewer: ADMIN });
    assert.equal((await decideApproval(decide("s2", { decision: "reject", reason: "no", version: 1 }), unset, "s2")).status, 403, "an admin without the flag cannot decide, and with no Player Approver nobody can");
    const listUnset = await listApprovals(get("/api/approvals"), unset);
    assert.equal((await listUnset.json() as { approverConfigured: boolean }).approverConfigured, false, "the page can show the banner");
    assert.equal((await decideApproval(decide("missing", { decision: "reject", reason: "no", version: 1 }), deps({ database, files: bucket }), "bad id!")).status, 404);
    assert.equal((await decideApproval(decide("missing", { decision: "reject", reason: "no", version: 1 }), deps({ database, files: bucket }), "missing")).status, 404);
  } finally { await proxy.dispose(); }
});

test("required reasons: reject and request changes need one (1 to 1000 characters); approval takes none; nothing is written on a 400", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "r1" });
    const approver = deps({ database, files: bucket });
    for (const body of [{ decision: "reject", version: 1 }, { decision: "request_changes", version: 1 }, { decision: "reject", reason: "   ", version: 1 }, { decision: "request_changes", reason: "", version: 1 }]) {
      assert.equal((await decideApproval(decide("r1", body), approver, "r1")).status, 400, JSON.stringify(body));
    }
    assert.equal((await decideApproval(decide("r1", { decision: "reject", reason: "x".repeat(1001), version: 1 }), approver, "r1")).status, 400, "over 1000 characters");
    assert.equal((await decideApproval(decide("r1", { decision: "approve", reason: "fine", version: 1 }), approver, "r1")).status, 400, "an approval takes no reason");
    assert.equal((await decideApproval(decide("r1", { decision: "reject", reason: "x", version: 1, extra: true }), approver, "r1")).status, 400, "unknown fields are refused");
    assert.equal((await decideApproval(decide("r1", { decision: "maybe", reason: "x", version: 1 }), approver, "r1")).status, 400, "unknown decision");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0);
    const ok = await decideApproval(decide("r1", { decision: "reject", reason: "x".repeat(1000), version: 1 }), approver, "r1");
    assert.equal(ok.status, 200, "1000 characters is allowed");
    const row = await database.prepare("SELECT status, decision_reason, version FROM onboarding_submissions WHERE id='r1'").first<{ status: string; decision_reason: string; version: number }>();
    assert.deepEqual(row, { status: "rejected", decision_reason: "x".repeat(1000), version: 2 });
  } finally { await proxy.dispose(); }
});

test("stale review: a decision with an old version is a 409 and changes nothing", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "v1", version: 3 });
    const ghl = mockGhl();
    const approver = deps({ database, files: bucket, ghl });
    const stale = await decideApproval(decide("v1", { decision: "approve", version: 2 }), approver, "v1");
    assert.equal(stale.status, 409);
    assert.match(((await stale.json()) as { error: string }).error, /changed since you opened it/);
    assert.equal(ghl.calls.length, 0, "no GHL write for a stale view");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='v1'").first<{ status: string }>())?.status, "pending_review");
    assert.equal((await decideApproval(decide("v1", { decision: "reject", reason: "no", version: 3 }), approver, "v1")).status, 200, "the current version works");
  } finally { await proxy.dispose(); }
});

test("approval: lookup by player email, then one create with only the names and WhatsApp, the pro_pathway tag and no note; a second approve is a 409 and writes GHL no more", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "a1", email: "jaden.test@example.com", first: "Jaden", last: "Player", receipt: true });
    const ghl = mockGhl();
    const approver = deps({ database, files: bucket, ghl });
    const first = await decideApproval(decide("a1", { decision: "approve", version: 1 }), approver, "a1");
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), { ok: true, status: "approved", statusLabel: "Approved", version: 2 });
    assert.deepEqual(lookups(ghl.calls), ["jaden.test@example.com", PHONE], "the player email, then the WhatsApp number; there is no guardian email to try");
    assert.ok(ghl.calls.findIndex(call => call.path.startsWith(LOOKUP)) < ghl.calls.findIndex(call => call.method === "POST" && call.path === "/contacts/"), "the lookup comes before any write");
    assert.deepEqual(writes(ghl.calls), [CREATE, TAG], "no note is added");
    const create = ghl.calls.find(call => call.method === "POST" && call.path === "/contacts/")!.body!;
    assert.deepEqual(create, { firstName: "Jaden", lastName: "Player", email: "jaden.test@example.com", phone: "+12025550147", locationId: "loc" }, "a player's approval sends the names, the WhatsApp number and the player email as the key, and nothing else");
    assert.equal(JSON.stringify(create).includes("f_status"), false, "approval never sets Program Status or any status field");
    assert.deepEqual(ghl.calls.find(call => call.path.endsWith("/tags"))!.body, { tags: ["pro_pathway"] });
    assert.equal(ghl.calls.some(call => call.path.endsWith("/notes")), false, "nothing calls the note endpoint");
    assert.doesNotMatch(JSON.stringify(ghl.calls), /submissions\/|Slip|Ünïcode|Single Window|Wise|FXP-/, "no file key or name, and no form answer, goes to GHL");

    const row = await database.prepare("SELECT status, ghl_contact_id, version, reviewed_by_user_id, decided_at, decision_reason FROM onboarding_submissions WHERE id='a1'").first<Record<string, unknown>>();
    assert.deepEqual(row, { status: "approved", ghl_contact_id: "c1", version: 2, reviewed_by_user_id: "approver-1", decided_at: "2026-10-22T10:00:00.000Z", decision_reason: null });
    const history = await database.prepare("SELECT decision, from_status, reason, actor_user_id, ghl_contact_id FROM onboarding_decisions WHERE submission_id='a1'").all<Record<string, unknown>>();
    assert.deepEqual(history.results, [{ decision: "approved", from_status: "pending_review", reason: null, actor_user_id: "approver-1", ghl_contact_id: "c1" }]);

    const callsAfterFirst = ghl.calls.length;
    const second = await decideApproval(decide("a1", { decision: "approve", version: 1 }), approver, "a1");
    assert.equal(second.status, 409, "a duplicate approval is refused");
    const again = await decideApproval(decide("a1", { decision: "approve", version: 2 }), approver, "a1");
    assert.equal(again.status, 409, "and so is one with the new version");
    assert.equal(ghl.calls.length, callsAfterFirst, "no second GHL write");
    assert.equal(writes(ghl.calls).filter(call => call === CREATE).length, 1, "exactly one create");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions WHERE submission_id='a1'"), 1, "one history row");
    assert.equal((await decideApproval(decide("a1", { decision: "reject", reason: "late", version: 2 }), approver, "a1")).status, 409, "an approved submission cannot be rejected later");
  } finally { await proxy.dispose(); }
});

test("GHL failure: the submission stays pending, nothing is recorded as approved, and no history row exists", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "g1" });
    const denied = mockGhl(call => (call.method === "POST" && call.path === "/contacts/" ? 403 : undefined));
    const response = await quiet(async () => decideApproval(decide("g1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: denied }), "g1"));
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /t0k3n|upstream/);
    const row = await database.prepare("SELECT status, ghl_contact_id, version FROM onboarding_submissions WHERE id='g1'").first<Record<string, unknown>>();
    assert.deepEqual(row, { status: "pending_review", ghl_contact_id: null, version: 1 });
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0, "no approved history row");
    assert.equal(writes(denied.calls).length, 1, "only the failed create");

    // A tag failure after this approval created the contact: the contact is deleted again, so nothing half-applied remains in GHL.
    const tagFails = mockGhl(call => (call.path.endsWith("/tags") ? 403 : undefined));
    const tagged = await quiet(async () => decideApproval(decide("g1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: tagFails }), "g1"));
    assert.equal(tagged.status, 502);
    assert.deepEqual(writes(tagFails.calls), [CREATE, TAG, "DELETE /contacts/c1"], "the created contact is removed again");
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='g1'").first<{ status: string }>())?.status, "pending_review");

    // A D1 failure after GHL succeeded: the same undo, and the decision is not recorded.
    const ghl = mockGhl();
    const dbFails = await quiet(async () => decideApproval(decide("g1", { decision: "approve", version: 1 }), deps({ database: failing(database, "batch"), files: bucket, ghl }), "g1"));
    assert.equal(dbFails.status, 500);
    assert.deepEqual(writes(ghl.calls), [CREATE, TAG, "DELETE /contacts/c1"]);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='g1'").first<{ status: string }>())?.status, "pending_review");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0);
  } finally { await proxy.dispose(); }
});

test("a D1 batch that commits but loses its response is reported as recorded: no GHL contact is undone", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "lost1" });
    // The batch runs to completion, then the connection "fails": the decision is in D1 but the call reports an error.
    const losesResponse = new Proxy(database, {
      get(target, property) {
        if (property === "batch") return async (statements: D1PreparedStatement[]) => { await target.batch(statements); throw new Error("connection reset"); };
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const ghl = mockGhl();
    const response = await quiet(async () => decideApproval(decide("lost1", { decision: "approve", version: 1 }), deps({ database: losesResponse, files: bucket, ghl }), "lost1"));
    assert.equal(response.status, 200, "the decision is recorded, so the approval succeeds");
    assert.equal(writes(ghl.calls).includes("DELETE /contacts/c1"), false, "the contact is kept");
    assert.equal((await database.prepare("SELECT status, ghl_contact_id FROM onboarding_submissions WHERE id='lost1'").first<Record<string, string>>())?.status, "approved");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions WHERE submission_id='lost1'"), 1);
  } finally { await proxy.dispose(); }
});

test("race: when another request approves first, the losing request deletes no contact; the winner's contact stays and there is one decision", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  const logs: string[] = [], original = console.error;
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  try {
    await seed(database, bucket, { id: "race1", email: "race@example.com" });
    // One GHL contact per email: the first request finds none and creates it; from then on the lookup finds it, so the second request updates it.
    // The first request's create is held (after the contact exists) until the second request has finished.
    const calls: Call[] = [];
    let exists = false, release!: () => void, started!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const reached = new Promise<void>(resolve => { started = resolve; });
    const fetchImpl = (async (input: string, init?: RequestInit) => {
      const url = new URL(String(input));
      const call: Call = { method: init?.method ?? "GET", path: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      if (call.path.startsWith("/locations/")) return Response.json({ customFields: PROGRAM_STATUS });
      if (url.pathname === LOOKUP) return Response.json(exists ? { contact: { id: "c-shared" } } : {});
      if (call.method === "POST" && url.pathname === "/contacts/") {
        exists = true; started(); await gate;
        return Response.json({ contact: { id: "c-shared" } });
      }
      return Response.json({});
    }) as unknown as typeof fetch;
    const config: GhlConfig = { token: "t0k3n", locationId: "loc", contactType: "customer", fetchImpl };
    const requestDeps = (newId: string): ApprovalDeps => ({ database, files: bucket, session: async () => APPROVER, ghl: async () => config, now: () => NOW, newId: () => newId });

    const losing = decideApproval(decide("race1", { decision: "approve", version: 1 }), requestDeps("decision-A"), "race1");
    await reached; // A has created the contact and is waiting before its D1 batch.
    const winner = await decideApproval(decide("race1", { decision: "approve", version: 1 }), requestDeps("decision-B"), "race1");
    release();
    const loser = await losing;

    assert.equal(winner.status, 200, "the first decision to reach D1 is recorded");
    assert.equal(loser.status, 409, "the second one loses the race");
    assert.deepEqual(writes(calls).filter(line => line.startsWith("DELETE")), [], "the losing request deletes no contact");
    assert.deepEqual(writes(calls).filter(line => line === CREATE || line === "PUT /contacts/c-shared"), [CREATE, "PUT /contacts/c-shared"], "one create, then the second request updates the same contact");
    assert.deepEqual(await database.prepare("SELECT status, ghl_contact_id, version FROM onboarding_submissions WHERE id='race1'").first(), { status: "approved", ghl_contact_id: "c-shared", version: 2 });
    assert.deepEqual((await database.prepare("SELECT id, decision FROM onboarding_decisions WHERE submission_id='race1'").all<Record<string, string>>()).results, [{ id: "decision-B", decision: "approved" }]);
    assert.match(logs.join("\n"), /ghl_undo_skipped/, "the skipped undo is logged");
  } finally { console.error = original; await proxy.dispose(); }
});

test("undo is skipped when the re-read cannot confirm the submission is still pending", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  const logs: string[] = [], original = console.error;
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  try {
    await seed(database, bucket, { id: "undo1" });
    // The contact is created, the tag call fails so the batch is never reached, and the confirming read of the submission fails too.
    const ghl = mockGhl(call => (call.path.endsWith("/tags") ? 403 : undefined));
    const brokenRead = new Proxy(database, {
      get(target, property) {
        if (property === "prepare") return (sql: string) => {
          if (sql.includes("COUNT(*) FROM onboarding_decisions d")) return { bind: () => ({ first: async () => { throw new Error("read down"); } }) } as unknown as D1PreparedStatement;
          return target.prepare(sql);
        };
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const response = await decideApproval(decide("undo1", { decision: "approve", version: 1 }), deps({ database: brokenRead, files: bucket, ghl }), "undo1");
    assert.equal(response.status, 502, "the tag failure is reported");
    assert.deepEqual(writes(ghl.calls).filter(line => line.startsWith("DELETE")), [], "nothing is deleted without a confirmed pending submission");
    assert.match(logs.join("\n"), /ghl_undo_skipped/);
    assert.deepEqual(await database.prepare("SELECT status, ghl_contact_id FROM onboarding_submissions WHERE id='undo1'").first(), { status: "pending_review", ghl_contact_id: null });
  } finally { console.error = original; await proxy.dispose(); }
});

test("GHL not configured is a 503 and nothing is written; a custom field GHL refuses is retried without fields", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "n1", guardian: true });
    const unconfigured = { ...deps({ database, files: bucket }), ghl: async () => { const { GhlError } = await import("../src/server/ghl"); throw new GhlError("Player data is not configured.", 503); } };
    assert.equal((await decideApproval(decide("n1", { decision: "approve", version: 1 }), unconfigured, "n1")).status, 503);
    // GHL refuses the parent email field only when there is one to refuse; the retry without fields is accepted.
    const rejecting = mockGhl(call => (call.method === "POST" && call.path === "/contacts/" && ((call.body?.customFields as unknown[] | undefined)?.length ?? 0) > 0 ? 422 : undefined));
    const response = await quiet(async () => decideApproval(decide("n1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: rejecting }), "n1"));
    assert.equal(response.status, 200, "the approval is not lost");
    const creates = rejecting.calls.filter(call => call.method === "POST" && call.path === "/contacts/");
    assert.equal(creates.length, 2);
    assert.deepEqual(creates[0].body!.customFields, [{ id: "f_guard", field_value: "parent@example.com" }]);
    assert.equal("customFields" in creates[1].body!, false, "the retry sends no custom field");
    assert.deepEqual(lookups(rejecting.calls), ["n1@example.com", "parent@example.com", PHONE], "the lookups are not repeated for the retry");
    assert.deepEqual(writes(rejecting.calls), [CREATE, CREATE, TAG], "the retry is the only extra write");
  } finally { await proxy.dispose(); }
});

test("an existing GHL contact is updated, not duplicated: a contact found by player email is PUT with names and email, and never deleted when a later step fails", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "e1", email: "e1@example.com", guardian: true });
    const existing = mockGhl(call => (call.path.endsWith("/tags") ? 403 : undefined), PROGRAM_STATUS, { "e1@example.com": "c-old" });
    assert.equal((await quiet(async () => decideApproval(decide("e1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: existing }), "e1"))).status, 502);
    assert.deepEqual(lookups(existing.calls), ["e1@example.com"], "a player-email match stops the lookup: the guardian email is not tried");
    assert.deepEqual(writes(existing.calls), ["PUT /contacts/c-old", "POST /contacts/c-old/tags"], "no create, and no delete of a contact this approval did not create");
    const put = existing.calls.find(call => call.method === "PUT")!.body!;
    assert.deepEqual([put.firstName, put.lastName, put.email], ["Test", "Player", "e1@example.com"], "a player-email match updates the name and email");
    assert.equal("locationId" in put, false);

    // The retry: with the tag working, the approval records the matched contact's id.
    const working = mockGhl(() => undefined, PROGRAM_STATUS, { "e1@example.com": "c-old" });
    assert.equal((await decideApproval(decide("e1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: working }), "e1")).status, 200);
    assert.deepEqual(writes(working.calls), ["PUT /contacts/c-old", "POST /contacts/c-old/tags"]);
    assert.equal((await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id='e1'").first<{ ghl_contact_id: string }>())?.ghl_contact_id, "c-old");
  } finally { await proxy.dispose(); }
});

test("guardian match: when only the parent email has a contact, it is updated with the phone, parent email and tag, but its name and email are not sent", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "gm1", email: "kid@example.com", guardian: true, payment: { paymentPlan: "split", currency: "EUR", amountPaid: "300", paymentDate: "2026-10-20" } });
    // The location has fields for the payment answers too: they are still not sent (plan 0027).
    const fields = [...PROGRAM_STATUS, { id: "f_amount", name: "FXP Last Payment Amount" }, { id: "f_date", name: "FXP Last Payment Date" }];
    const ghl = mockGhl(() => undefined, fields, { "parent@example.com": "c-parent" });
    const response = await decideApproval(decide("gm1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl }), "gm1");
    assert.equal(response.status, 200);
    assert.deepEqual(lookups(ghl.calls), ["kid@example.com", "parent@example.com"], "player email first, then the parent email");
    assert.deepEqual(writes(ghl.calls), ["PUT /contacts/c-parent", "POST /contacts/c-parent/tags"]);
    const put = ghl.calls.find(call => call.method === "PUT")!.body!;
    assert.deepEqual(put, { phone: "+12025550147", customFields: [{ id: "f_guard", field_value: "parent@example.com" }] }, "only the phone and the parent email; no name or player email");
    assert.doesNotMatch(JSON.stringify(put), /Split|EUR|300|2026-10-20|Test|Player|Pat Parent/);
    assert.equal((await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id='gm1'").first<{ ghl_contact_id: string }>())?.ghl_contact_id, "c-parent");

    // A player who filled the form in: no parent email, so only one lookup, and a create when it finds nothing.
    await seed(database, bucket, { id: "gm2", email: "solo@example.com" });
    const solo = mockGhl(() => undefined, fields, { "parent@example.com": "c-parent" });
    assert.equal((await decideApproval(decide("gm2", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: solo }), "gm2")).status, 200);
    assert.deepEqual(lookups(solo.calls), ["solo@example.com", PHONE]);
    assert.deepEqual(writes(solo.calls), [CREATE, TAG]);
  } finally { await proxy.dispose(); }
});

test("phone match (issue #83): with no email match, the contact with the WhatsApp number is updated and tagged, not duplicated, and keeps its name and email", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "pm1", email: "new@example.com" });
    const ghl = mockGhl(() => undefined, PROGRAM_STATUS, { [PHONE]: "c-phone" });
    assert.equal((await decideApproval(decide("pm1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl }), "pm1")).status, 200);
    assert.deepEqual(lookups(ghl.calls), ["new@example.com", PHONE], "email first, then the WhatsApp number");
    assert.deepEqual(writes(ghl.calls), ["PUT /contacts/c-phone", "POST /contacts/c-phone/tags"], "no new contact");
    assert.deepEqual(ghl.calls.find(call => call.method === "PUT")!.body, { phone: PHONE }, "the matched contact keeps its own name and email");
    assert.deepEqual(ghl.calls.find(call => call.path.endsWith("/tags"))!.body, { tags: ["pro_pathway"] });
    assert.equal((await database.prepare("SELECT ghl_contact_id FROM onboarding_submissions WHERE id='pm1'").first<{ ghl_contact_id: string }>())?.ghl_contact_id, "c-phone");
  } finally { await proxy.dispose(); }
});

test("a failed lookup stops the approval before any write: a token without contact read access is a clear 503, any other failure a 502", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "lk1", guardian: true });
    const noScope = mockGhl(call => (call.path.startsWith(LOOKUP) ? 401 : undefined));
    const response = await quiet(async () => decideApproval(decide("lk1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: noScope }), "lk1"));
    assert.equal(response.status, 503);
    const body = await response.json() as { error: string };
    assert.match(body.error, /cannot read contacts/);
    assert.match(body.error, /nothing was written/);
    assert.doesNotMatch(body.error, /t0k3n|upstream/);
    assert.deepEqual(writes(noScope.calls), [], "nothing is created or updated");
    assert.deepEqual(lookups(noScope.calls), ["lk1@example.com"], "the first lookup failing stops the second");

    const guardianFails = mockGhl(call => (call.path.startsWith(LOOKUP) && call.path.includes("parent") ? 400 : undefined));
    const second = await quiet(async () => decideApproval(decide("lk1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: guardianFails }), "lk1"));
    assert.equal(second.status, 502);
    assert.match((await second.json() as { error: string }).error, /could not be looked up/);
    assert.deepEqual(writes(guardianFails.calls), [], "a failed guardian lookup does not fall back to creating a contact");
    assert.deepEqual(await database.prepare("SELECT status, ghl_contact_id FROM onboarding_submissions WHERE id='lk1'").first(), { status: "pending_review", ghl_contact_id: null });
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0);

    // GHL answering 404 for the lookup means no such contact, not a failure: the approval creates one.
    const notFound = mockGhl(call => (call.path.startsWith(LOOKUP) ? 404 : undefined));
    assert.equal((await quiet(async () => decideApproval(decide("lk1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: notFound }), "lk1"))).status, 200);
    assert.deepEqual(writes(notFound.calls), [CREATE, TAG]);
  } finally { await proxy.dispose(); }
});

test("payment details stay in D1: no payment answer is sent or noted, even when the location has fields with their labels", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "pd1", payment: { currency: "USD", totalPrice: "1200", paymentPlan: "full", amountPaid: "1200", paymentDate: "2026-10-21", paymentNotes: "Paid in one go." } });
    const fields = [...PROGRAM_STATUS, { id: "f_cur", name: "Main Currency" }, { id: "f_plan", name: "Payment Plan" }, { id: "f_amount", name: "FXP Last Payment Amount" }, { id: "f_date", name: "FXP Last Payment Date" }, { id: "f_note", name: "FXP Payment Note" }, { id: "f_total", name: "Total Amount Paid" }];
    const ghl = mockGhl(() => undefined, fields);
    assert.equal((await decideApproval(decide("pd1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl }), "pd1")).status, 200);
    const create = ghl.calls.find(call => call.method === "POST" && call.path === "/contacts/")!.body!;
    assert.deepEqual(create, { firstName: "Test", lastName: "Player", email: "pd1@example.com", phone: "+12025550147", locationId: "loc" });
    assert.deepEqual(writes(ghl.calls), [CREATE, TAG]);
    assert.doesNotMatch(JSON.stringify(ghl.calls), /USD|1200|Full|2026-10-21|Paid in one go|Single Window|Wise/, "no payment answer or form choice reaches GHL");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_submissions WHERE id='pd1' AND answers_json LIKE '%Paid in one go%'"), 1, "the answers are still stored in D1");
  } finally { await proxy.dispose(); }
});

test("a submission stored before the payment details existed still renders and approves", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "old1", legacy: true });
    const stored = JSON.parse((await database.prepare("SELECT answers_json FROM onboarding_submissions WHERE id='old1'").first<{ answers_json: string }>())!.answers_json) as Record<string, unknown>;
    for (const key of PAYMENT_KEYS) assert.equal(key in stored, false, `${key} is absent from the stored row`);
    const detail = await (await getApproval(get("/api/approvals/old1"), deps({ database, files: bucket, viewer: ADMIN }), "old1")).json() as { groups: { title: string; rows: { label: string; value: string }[] }[]; answers: Record<string, unknown> };
    const payment = detail.groups.find(group => group.title === "Payment details")!;
    assert.deepEqual(payment.rows.map(row => [row.label, row.value]), [["Payment plan", ""], ["Currency", ""], ["Total program price", ""], ["Amount paid", ""], ["Payment date", ""], ["Additional notes", ""]], "the rows exist and are empty (shown as not given)");
    assert.equal(detail.answers.currency, "", "the answers are completed with blanks for the page");
    const ghl = mockGhl(() => undefined, [...PROGRAM_STATUS, { id: "f_amount", name: "FXP Last Payment Amount" }]);
    assert.equal((await decideApproval(decide("old1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl }), "old1")).status, 200);
    assert.deepEqual(writes(ghl.calls), [CREATE, TAG]);
    assert.equal("customFields" in ghl.calls.find(call => call.method === "POST" && call.path === "/contacts/")!.body!, false, "no custom field is sent for an old player row");
  } finally { await proxy.dispose(); }
});

test("guardian: the parent name is never sent, the parent email goes to its field, and a location without that field is flagged on the page and still approves", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "gp1", guardian: true, payment: { parentName: "Pat Parent" } });
    // The field list is cached per process, so each scenario starts from a cleared cache.
    const without = mockGhl(() => undefined, [{ id: "f_prog", name: "Program" }]);
    const flagged = await (await getApproval(get("/api/approvals/gp1"), deps({ database, files: bucket, viewer: ADMIN, ghl: without }), "gp1")).json() as { parentEmailMissing: boolean };
    assert.equal(flagged.parentEmailMissing, true, "the page says the parent email is not sent");

    await seed(database, bucket, { id: "gp2", guardian: true, payment: { parentName: "Pat Parent" } });
    resetFieldCache();
    const withField = mockGhl(() => undefined, [...PROGRAM_STATUS, { id: "f_parent", name: "Parent Name" }]);
    const shown = await (await getApproval(get("/api/approvals/gp2"), deps({ database, files: bucket, viewer: ADMIN, ghl: withField }), "gp2")).json() as { parentEmailMissing: boolean };
    assert.equal(shown.parentEmailMissing, false);
    assert.equal((await decideApproval(decide("gp2", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: withField }), "gp2")).status, 200);
    const create = withField.calls.find(call => call.method === "POST" && call.path === "/contacts/")!.body!;
    assert.deepEqual(create.customFields, [{ id: "f_guard", field_value: "parent@example.com" }], "the parent email goes to its field");
    assert.equal(JSON.stringify(withField.calls).includes("Pat Parent"), false, "the parent name is never sent, not even to a field labelled for it");

    resetFieldCache();
    assert.equal((await decideApproval(decide("gp1", { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl: without }), "gp1")).status, 200, "the approval still goes through");
    const bare = without.calls.find(call => call.method === "POST" && call.path === "/contacts/")!.body!;
    assert.equal("customFields" in bare, false, "without the field the parent email is not sent; it stays in D1");
    assert.equal(JSON.stringify(without.calls).includes("parent@example.com"), false);
  } finally { await proxy.dispose(); }
});

test("reject and request changes: D1 only, history kept, the submission can be corrected by a new submission", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "rc1", email: "repeat@example.com", first: "Repeat", last: "Applicant" });
    await seed(database, bucket, { id: "rc0", email: "repeat@example.com", first: "Repeat", last: "Applicant", status: "changes_requested", version: 2, decidedBy: "approver-1", submitted: "2026-10-10T09:00:00.000Z" });
    const ghl = mockGhl();
    const approver = deps({ database, files: bucket, ghl });
    const changes = await decideApproval(decide("rc1", { decision: "request_changes", reason: "Add a clearer receipt.", version: 1 }), approver, "rc1");
    assert.equal(changes.status, 200);
    assert.equal(ghl.calls.length, 0, "no GHL call for a change request");
    assert.equal((await database.prepare("SELECT status, decision_reason FROM onboarding_submissions WHERE id='rc1'").first<Record<string, string>>())?.status, "changes_requested");
    const rejected = await decideApproval(decide("rc1", { decision: "reject", reason: "Not eligible.", version: 2 }), approver, "rc1");
    assert.equal(rejected.status, 409, "a decided submission is not decided again");
    const history = await database.prepare("SELECT decision, reason FROM onboarding_decisions WHERE submission_id='rc1' ORDER BY decided_at").all<Record<string, string>>();
    assert.deepEqual(history.results, [{ decision: "changes_requested", reason: "Add a clearer receipt." }]);
    // The earlier submission stays in history and is still shown as changes requested.
    const old = await getApproval(get("/api/approvals/rc0"), deps({ database, files: bucket, viewer: APPROVER }), "rc0");
    const oldBody = await old.json() as { status: string; decisions: unknown[]; repeats: { id: string }[] };
    assert.equal(oldBody.status, "changes_requested");
    assert.equal(oldBody.repeats.length, 1, "the other submission is shown as a repeat");
    const pending = await getApproval(get("/api/approvals/rc1"), deps({ database, files: bucket, viewer: APPROVER }), "rc1");
    const pendingBody = await pending.json() as { status: string; decisions: { decision: string; reason: string }[] };
    assert.equal(pendingBody.status, "changes_requested");
    assert.equal(pendingBody.decisions[0].reason, "Add a clearer receipt.", "history is shown with the reason");
  } finally { await proxy.dispose(); }
});

test("resubmission: a corrected form is a new pending row with the earlier one kept, and both are listed as repeats", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "old", email: "again@example.com", status: "changes_requested", version: 2, decidedBy: "approver-1", submitted: "2026-10-01T09:00:00.000Z" });
    await seed(database, bucket, { id: "new", email: "again@example.com", submitted: "2026-10-22T08:00:00.000Z" });
    const pending = await listApprovals(get("/api/approvals?view=pending_review"), deps({ database, files: bucket, viewer: ADMIN }));
    const body = await pending.json() as { rows: { id: string; repeatCount: number; status: string }[]; counts: Record<string, number> };
    assert.deepEqual(body.rows.map(row => [row.id, row.repeatCount]), [["new", 1]]);
    assert.equal(body.counts.changes_requested, 1);
    const detail = await (await getApproval(get("/api/approvals/new"), deps({ database, files: bucket, viewer: ADMIN }), "new")).json() as { repeats: { id: string; status: string }[] };
    assert.deepEqual(detail.repeats.map(item => [item.id, item.status]), [["old", "changes_requested"]]);
  } finally { await proxy.dispose(); }
});

test("queue: views, search across name, email, guardian and program, newest first, and pages", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    for (let index = 0; index < 30; index++) {
      const day = String(index + 1).padStart(2, "0");
      await seed(database, bucket, { id: `p${String(index).padStart(2, "0")}`, first: index === 3 ? "Ada" : "Pat", last: `Number${index}`, submitted: `2026-10-${day}T09:00:00.000Z`, program: index === 7 ? "VSL" : "Single Window", guardian: index === 9 });
    }
    await seed(database, bucket, { id: "ap1", status: "approved", ghl: "c-ap1", version: 2, decidedBy: "approver-1", first: "Zed", last: "Done" });
    await seed(database, bucket, { id: "rj1", status: "rejected", version: 2, decidedBy: "approver-1", email: "no@example.com" });
    await seedAccount(database, APPROVER);
    const viewer = deps({ database, files: bucket, viewer: ADMIN });
    const list = async (query: string) => (await listApprovals(get(`/api/approvals?${query}`), viewer)).json() as Promise<{ rows: { id: string; playerName: string; status: string }[]; total: number; page: number; pageSize: number; counts: Record<string, number>; approverConfigured: boolean }>;

    const pendingPage1 = await list("view=pending_review");
    assert.equal(pendingPage1.total, 30);
    assert.equal(pendingPage1.rows.length, 25, "default page size 25");
    assert.equal(pendingPage1.rows[0].id, "p29", "newest first");
    assert.deepEqual(pendingPage1.counts, { pending_review: 30, awaiting_payment: 0, approved: 1, changes_requested: 0, rejected: 1, payments_to_check: 0 });
    assert.equal(pendingPage1.approverConfigured, true);
    const pendingPage2 = await list("view=pending_review&page=2&pageSize=25");
    assert.equal(pendingPage2.rows.length, 5);
    assert.equal(pendingPage2.page, 2);
    const small = await list("view=pending_review&page=3&pageSize=10");
    assert.equal(small.rows.length, 10, "page 3 of 10 per page");
    assert.equal((await list("view=pending_review&page=9&pageSize=10")).rows.length, 0, "past the last page is empty, not an error");

    assert.deepEqual((await list("view=approved")).rows.map(row => row.id), ["ap1"]);
    assert.deepEqual((await list("view=rejected")).rows.map(row => row.id), ["rj1"]);
    assert.equal((await list("view=changes_requested")).total, 0);
    assert.equal((await list("")).total, 30, "the default view is pending review");
    assert.equal((await listApprovals(get("/api/approvals?view=bogus"), viewer)).status, 400, "unknown view");
    assert.equal((await listApprovals(get("/api/approvals?pageSize=500"), viewer)).status, 400, "page size is capped");

    assert.deepEqual((await list("view=pending_review&q=number7")).rows.map(row => row.id), ["p07"], "by name");
    assert.deepEqual((await list("view=pending_review&q=ADA")).rows.map(row => row.id), ["p03"], "case-insensitive first name");
    assert.deepEqual((await list("view=pending_review&q=p09%40example")).rows.map(row => row.id), ["p09"], "by email");
    assert.equal((await list("view=pending_review&q=vsl")).rows[0].id, "p07", "by program");
    assert.deepEqual((await list("view=pending_review&q=parent%40example")).rows.map(row => row.id), ["p09"], "by guardian email");
    assert.equal((await list("view=pending_review&q=%25")).total, 0, "a percent sign is literal, not a wildcard");
    assert.equal((await list("view=pending_review&q=_")).total, 0, "an underscore is literal too");
    assert.equal((await list("view=pending_review&q=zzz")).total, 0);
    assert.equal(await pendingApprovalCount(database), 30, "the sidebar count");
    const longEmail = `${"a".repeat(70)}@example.com`;
    await seed(database, bucket, { id: "long-email", email: longEmail, submitted: "2026-10-29T09:00:00.000Z" });
    const longFound = await listApprovals(get(`/api/approvals?view=pending_review&q=${longEmail.toUpperCase()}`), viewer);
    assert.deepEqual([longFound.status, ((await longFound.json()) as { rows: { id: string }[] }).rows.map(row => row.id)], [200, ["long-email"]], "issue #637: an 82-character term finds its row (D1 refuses a LIKE pattern over 50 bytes)");
    const longNone = await listApprovals(get(`/api/approvals?view=pending_review&q=${"b".repeat(100)}`), viewer);
    assert.deepEqual([longNone.status, ((await longNone.json()) as { total: number }).total], [200, 0]);
  } finally { await proxy.dispose(); }
});

test("receipt route: 401 and 403 for everyone but an admin or the approver; inline, correct type, private headers; no key in the JSON", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "rcpt", receipt: true });
    const route = (viewer: ApprovalViewer | null, headers: Record<string, string> = {}) => getReceipt(get("/api/approvals/rcpt/receipt", headers), deps({ database, files: bucket, viewer }), "rcpt");
    assert.equal((await route(null)).status, 401);
    assert.equal((await route(NO_HUB)).status, 403, "no hub");
    assert.equal((await route(STAFF)).status, 403, "staff");
    assert.equal((await route(STAFF, { "sec-fetch-site": "cross-site" })).status, 403, "cross-site read");
    const response = await route(ADMIN);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.match(response.headers.get("content-disposition")!, /^inline; filename="Slip \(_\w+_?\)\.png"; filename\*=UTF-8''/, "inline, with a safe ASCII fallback");
    assert.match(response.headers.get("content-disposition")!, /filename\*=UTF-8''Slip%20\(%C3%9C/, "the real name is kept in filename*");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("content-length"), "2048");
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.equal(bytes.byteLength, 2048);
    assert.deepEqual([...bytes.slice(0, 8)], [...SIGNATURES.png]);
    assert.equal((await route(APPROVER)).status, 200, "the approver can open it");
    assert.equal((await getReceipt(get("/api/approvals/nope/receipt"), deps({ database, files: bucket, viewer: ADMIN }), "nope")).status, 404);
    assert.equal((await getReceipt(get("/api/approvals/rcpt/receipt"), deps({ database, files: undefined, viewer: ADMIN }), "rcpt")).status, 503, "no bucket is a generic 503");

    const adminDetail = await (await getApproval(get("/api/approvals/rcpt"), deps({ database, files: bucket, viewer: ADMIN }), "rcpt")).json() as { receipt: { name: string } };
    assert.equal(adminDetail.receipt.name, "Slip (Ünïcode).png");
    assert.doesNotMatch(JSON.stringify(adminDetail), /submissions\/|0123456789abcdef/);
  } finally { await proxy.dispose(); }
});

test("a database error is a generic 500, with no detail in the response", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    const broken = failing(database, "prepare");
    const response = await quiet(async () => listApprovals(get("/api/approvals"), deps({ database: broken, files: bucket, viewer: ADMIN })));
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /down|database/);
    assert.equal(await pendingApprovalCount(broken), null, "the sidebar count is left out when it cannot be read");
  } finally { await proxy.dispose(); }
});

/* ---------- Closer submission and admin approval (plan 0039) ---------- */

/** Registers a player through the real submit handler, so the price and the reported payment are in the ledger. Returns the stored submission id. */
async function register(database: D1Database, files: R2Bucket, email: string, patch: Partial<OnboardingAnswers> = {}, from?: string) {
  const form = new FormData();
  form.set("answers", JSON.stringify(validAnswers({ playerEmail: email, currency: "USD", totalPrice: "1200", amountPaid: "600", paymentPlan: "split", ...patch })));
  if (from) form.set("from", from);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  const request = new Request(`${ORIGIN}/api/onboarding`, { method: "POST", body, headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" } });
  const closer = { id: "closer-9", email: "closer9@example.com", name: "Cy Closer", role: "closer", status: "active", mustChangePassword: false };
  const response = await handleOnboarding(request, { database, session: async () => closer, now: () => NOW });
  assert.equal(response.status, 200, `${email} is registered`);
  const id = (await database.prepare("SELECT id FROM onboarding_submissions WHERE player_email = ? ORDER BY submitted_at DESC, rowid DESC").bind(email).first<{ id: string }>())!.id;
  await receiptUploaded(database, id, files); // the player's upload (plan 0063): the registration is then pending review
  return id;
}
/** The payments handlers as a signed-in viewer: the same checks as the Payments card on the player page. */
const paymentsAs = (database: D1Database, viewer: ApprovalViewer): PaymentsDeps => ({ database, session: async () => viewer, now: () => NOW, zone: "UTC" });
const payRequest = (path: string, body: unknown = {}) => new Request(`${ORIGIN}${path}`, { method: "POST", body: JSON.stringify(body), headers: { host: "portal.test", origin: ORIGIN, "content-type": "application/json", "sec-fetch-site": "same-origin" } });
const paymentsOf = async (database: D1Database, viewer: ApprovalViewer, id: string) => (await (await listPayments(get(`/api/closers/players/${id}/payments`), paymentsAs(database, viewer), id)).json()) as PaymentsDetail;

test("an approval needs the payment tick: refused with 400 before GHL is touched, stored with the decision and shown in its history; reject and request changes need none", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "t1", email: "tick1@example.com" });
    const ghl = mockGhl(), approver = deps({ database, files: bucket, ghl });
    for (const paymentCheck of [undefined, false, "yes", null, 1]) {
      const response = await decideApproval(decide("t1", { decision: "approve", version: 1, paymentCheck }), approver, "t1");
      assert.equal(response.status, 400, `paymentCheck ${JSON.stringify(paymentCheck)}`);
    }
    assert.equal(((await (await decideApproval(decide("t1", { decision: "approve", version: 1, paymentCheck: undefined }), approver, "t1")).json()) as { error: string }).error, "Tick that you verified the actual payment before approving.");
    assert.equal(ghl.calls.length, 0, "a request without the tick never reaches GHL");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0);
    assert.equal((await database.prepare("SELECT status FROM onboarding_submissions WHERE id='t1'").first<{ status: string }>())?.status, "pending_review");
    assert.equal((await decideApproval(decide("t1", { decision: "reject", reason: "No", version: 1, paymentCheck: true }), approver, "t1")).status, 400, "only an approval takes a tick");
    const closer = deps({ database, files: bucket, viewer: { ...STAFF, role: "closer", hubs: [], isPlayerApprover: true } });
    assert.equal((await decideApproval(decide("t1", { decision: "approve", version: 1, paymentCheck: true }), closer, "t1")).status, 403, "who may decide is still checked first: a closer is refused whatever the body says");
    assert.equal((await decideApproval(decide("t1", { decision: "approve", version: 1, paymentCheck: true }), deps({ database, files: bucket, ghl, viewer: ADMIN }), "t1")).status, 403, "and so is an admin who is not a Player Approver");

    assert.equal((await decideApproval(decide("t1", { decision: "approve", version: 1, paymentCheck: true }), approver, "t1")).status, 200);
    await seed(database, bucket, { id: "t2", email: "tick2@example.com" });
    await seed(database, bucket, { id: "t3", email: "tick3@example.com" });
    assert.equal((await decideApproval(decide("t2", { decision: "reject", reason: "Not eligible.", version: 1 }), approver, "t2")).status, 200, "a rejection needs no tick");
    assert.equal((await decideApproval(decide("t3", { decision: "request_changes", reason: "Clearer receipt.", version: 1 }), approver, "t3")).status, 200, "nor does a change request");
    assert.deepEqual((await database.prepare("SELECT submission_id, decision, payment_check FROM onboarding_decisions ORDER BY submission_id").all<Record<string, unknown>>()).results, [
      { submission_id: "t1", decision: "approved", payment_check: 1 }, { submission_id: "t2", decision: "rejected", payment_check: null }, { submission_id: "t3", decision: "changes_requested", payment_check: null },
    ]);

    // An older decision (recorded before the column existed) has no tick; the history says so only for the ones that have it.
    await seed(database, bucket, { id: "t4", email: "tick4@example.com", status: "approved", ghl: "c-old", version: 2 });
    await database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at,ghl_contact_id) VALUES ('d-old','t4','approved','pending_review',NULL,'approver-1','2026-10-21T10:00:00.000Z','c-old')").run();
    const history = async (id: string) => ((await (await getApproval(get(`/api/approvals/${id}`), deps({ database, files: bucket, viewer: ADMIN }), id)).json()) as { decisions: { decision: string; paymentCheck: boolean | null }[] }).decisions.map(item => [item.decision, item.paymentCheck]);
    assert.deepEqual(await history("t1"), [["approved", true]], "the history shows the approver's tick");
    assert.deepEqual(await history("t2"), [["rejected", null]]);
    assert.deepEqual(await history("t4"), [["approved", null]]);
  } finally { await proxy.dispose(); }
});

test("the tick is the approver's word, not the ledger's: an approval with nothing verified goes through after the tick, and a verified payment does not replace it; any admin can verify", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seedAccount(database, APPROVER); await seedAccount(database, ADMIN);
    const unverified = await register(database, bucket, "unverified@example.com"), verified = await register(database, bucket, "verified@example.com");
    // Registrations from before plan 0079: the form's amount has no automatic verification.
    await database.prepare("DELETE FROM payments WHERE entry_key IN (?, ?)").bind(`open-verified:${unverified}`, `open-verified:${verified}`).run();
    const ghl = mockGhl(), approver = deps({ database, files: bucket, ghl });
    // An admin who is not a Player Approver sees the review data and verifies the payment (the Verify action of the Payments card).
    const review = await (await getApproval(get(`/api/approvals/${verified}`), deps({ database, files: bucket, viewer: ADMIN }), verified)).json() as { canDecide: boolean; status: string; statusLabel: string };
    assert.deepEqual([review.canDecide, review.status, review.statusLabel], [false, "pending_review", "Pending Approval"], "the stored value stays, the label a person reads is Pending Approval");
    const before = await paymentsOf(database, ADMIN, verified);
    assert.deepEqual([before.summary.reportedMinor, before.summary.verifiedMinor, before.entries[0].canVerify], [60000, 0, true]);
    assert.equal((await verifyPayment(payRequest(`/api/closers/players/${verified}/payments/${before.entries[0].entryId}/verify`), paymentsAs(database, ADMIN), verified, before.entries[0].entryId)).status, 200);
    const after = await paymentsOf(database, ADMIN, verified);
    assert.deepEqual([after.summary.reportedMinor, after.summary.verifiedMinor, after.summary.provisionalMinor], [60000, 60000, 0]);
    assert.equal((await verifyPayment(payRequest("/x"), paymentsAs(database, { ...ADMIN, role: "closer" }), verified, after.entries[0].entryId)).status, 403, "a closer cannot verify");

    assert.equal((await decideApproval(decide(verified, { decision: "approve", version: 1, paymentCheck: undefined }), approver, verified)).status, 400, "verified money does not stand in for the tick");
    assert.equal((await decideApproval(decide(verified, { decision: "approve", version: 1, paymentCheck: true }), approver, verified)).status, 200);
    const none = await paymentsOf(database, APPROVER, unverified);
    assert.deepEqual([none.summary.reportedMinor, none.summary.verifiedMinor], [60000, 0], "nothing verified");
    assert.equal((await decideApproval(decide(unverified, { decision: "approve", version: 1, paymentCheck: true }), approver, unverified)).status, 200, "after the tick the approver may approve without a verified payment");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions WHERE payment_check = 1"), 2, "both approvals carry the tick");
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
  } finally { await proxy.dispose(); }
});

test("the queue shows price, amount reported, payment agreement and a proof of payment per row, from the ledger when it has one and from the answers otherwise", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    const viewer = deps({ database, files: bucket, viewer: ADMIN });
    const list = async (query = "", as = viewer) => (await (await listApprovals(get(`/api/approvals?${query}`), as)).json()) as { rows: Record<string, unknown>[] & { id: string }[] };
    const row = async (id: string, query = "") => (await list(query)).rows.find(item => item.id === id) as Record<string, unknown>;

    const split = await register(database, bucket, "split@example.com");
    assert.deepEqual(await row(split), {
      id: split, playerName: "Test Player", playerEmail: "split@example.com", program: "Single Window", submittedAt: "2026-10-22T10:00:00.000Z", status: "pending_review", repeatCount: 0,
      currency: "USD", totalPrice: "1200.00", amountReported: "600.00", paymentPlan: "split", receipt: { type: "image/png", size: 1024 },
    });
    const first = await row(split) as { totalPrice: string; amountReported: string; currency: string };
    assert.deepEqual([formatMoney(first.totalPrice, first.currency), formatMoney(first.amountReported, first.currency)], ["$1,200.00", "$600.00"], "shown like the rest of the portal");

    // A payment added later counts as reported (the review page shows the same figure), and verifying it changes nothing in the reported amount.
    assert.equal((await addPayment(payRequest(`/api/closers/players/${split}/payments`, { amount: "100", paidOn: "2026-10-22", note: "", currency: "USD" }), paymentsAs(database, ADMIN), split)).status, 200);
    assert.equal((await row(split) as { amountReported: string }).amountReported, "700.00");
    const detail = await paymentsOf(database, ADMIN, split);
    await verifyPayment(payRequest("/x"), paymentsAs(database, ADMIN), split, detail.entries[0].entryId);
    assert.equal((await row(split) as { amountReported: string }).amountReported, "700.00");
    assert.equal(detail.summary.priceMinor, 120000);

    const plain = await register(database, bucket, "plain@example.com", { currency: "", totalPrice: "", amountPaid: "", paymentPlan: "" });
    const bare = await row(plain) as Record<string, unknown>;
    assert.deepEqual([bare.totalPrice, bare.amountReported, bare.paymentPlan], ["", "", ""], "no price and no plan: the columns stay empty");

    // No ledger lines (a submission stored before plan 0037): the answers as typed. A seeded row has no receipt either.
    await seed(database, bucket, { id: "legacy", email: "legacy@example.com", payment: { currency: "EUR", totalPrice: "900", amountPaid: "300", paymentPlan: "custom" } });
    const legacy = await row("legacy") as Record<string, unknown>;
    assert.deepEqual([legacy.currency, legacy.totalPrice, legacy.amountReported, legacy.paymentPlan, legacy.receipt], ["EUR", "900", "300", "custom", null]);

    // A submission replaced by a correction had its ledger lines reversed (they moved to the new one): it falls back to what was typed, the new one has the ledger.
    const sentBack = await register(database, bucket, "fix@example.com", { totalPrice: "800", amountPaid: "200" });
    await database.prepare("UPDATE onboarding_submissions SET status='changes_requested' WHERE id=?").bind(sentBack).run();
    await database.prepare("UPDATE onboarding_submissions SET submitted_by_user_id='closer-9' WHERE id=?").bind(sentBack).run();
    const corrected = await register(database, bucket, "fix@example.com", { totalPrice: "800", amountPaid: "250" }, sentBack);
    const old = await row(sentBack, "view=changes_requested") as Record<string, unknown>, fresh = await row(corrected) as Record<string, unknown>;
    assert.deepEqual([old.totalPrice, old.amountReported, fresh.totalPrice, fresh.amountReported], ["800", "200", "800.00", "250.00"]);

    // The list never carries the stored file name or key.
    assert.doesNotMatch(JSON.stringify(await list()), /submissions\/|\.png|0123456789abcdef|receipt\.png/);
    assert.equal(approvalStatusLabel("pending_review"), "Pending Approval");
    assert.equal(approvalStatusLabel("changes_requested"), "Changes requested");
  } finally { await proxy.dispose(); }
});

test("the proof of payment is for admins and the closer who onboarded it: staff, an unfinished account and a closer on the default password cannot list the queue or open a receipt", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "pf", receipt: true });
    const rows = async (viewer: ApprovalViewer) => ((await (await listApprovals(get("/api/approvals"), deps({ database, files: bucket, viewer }))).json()) as { rows: { receipt: unknown }[] }).rows;
    assert.deepEqual((await rows(ADMIN)).map(item => item.receipt), [{ type: "image/png", size: 2048 }], "a plain admin sees it");
    assert.deepEqual((await rows(APPROVER)).map(item => item.receipt), [{ type: "image/png", size: 2048 }], "and so does the approver");
    for (const viewer of [STAFF, NO_HUB, { ...CLOSER, mustChangePassword: true }, { ...ADMIN, mustChangePassword: true }]) {
      const response = await listApprovals(get("/api/approvals"), deps({ database, files: bucket, viewer }));
      assert.equal(response.status, 403, `${viewer.role} (${viewer.id}) is refused the queue`);
      assert.doesNotMatch(await response.text(), /receipt|image\/png/);
      assert.equal((await getReceipt(get("/api/approvals/pf/receipt"), deps({ database, files: bucket, viewer }), "pf")).status, 403, "and the receipt");
    }
  } finally { await proxy.dispose(); }
});

test("after an admin edits the price, approval still sends no price to GHL, the answers keep what the closer entered, and the review page shows both prices", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    const id = await register(database, bucket, "edit@example.com", { totalPrice: "1200", amountPaid: "600", paymentPlan: "full" });
    const edited = await editPrice(payRequest(`/api/closers/players/${id}/payments/price`, { amount: "1500", reason: "The program was upgraded" }), paymentsAs(database, ADMIN), id);
    assert.equal(edited.status, 200);
    const review = await (await getApproval(get(`/api/approvals/${id}`), deps({ database, files: bucket, viewer: ADMIN }), id)).json() as { answers: OnboardingAnswers; groups: { title: string; rows: { label: string; value: string }[] }[] };
    assert.equal(review.answers.totalPrice, "1200", "the closer's answers are not rewritten");
    assert.deepEqual(review.groups.find(group => group.title === "Payment details")!.rows.filter(row => row.label.startsWith("Total program price")).map(row => [row.label, row.value]),
      [["Total program price (as entered)", "$1,200.00"], ["Total program price (current)", "$1,500.00"]]);
    assert.equal((await database.prepare("SELECT answers_json FROM onboarding_submissions WHERE id=?").bind(id).first<{ answers_json: string }>())!.answers_json.includes('"totalPrice":"1200"'), true);
    const queue = await (await listApprovals(get("/api/approvals?view=pending_review"), deps({ database, files: bucket, viewer: ADMIN }))).json() as { rows: { id: string; totalPrice: string }[] };
    assert.equal(queue.rows.find(row => row.id === id)!.totalPrice, "1500.00");

    // The GHL write is built from the answers and carries names, phone and the tag only: the price, edited or not, is never in it.
    const ghl = mockGhl();
    assert.equal((await decideApproval(decide(id, { decision: "approve", version: 1 }), deps({ database, files: bucket, ghl }), id)).status, 200);
    assert.deepEqual(writes(ghl.calls), [CREATE, TAG]);
    assert.doesNotMatch(JSON.stringify(ghl.calls), /1500|1,500|1200|price/i);
    const after = await paymentsOf(database, ADMIN, id);
    assert.equal(after.summary.priceMinor, 150000); assert.equal(after.can.editPrice, false, "after approval the price is fixed");
    assert.equal((await editPrice(payRequest(`/api/closers/players/${id}/payments/price`, { amount: "1600", reason: "Too late" }), paymentsAs(database, ADMIN), id)).status, 409);
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
  } finally { await proxy.dispose(); }
});

/* ---------- A closer's read-only view (plan 0053) ---------- */

type ClosersList = { rows: { id: string; playerName: string; status: string; repeatCount: number; receipt: unknown; canResubmit?: boolean }[]; total: number; counts: Record<string, number>; approvers?: unknown; approverConfigured?: unknown };

/** Two closers and an admin each with submissions: closer-9 has pending, approved, changes requested (one replaced by a corrected form) and rejected rows; closer-8 has rows of the same shape and one for the same player email. */
async function seedScope(database: D1Database, bucket: R2Bucket) {
  await seedAccount(database, APPROVER);
  await seed(database, bucket, { id: "own-pending", by: CLOSER.id, first: "Olive", last: "Own", email: "shared@example.com", receipt: true, submitted: "2026-10-21T09:00:00.000Z" });
  await seed(database, bucket, { id: "own-approved", by: CLOSER.id, first: "Abe", last: "Own", status: "approved", version: 2, decidedBy: APPROVER.id, ghl: "c-1", submitted: "2026-10-19T09:00:00.000Z" });
  await seed(database, bucket, { id: "own-changes", by: CLOSER.id, first: "Cleo", last: "Own", status: "changes_requested", version: 2, decidedBy: APPROVER.id, submitted: "2026-10-18T09:00:00.000Z" });
  await seed(database, bucket, { id: "own-replaced", by: CLOSER.id, first: "Rex", last: "Own", status: "changes_requested", version: 2, decidedBy: APPROVER.id, submitted: "2026-10-17T09:00:00.000Z" });
  await seed(database, bucket, { id: "own-fixed", by: CLOSER.id, first: "Rex", last: "Own", email: "own-replaced@example.com", from: "own-replaced", submitted: "2026-10-22T09:00:00.000Z" });
  await seed(database, bucket, { id: "own-rejected", by: CLOSER.id, first: "Rita", last: "Own", status: "rejected", version: 2, decidedBy: APPROVER.id, submitted: "2026-10-16T09:00:00.000Z" });
  await seed(database, bucket, { id: "other-pending", by: CLOSER_B.id, first: "Otto", last: "Other", email: "shared@example.com", receipt: true, program: "Secret Program", submitted: "2026-10-23T09:00:00.000Z" });
  await seed(database, bucket, { id: "other-changes", by: CLOSER_B.id, first: "Cora", last: "Other", status: "changes_requested", version: 2, decidedBy: APPROVER.id, submitted: "2026-10-15T09:00:00.000Z" });
  await seed(database, bucket, { id: "public-form", first: "Pia", last: "Public", submitted: "2026-10-14T09:00:00.000Z" });
  await database.prepare("INSERT INTO onboarding_decisions(id,submission_id,decision,from_status,reason,actor_user_id,decided_at) VALUES ('d1','own-changes','changes_requested','pending_review','Add a clearer receipt.',?,'2026-10-19T10:00:00.000Z')").bind(APPROVER.id).run();
}

test("a closer's queue holds only their own submissions: rows, total, tab counts, search, paging and the repeat count; no approver is sent; admins see everything as before", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seedScope(database, bucket);
    const as = (viewer: ApprovalViewer) => deps({ database, files: bucket, viewer });
    const list = async (query: string, viewer: ApprovalViewer = CLOSER) => { const response = await listApprovals(get(`/api/approvals?${query}`), as(viewer)); assert.equal(response.status, 200); return await response.json() as ClosersList; };

    const pending = await list("view=pending_review");
    assert.deepEqual(pending.rows.map(row => row.id), ["own-fixed", "own-pending"], "newest first, theirs only");
    assert.equal(pending.total, 2);
    assert.deepEqual(pending.counts, { pending_review: 2, awaiting_payment: 0, approved: 1, changes_requested: 2, rejected: 1, payments_to_check: 0 }, "the tab counts are theirs, not the whole queue's");
    assert.ok(!("approvers" in pending) && !("approverConfigured" in pending), "no approver names or list are sent to a closer");
    assert.doesNotMatch(JSON.stringify(pending), /Jaden|Approver|Other|Secret Program/, "nothing of the other closer or of the approver");
    assert.equal(pending.rows.find(row => row.id === "own-pending")!.repeatCount, 0, "another closer's submission of the same email is not revealed as a repeat");
    assert.deepEqual(pending.rows.find(row => row.id === "own-pending")!.receipt, { type: "image/png", size: 2048 }, "their own receipt is listed");
    for (const [view, ids] of [["approved", ["own-approved"]], ["changes_requested", ["own-changes", "own-replaced"]], ["rejected", ["own-rejected"]]] as const) {
      assert.deepEqual((await list(`view=${view}`)).rows.map(row => row.id), ids, view);
    }
    const sentBack = await list("view=changes_requested");
    assert.deepEqual(sentBack.rows.map(row => [row.id, row.canResubmit]), [["own-changes", true], ["own-replaced", false]], "Edit and resubmit only on a sent-back row that has not been replaced");
    assert.equal((await list("view=approved")).rows[0].canResubmit, false, "and never on another status");

    assert.equal((await list("view=pending_review&q=otto")).total, 0, "search cannot find another closer's player by name");
    assert.equal((await list("view=pending_review&q=secret")).total, 0, "or by program");
    assert.equal((await list("view=pending_review&q=other-pending")).total, 0, "or by email");
    assert.deepEqual((await list("view=pending_review&q=shared%40example")).rows.map(row => row.id), ["own-pending"], "a shared email finds only their row");
    assert.deepEqual((await list("view=pending_review&q=olive")).rows.map(row => row.id), ["own-pending"], "search works inside the scope");
    const paged = await list("view=pending_review&pageSize=1&page=2");
    assert.deepEqual([paged.rows.map(row => row.id), paged.total], [["own-pending"], 2], "paging works inside the scope");

    // The other closer sees theirs; a closer with no submissions sees none, with zero counts.
    assert.deepEqual((await list("view=pending_review", CLOSER_B)).rows.map(row => row.id), ["other-pending"]);
    assert.deepEqual((await list("view=pending_review", { ...CLOSER, id: "closer-new" })).counts, { pending_review: 0, awaiting_payment: 0, approved: 0, changes_requested: 0, rejected: 0, payments_to_check: 0 });

    // Admins, the approver included, are unchanged: every submission, the whole counts, the approver list, no per-row flag.
    for (const viewer of [ADMIN, APPROVER]) {
      const all = await list("view=pending_review", viewer);
      assert.deepEqual(all.rows.map(row => row.id), ["other-pending", "own-fixed", "own-pending", "public-form"], "all of them, newest first");
      assert.equal(all.total, 4);
      assert.deepEqual(all.counts, { pending_review: 4, awaiting_payment: 0, approved: 1, changes_requested: 3, rejected: 1, payments_to_check: 0 });
      assert.deepEqual(all.approvers, [{ name: "Jaden Approver", ready: true }], "admins still get the approvers");
      assert.equal(all.approverConfigured, true);
      assert.ok(all.rows.every(row => !("canResubmit" in row)), "the flag is for closers only");
      assert.equal(all.rows.find(row => row.id === "own-pending")!.repeatCount, 1, "the admin sees the repeat across closers");
    }
  } finally { await proxy.dispose(); }
});

test("a closer's review page and receipt: their own only, another closer's id answers 404 like a missing one, read only, no approver names", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seedScope(database, bucket);
    const as = (viewer: ApprovalViewer, ghl = mockGhl()) => deps({ database, files: bucket, viewer, ghl });
    type Review = { id: string; readOnly: boolean; canDecide: boolean; canViewReceipt: boolean; receipt: { name: string } | null; hasReceipt: boolean; approvers?: unknown; approverConfigured?: unknown; reviewer: string | null;
      repeats: { id: string }[]; decisions: { actorName: string; reason: string | null }[]; submittedBy: { name: string } | null; groups: unknown[] };
    const review = async (id: string, viewer: ApprovalViewer = CLOSER) => (await getApproval(get(`/api/approvals/${id}`), as(viewer), id)).json() as Promise<Review>;

    const own = await review("own-pending");
    assert.deepEqual([own.readOnly, own.canDecide, own.canViewReceipt, own.hasReceipt, own.receipt?.name], [true, false, true, true, "Slip (Ünïcode).png"]);
    assert.ok(!("approvers" in own) && !("approverConfigured" in own), "no approver list");
    assert.equal(own.submittedBy?.name, "closer-9@example.com", "the closer is shown as the submitter");
    assert.ok(own.groups.length > 0, "the application is shown in full");
    assert.deepEqual(own.repeats, [], "another closer's submission of the same email is not listed as a repeat");
    assert.doesNotMatch(JSON.stringify(own), /submissions\/|0123456789abcdef/, "no storage key");

    const sentBack = await review("own-changes");
    assert.deepEqual(sentBack.decisions.map(item => [item.reason, item.actorName]), [["Add a clearer receipt.", "Approver"]], "the reason is shown, the approver's name is not");
    assert.equal(sentBack.reviewer, null);
    assert.doesNotMatch(JSON.stringify(sentBack), /Jaden/);
    const adminView = await review("own-changes", ADMIN);
    assert.deepEqual([adminView.readOnly, adminView.decisions[0].actorName, adminView.approvers], [false, "Jaden Approver", [{ name: "Jaden Approver", ready: true }]], "admins still see who decided");

    // Another closer's submission, the public form's and a missing one all answer the same 404.
    const missing = await getApproval(get("/api/approvals/nope"), as(CLOSER), "nope");
    for (const id of ["other-pending", "other-changes", "public-form"]) {
      const response = await getApproval(get(`/api/approvals/${id}`), as(CLOSER), id);
      assert.equal(response.status, 404, `detail ${id}`);
      assert.deepEqual(await response.json(), await missing.clone().json());
      assert.equal((await getReceipt(get(`/api/approvals/${id}/receipt`), as(CLOSER), id)).status, 404, `receipt ${id}`);
    }
    assert.equal(missing.status, 404);

    // Their own receipt streams, with the same private headers; an admin can still open anyone's.
    const receipt = await getReceipt(get("/api/approvals/own-pending/receipt"), as(CLOSER), "own-pending");
    assert.equal(receipt.status, 200);
    assert.deepEqual([receipt.headers.get("content-type"), receipt.headers.get("cache-control")], ["image/png", "private, no-store"]);
    assert.equal((await receipt.arrayBuffer()).byteLength, 2048);
    assert.equal((await getReceipt(get("/api/approvals/other-pending/receipt"), as(ADMIN), "other-pending")).status, 200);
    assert.equal((await getReceipt(get("/api/approvals/own-approved/receipt"), as(CLOSER), "own-approved")).status, 404, "their own submission without a receipt");
    assert.equal((await getReceipt(get("/api/approvals/own-pending/receipt", { "sec-fetch-site": "cross-site" }), as(CLOSER), "own-pending")).status, 403, "cross-site read");
    assert.equal((await getReceipt(get("/api/approvals/own-pending/receipt"), as({ ...CLOSER, mustChangePassword: true }), "own-pending")).status, 403, "default password");
    assert.equal((await getReceipt(get("/api/approvals/own-pending/receipt"), as({ ...CLOSER, status: "disabled" }), "own-pending")).status, 401);
  } finally { await proxy.dispose(); }
});

test("a closer cannot decide, verify or edit a price from the review page: the decision, verify, price and schedule-approval routes answer 403 and change nothing", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    const id = await register(database, bucket, "ro@example.com");
    const other = await register(database, bucket, "ro-other@example.com");
    await database.prepare("UPDATE onboarding_submissions SET submitted_by_user_id = 'closer-8' WHERE id = ?").bind(other).run();
    const ghl = mockGhl();
    const closer = paymentsAs(database, CLOSER), before = await paymentsOf(database, ADMIN, id);
    const entry = before.entries.find(item => item.kind === "payment")!.entryId;
    // The review page reads the figures (allowed for their own, 404 for another's) ...
    assert.equal((await listPayments(get(`/api/closers/players/${id}/payments`), closer, id)).status, 200);
    assert.equal((await listPayments(get(`/api/closers/players/${other}/payments`), closer, other)).status, 404);
    const own = await paymentsOf(database, CLOSER, id);
    assert.deepEqual([own.can.editPrice, own.can.approve, own.entries.some(row => row.canVerify)], [false, false, false], "the card is told to offer none of the admin actions");
    // ... and every admin-only write is refused, before the id is looked up.
    assert.equal((await verifyPayment(payRequest("/x"), closer, id, entry)).status, 403, "verify");
    assert.equal((await editPrice(payRequest("/x", { amount: "1500", reason: "Upgraded" }), closer, id)).status, 403, "edit price");
    assert.equal((await approvePaymentSchedule(payRequest("/x", { version: 1 }), closer, id)).status, 403, "approve schedule");
    assert.equal((await decideApproval(decide(id, { decision: "approve", version: 1 }), deps({ database, files: bucket, viewer: CLOSER, ghl }), id)).status, 403, "decision");
    assert.equal(ghl.calls.length, 0);
    const after = await paymentsOf(database, ADMIN, id);
    assert.deepEqual([after.summary, after.entries.length], [before.summary, before.entries.length], "the ledger is untouched");
    assert.equal(await count(database, "SELECT COUNT(*) n FROM onboarding_decisions"), 0);
    assert.deepEqual((await database.prepare(LEDGER_CHECK_SQL).all()).results, []);
  } finally { await proxy.dispose(); }
});

test("the approval detail carries the player's CV and video statuses for the progress stepper (null without a contact)", async () => {
  const { proxy, database, files: bucket } = await openPortalDb(); resetFieldCache();
  try {
    await seed(database, bucket, { id: "jr1", status: "approved", ghl: "c-jr" });
    await seed(database, bucket, { id: "jr2", email: "jr2@example.com" });
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES ('c-jr','p','P','own','for_review','t','t')").run();
    const read = async (id: string) => await (await getApproval(get(`/api/approvals/${id}`), deps({ database, files: bucket, viewer: ADMIN }), id)).json() as { cvStatus: string | null; videoStatus: string | null };
    const linked = await read("jr1");
    assert.deepEqual([linked.cvStatus, linked.videoStatus], ["for_review", null]);
    const unlinked = await read("jr2");
    assert.deepEqual([unlinked.cvStatus, unlinked.videoStatus], [null, null]);
  } finally { await proxy.dispose(); }
});
