import assert from "node:assert/strict";
import test from "node:test";
import { playerNextAction, toPlayerView } from "../src/lib/player-detail";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { getOwnPlayerDetail, getOwnPlayerSteps, getPlayerDetail } from "../src/server/player-detail";
import { resolveOwnContact } from "../src/server/own-contact";
import { playerWizardSteps } from "../src/lib/player-wizard";
import { postEntries } from "../src/server/payments-ledger";
import { seedVideoSql } from "../src/server/videos";
import { openPortalDb } from "./portal-db";

/*
 * Plan 0073: a player's own record for Home, on a real local D1 with a GHL stub. The record comes from the account alone, and every staff-only value stays on the server:
 * the checks read the serialized result, because that is what reaches the browser.
 */
const fields = [{ id: "ps", name: "Program Status" }, { id: "pp", name: "Primary Position" }, { id: "pa", name: "Partner Access" }, { id: "cv", name: "CV Link" }, { id: "vd", name: "Video Link" }];
const base = { type: "customer", tags: ["pro_pathway", "shortlist_completed"], customFields: [{ id: "pp", value: "ST" }, { id: "pa", value: "Secret Club FC" }, { id: "cv", value: "https://example.test/cv" }, { id: "vd", value: "https://example.test/v" }] };
const contacts: Record<string, Record<string, unknown>> = {
  ca: { ...base, id: "ca", contactName: "Ann Able", email: "ANN@example.test" },
  cb: { ...base, id: "cb", contactName: "Bea Bright", email: "bea@example.test" },
  cg: { ...base, id: "cg", contactName: "Parent Of Cy", email: "parent@example.test" },
  lead: { ...base, id: "lead", type: "lead", contactName: "Not A Player", email: "lee@example.test" },
  paused: { ...base, id: "paused", contactName: "Pat Paused", email: "pat@example.test", customFields: [...base.customFields, { id: "ps", value: "Pause" }] },
  shared: { ...base, id: "shared", contactName: "Sib One", email: "sib@example.test" },
};
function ghl() {
  const calls: string[] = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${input}`);
    if (String(input).includes("/locations/")) return Response.json({ customFields: fields });
    const contact = contacts[decodeURIComponent(String(input).split("/contacts/")[1])];
    return contact ? Response.json({ contact }) : new Response("no", { status: 400 });
  }) as unknown as typeof fetch;
  return { calls, config: { token: "t", locationId: "l", contactType: "customer", fetchImpl } as GhlConfig };
}
async function seed(database: D1Database) {
  const person = (id: string, name: string, email: string, role = "player") => database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES (?,?,?,?,'active',1,0)").bind(id, name, email, role).run();
  await person("closer-1", "Jaden L.", "jaden.closer@example.test", "closer");
  await person("closer-2", "mail.only@example.test", "mail.only@example.test", "closer");
  await person("a", "Ann", "ann@example.test"); await person("b", "Bea", "bea@example.test"); await person("cy", "Cy", "cy@example.test");
  await person("lee", "Lee", "lee@example.test"); await person("none", "Nia", "nia@example.test"); await person("pat", "Pat", "pat@example.test");
  await person("sib1", "Sib One", "sib@example.test"); await person("sib2", "Sib Two", "sib2@example.test");
  const submit = (id: string, at: string, contact: string | null, account: string | null, closer = "closer-1") => database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
    VALUES (?,?,?,?,'x@example.test',?,'{}','[]','approved',?,'submitter.secret@example.test',?)`).bind(id, at, at, at, contact, closer, account).run();
  await submit("s-a", "2026-09-01T10:00:00.000Z", "ca", "a");
  await submit("s-b", "2026-09-01T10:00:00.000Z", "cb", "b");
  await submit("s-cy", "2026-09-01T10:00:00.000Z", "cg", "cy");
  await submit("s-lee", "2026-09-01T10:00:00.000Z", "lead", "lee");
  await submit("s-pat", "2026-09-01T10:00:00.000Z", "paused", "pat", "closer-2");
  await submit("s-sib1", "2026-09-01T10:00:00.000Z", "shared", "sib1");
  await submit("s-sib2", "2026-09-05T10:00:00.000Z", "shared", "sib2");
  await database.prepare("INSERT INTO player_pause(id,contact_id,reason,started_at,actor_user_id) VALUES ('x1','paused','Private medical reason','2026-09-05T10:00:00.000Z','closer-1')").run();
  // Plan 0083: the Home badge is the D1 status; ca has no row, so it is not in a list.
  await database.prepare("INSERT INTO player_contacts(contact_id,status,added_by,created_at,updated_at) VALUES ('paused','paused','apply-1','t','t')").run();
  const common = { submissionId: "s-a", currency: "USD", actorUserId: "closer-1", ghlContactId: "ca" };
  await postEntries(database, [{ ...common, entryId: "price", type: "price", amountMinor: 120000, at: "2026-09-01T10:00:00.000Z" }]);
}
const account = (id: string, email: string) => ({ id, email, name: id });

test("two accounts each see only their own record, whatever else exists; only GHL reads", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl();
    const a = await getOwnPlayerDetail(stub.config, database, account("a", "ann@example.test")), b = await getOwnPlayerDetail(stub.config, database, account("b", "bea@example.test"));
    assert.ok(a.status === "ready" && b.status === "ready");
    assert.equal(a.detail.player.name, "Ann Able", "the contact's email is matched ignoring case");
    assert.equal(b.detail.player.name, "Bea Bright");
    assert.equal(a.detail.payment?.label, "Awaiting payment", "their own ledger");
    assert.equal(b.detail.payment, null, "not the other player's");
    assert.ok(!JSON.stringify(a.detail).includes("Bea") && !JSON.stringify(b.detail).includes("Ann"));
    assert.ok(stub.calls.every(call => call.startsWith("GET ")), "no GHL write");
  } finally { await proxy.dispose(); }
});

test("no record without a linked, right-type contact whose email is the account's: not_linked, not_ready, mismatch, and no contact data in the answer", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl();
    assert.deepEqual(await getOwnPlayerDetail(stub.config, database, account("none", "nia@example.test")), { status: "not_linked" });
    assert.deepEqual(await getOwnPlayerDetail(stub.config, database, account("lee", "lee@example.test")), { status: "not_ready" }, "a contact of another type");
    assert.deepEqual(await getOwnPlayerDetail(stub.config, database, account("cy", "cy@example.test")), { status: "mismatch" }, "a contact matched through the guardian's email");
    await database.prepare("UPDATE onboarding_submissions SET ghl_contact_id='skipped-1' WHERE id='s-b'").run();
    assert.deepEqual(await getOwnPlayerDetail(stub.config, database, account("b", "bea@example.test")), { status: "not_ready" }, "a staging contact whose registration is not for the account's email");
  } finally { await proxy.dispose(); }
});

test("a sibling's registration on the same contact stays out of the result", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const own = await getOwnPlayerDetail(ghl().config, database, account("sib1", "sib@example.test"));
    assert.ok(own.status === "ready");
    assert.deepEqual(own.detail.activity.map(event => event.id), ["submitted-s-sib1"]);
    const admin = await getPlayerDetail(ghl().config, database, "shared");
    assert.deepEqual(admin?.activity.map(event => event.id), ["submitted-s-sib2", "submitted-s-sib1"], "the admin page still shows both");
  } finally { await proxy.dispose(); }
});

test("the serialized record has no pause reason, partner name, raw Program Status or submitter email; a plain Paused event and the Paused list stay", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const own = await getOwnPlayerDetail(ghl().config, database, account("pat", "pat@example.test"));
    assert.ok(own.status === "ready");
    const text = JSON.stringify(own.detail);
    for (const secret of ["Private medical", "Secret Club", "submitter.secret", "mail.only", '"Pause"']) assert.ok(!text.includes(secret), secret);
    assert.deepEqual(own.detail.activity.map(event => event.title), ["Paused", "Registration submitted"]);
    assert.equal(own.detail.player.list, "paused");
    assert.deepEqual([own.detail.pause, own.detail.submission, own.detail.guardian, own.detail.closer, own.detail.player.partners, own.detail.player.programStatus], [null, null, null, null, [], ""], "a submitter whose name is an email is Not recorded");
    const named = await getOwnPlayerDetail(ghl().config, database, account("a", "ann@example.test"));
    assert.ok(named.status === "ready");
    assert.deepEqual(named.detail.closer, { name: "Jaden L." }, "a real name stays");
    assert.equal(named.detail.player.list, null, "plan 0083: no player_contacts row, so no badge on Home");
    assert.ok(!JSON.stringify(named.detail).includes("/approvals"));
    assert.equal((await getPlayerDetail(ghl().config, database, "paused"))?.pause?.reason, "Private medical reason", "the admin page keeps it");
  } finally { await proxy.dispose(); }
});

test("the player's Highlight video link comes from D1 only once the video is done, on both pages, and GHL is only read (plan 0076)", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl(), own = async () => { const seen = await getOwnPlayerDetail(stub.config, database, account("a", "ann@example.test")); assert.ok(seen.status === "ready"); return seen.detail; };
    assert.equal((await own()).doneVideoUrl, "", "no video yet");
    for (const status of ["final_review", "player_review", "revision"] as const) {
      await database.exec(seedVideoSql({ statuses: [status], contactId: "ca", editorId: "a", suffix: status }).replaceAll("\n", " "));
      const detail = await own();
      assert.equal(detail.doneVideoUrl, "", status);
      assert.ok(!JSON.stringify(detail).includes("/seed/final"), `${status}: the link does not reach the player's page`);
      await database.prepare("DELETE FROM player_videos").run();
    }
    await database.exec(seedVideoSql({ statuses: ["done"], contactId: "ca", editorId: "a", suffix: "d" }).replaceAll("\n", " "));
    assert.equal((await own()).doneVideoUrl, "https://example.com/seed/final.mp4");
    assert.equal((await own()).player.videoUrl, "https://example.test/v", "GHL's link is left as it is, so the row keeps it first");
    assert.equal((await getPlayerDetail(stub.config, database, "ca"))?.doneVideoUrl, "https://example.com/seed/final.mp4", "the staff page has it too");
    await database.prepare("DELETE FROM player_video_files").run();
    assert.equal((await own()).doneVideoUrl, "", "done with no final link");
    assert.ok(stub.calls.every(call => call.startsWith("GET ")), "no GHL write");
  } finally { await proxy.dispose(); }
});

test("the wizard's journey (issue #143): the newest payment link's state, and Pay now only while that link can be used; no link read unless awaiting payment", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl(), journey = async () => { const seen = await getOwnPlayerDetail(stub.config, database, account("a", "ann@example.test")); assert.ok(seen.status === "ready"); return seen.detail.journey; };
    const future = "2099-01-01T00:00:00.000Z", past = "2020-01-01T00:00:00.000Z";
    const link = (fields: { sent?: string | null; expires?: string; revoked?: string | null }) => database.prepare(`INSERT INTO payment_links(id,submission_id,token_hash,payment_url,created_by_user_id,created_at,expires_at,sent_at,revoked_at)
      VALUES ('l1','s-a','h1','https://pay.example.test/x','closer-1','2026-09-02T10:00:00.000Z',?,?,?)`).bind(fields.expires ?? future, fields.sent === undefined ? "2026-09-02T10:00:00.000Z" : fields.sent, fields.revoked ?? null).run();
    const clear = () => database.prepare("DELETE FROM payment_links").run();
    await link({});
    assert.deepEqual(await journey(), { onboarding: "approved", receipt: false, video: null, payNowUrl: null, linkState: null }, "not awaiting payment: no link is read");
    await database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = 's-a'").run();
    assert.deepEqual(await journey(), { onboarding: "awaiting_payment", receipt: false, video: null, payNowUrl: "https://pay.example.test/x", linkState: "sent" }, "sent and open: Pay now");
    await clear(); await link({ expires: past });
    assert.deepEqual(await journey(), { onboarding: "awaiting_payment", receipt: false, video: null, payNowUrl: null, linkState: "expired" });
    await clear(); await link({ revoked: "2026-09-03T10:00:00.000Z" });
    assert.deepEqual(await journey(), { onboarding: "awaiting_payment", receipt: false, video: null, payNowUrl: null, linkState: "revoked" });
    await clear(); await link({ sent: null });
    assert.equal((await journey())?.linkState, "unsent", "made but not sent yet");
    await clear();
    assert.deepEqual(await journey(), { onboarding: "awaiting_payment", receipt: false, video: null, payNowUrl: null, linkState: null }, "no link made yet");
  } finally { await proxy.dispose(); }
});

test("the wizard's journey: receipt is true only when the registration's files_json holds a file (a fully paid registration can reach review without one)", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl(), journey = async () => { const seen = await getOwnPlayerDetail(stub.config, database, account("a", "ann@example.test")); assert.ok(seen.status === "ready"); return seen.detail.journey; };
    await database.prepare("UPDATE onboarding_submissions SET status = 'pending_review', files_json = '[]' WHERE id = 's-a'").run();
    assert.deepEqual(await journey(), { onboarding: "pending_review", receipt: false, video: null, payNowUrl: null, linkState: null }, "files_json '[]': no receipt");
    await database.prepare(`UPDATE onboarding_submissions SET files_json = '[{"key":"receipts/s-a/r1","name":"receipt.pdf","size":2048,"type":"application/pdf"}]' WHERE id = 's-a'`).run();
    assert.equal((await journey())?.receipt, true, "one stored receipt");
  } finally { await proxy.dispose(); }
});

test("Next Action in player words: payment owed, then the CV (plan 0075), then a missing video (plan 0076), else nothing; never a link to a staff page", () => {
  const player = { cvUrl: "https://example.test/cv", videoUrl: "https://example.test/v" };
  const cases = [
    [playerNextAction({ status: "approved", payment: "Deposit paid", player }), "Payment outstanding", "Contact the FUTXPERFORM team if you have questions."],
    [playerNextAction({ status: "approved", payment: "Awaiting payment", player: { cvUrl: "", videoUrl: "" } }), "Payment outstanding", "Contact the FUTXPERFORM team if you have questions."],
    [playerNextAction({ status: "approved", payment: "Paid in full", player: { ...player, cvUrl: "" } }), "Add your CV", "Fill in the FUTXPERFORM CV form."],
    [playerNextAction({ status: null, payment: "No payment record", player: { cvUrl: "", videoUrl: "" } }), "Add your CV", "Fill in the FUTXPERFORM CV form."],
    [playerNextAction({ status: "approved", payment: "Paid in full", player: { ...player, videoUrl: "" } }), "Highlight video missing", "Send your footage in the Video highlights step."],
    [playerNextAction({ status: "approved", payment: "Paid in full", player: { ...player, videoUrl: "" }, videoStarted: true }), "No pending action", "Nothing is needed from you right now."],
    [playerNextAction({ status: "approved", payment: "Paid in full", player: { cvUrl: "", videoUrl: "" }, videoStarted: true }), "Add your CV", "Fill in the FUTXPERFORM CV form."],
    [playerNextAction({ status: "approved", payment: "Paid in full", player }), "No pending action", "Nothing is needed from you right now."],
  ] as const;
  // Plan 0091: CV items open CV Upload; a missing video opens Video Highlights.
  const toAssets = { label: "Open CV upload", href: "/player/home?step=cv" }, toVideo = { label: "Open Video highlights", href: "/player/home?step=video" };
  for (const [action, title, description] of cases) { assert.equal(action.title, title); assert.equal(action.description, description); assert.deepEqual(action.action, title === "Add your CV" ? toAssets : title === "Highlight video missing" ? toVideo : undefined); assert.ok(!action.action?.href || action.action.href.startsWith("/player/home?step="), "only the wizard, never a staff page"); }
  const withCv = (status: "own_check" | "own_failed" | "form_sent" | "for_review" | "ready_for_player" | "revision_requested" | "approved") => playerNextAction({ status: "approved", payment: "Paid in full", player, cv: { status } });
  for (const [status, title, button] of [["ready_for_player", "Review your CV", true], ["own_failed", "Your CV needs a change", true], ["form_sent", "Complete your CV form", true], ["own_check", "Your CV is with the team", false], ["for_review", "Your CV is with the team", false], ["revision_requested", "Your CV is with the team", false], ["approved", "No pending action", false]] as const) {
    assert.equal(withCv(status).title, title, status); assert.deepEqual(withCv(status).action, button ? toAssets : undefined, status);
  }
  // Issue #654: a change the team asked for is the player's to answer in Messages (before a missing video); one the player asked for stays "with the team".
  const asked = playerNextAction({ status: "approved", payment: "Paid in full", player, cv: { status: "revision_requested", revisionBy: "admin" } });
  assert.deepEqual([asked.title, asked.action], ["Reply to the team about your CV", { label: "Open Messages", href: "/player/messages/team" }]);
  assert.equal(playerNextAction({ status: "approved", payment: "Paid in full", player: { ...player, videoUrl: "https://example.test/v" }, cv: { status: "revision_requested", revisionBy: "player" } }).title, "Your CV is with the team");
  assert.equal(playerNextAction({ status: "approved", payment: "Paid in full", player: { ...player, cvUrl: "" }, cv: { status: "approved" } }).title, "No pending action", "an approved CV is not missing");
  // Plans 0075 and 0076 together: the video has no CV gate, so a CV with the team does not say "nothing is needed" while footage is. What the CV asks of the player still comes first.
  const noVideo = (status: "own_check" | "for_review" | "form_sent" | "approved", videoStarted = false) => playerNextAction({ status: "approved", payment: "Paid in full", player: { ...player, videoUrl: "" }, cv: { status }, videoStarted }).title;
  assert.equal(noVideo("own_check"), "Highlight video missing");
  assert.equal(noVideo("for_review"), "Highlight video missing");
  assert.equal(noVideo("approved"), "Highlight video missing");
  assert.equal(noVideo("form_sent"), "Complete your CV form");
  assert.equal(noVideo("own_check", true), "Your CV is with the team");
  assert.equal(noVideo("approved", true), "No pending action");
});

test("toPlayerView takes the staff name from the account name only, so a blank name is Not recorded", () => {
  const detail = { player: { partners: ["Club"], programStatus: "Pause", cvUrl: "", videoUrl: "" }, submission: null, closer: { name: "someone@example.test" }, payment: null, pause: { reason: "r", startedAt: "2026-01-01" }, guardian: null, activity: [], nextAction: { kind: "none", title: "", description: "" } } as unknown as Parameters<typeof toPlayerView>[0]["detail"];
  const empty = { submissions: [], decisions: [], links: [], payments: [], pauses: [] };
  assert.equal(toPlayerView({ detail, activityInput: empty, staffName: null }).closer, null);
  assert.equal(toPlayerView({ detail, activityInput: empty, staffName: "  " }).closer, null);
  assert.deepEqual(toPlayerView({ detail, activityInput: empty, staffName: "Jaden L." }).closer, { name: "Jaden L." });
});

test("a player approved while GHL was read-only (skipped- contact) gets their 360 from the portal's registration; pending stays not linked; nothing of another player leaks; GHL is never asked", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl(), at = "2026-10-01T10:00:00.000Z";
    const answers = (first: string, email: string) => JSON.stringify({ firstName: first, lastName: "player", playerEmail: email, program: "Double Window", phoneCountry: "us", whatsappNational: "2025550100", respondentRole: "player" });
    const add = (id: string, contact: string | null, account: string, email: string, status: string) => database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,submitted_by_user_id,submitted_by_email,player_account_id)
      VALUES (?,?,?,?,?,?,?,'[]',?,'closer-1','submitter.secret@example.test',?)`).bind(id, at, at, at, email, contact, answers(id, email), status, account).run();
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required) VALUES ('p2','Christian','christian@example.test','player','active',1,0),('p3','Pen','pen@example.test','player','active',1,0)").run();
    await add("chris", "skipped-aaa", "p2", "Christian@example.test", "approved");
    await add("pen", null, "p3", "pen@example.test", "pending_review");
    await postEntries(database, [{ submissionId: "chris", currency: "USD", actorUserId: "closer-1", ghlContactId: "skipped-aaa", entryId: "price-c", type: "price", amountMinor: 50000, at }]);
    const own = await getOwnPlayerDetail(stub.config, database, account("p2", "christian@example.test"));
    assert.ok(own.status === "ready");
    const json = JSON.stringify(own.detail);
    assert.equal(own.detail.player.name, "Chris Player");
    assert.equal(own.detail.player.window, "Double");
    assert.equal(own.detail.player.phone, "+12025550100");
    assert.equal(own.detail.payment?.label, "Awaiting payment", "their own ledger");
    assert.ok(own.detail.activity.some(event => event.title === "Registration submitted"));
    assert.ok(!own.detail.portalOnly && !own.detail.edit && !own.detail.submission, "staff-only values stay on the server");
    for (const secret of ["submitter.secret", "Ann", "Bea", "Secret Club"]) assert.ok(!json.includes(secret), secret);
    assert.ok(!stub.calls.some(call => call.includes("skipped-")), "GHL is never asked about a skipped contact");
    assert.deepEqual(await getOwnPlayerDetail(stub.config, database, account("p3", "pen@example.test")), { status: "not_linked" }, "pending: the waiting message");
    assert.deepEqual(await getOwnPlayerDetail(stub.config, database, account("b", "bea@example.test")), { status: "ready", detail: (await getOwnPlayerDetail(stub.config, database, account("b", "bea@example.test")) as { detail: unknown }).detail });
    await database.prepare("UPDATE onboarding_submissions SET player_account_id='b' WHERE id='chris'").run();
    const other = await getOwnPlayerDetail(stub.config, database, account("b", "bea@example.test"));
    assert.ok(other.status !== "ready" || !JSON.stringify(other).includes("Chris"), "another account never gets the registration of a different email");
    await database.prepare("UPDATE onboarding_submissions SET player_account_id='p2', status='rejected' WHERE id='chris'").run();
    assert.deepEqual(await getOwnPlayerDetail(stub.config, database, account("p2", "christian@example.test")), { status: "not_ready" }, "only an approved registration");
    await database.prepare("UPDATE onboarding_submissions SET status='approved' WHERE id='chris'").run();
    const admin = await getPlayerDetail(stub.config, database, "skipped-aaa");
    assert.ok(admin?.portalOnly && admin.edit === undefined && admin.player.email === "Christian@example.test");
  } finally { await proxy.dispose(); }
});

test("the sidebar's steps (issue #143) are Home's steps: same gate and statuses, for every account state; only GHL reads", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl();
    const same = async (who: ReturnType<typeof account>, label: string) => {
      const own = await getOwnPlayerDetail(stub.config, database, who);
      assert.deepEqual(await getOwnPlayerSteps(stub.config, database, who), playerWizardSteps(own.status === "ready" ? own.detail : undefined), label);
    };
    await same(account("a", "ann@example.test"), "approved, no CV or video row: the contact's video link makes the video step done");
    assert.equal((await getOwnPlayerSteps(stub.config, database, account("a", "ann@example.test"))).find(step => step.id === "video")?.phase, "done", "the contact's video link (no video row) makes the step done, as on Home");
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('ca','a','Ann','own','own_check','cv/x.pdf','x.pdf','t','t')").run();
    await database.exec(seedVideoSql({ statuses: ["editing"], contactId: "ca", editorId: "a", suffix: "e" }).replaceAll("\n", " "));
    await same(account("a", "ann@example.test"), "approved, CV and video waiting");
    await database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = 's-a'").run();
    await same(account("a", "ann@example.test"), "awaiting payment");
    await same(account("none", "nia@example.test"), "not linked");
    await same(account("lee", "lee@example.test"), "a contact of another type");
    await same(account("cy", "cy@example.test"), "email mismatch: a profile being set up, never the contact's states");
    await same(account("sib1", "sib@example.test"), "a sibling on the same contact");
    assert.ok(stub.calls.every(call => call.startsWith("GET ")), "no GHL write");
  } finally { await proxy.dispose(); }
});

test("one resolve per request (issue #143): quiet logs nothing, and an already resolved contact gives the same record and steps with no second read", async () => {
  const { proxy, database } = await openPortalDb();
  const warn = console.warn, warned: unknown[] = [];
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl();
    console.warn = (...args: unknown[]) => { warned.push(args); };
    assert.deepEqual(await resolveOwnContact(stub.config, database, account("cy", "cy@example.test"), { quiet: true }), { status: "mismatch" });
    assert.equal(warned.length, 0, "quiet: no event");
    await resolveOwnContact(stub.config, database, account("cy", "cy@example.test"));
    assert.equal(warned.length, 1, "not quiet: the event as before");
    console.warn = warn;
    const who = account("a", "ann@example.test"), resolved = await resolveOwnContact(stub.config, database, who, { quiet: true });
    assert.deepEqual(await getOwnPlayerDetail(stub.config, database, who, resolved), await getOwnPlayerDetail(stub.config, database, who));
    assert.deepEqual(await getOwnPlayerSteps(stub.config, database, who, resolved), await getOwnPlayerSteps(stub.config, database, who));
    // Ann has no D1 contact copy here, so each resolve reads her contact from GHL: with the resolved contact, neither function reads it again.
    const contactReads = () => stub.calls.filter(call => call.endsWith("/contacts/ca")).length, start = contactReads();
    await getOwnPlayerDetail(stub.config, database, who, resolved); await getOwnPlayerSteps(stub.config, database, who, resolved);
    assert.equal(contactReads(), start, "no contact read with the resolved contact");
    await getOwnPlayerSteps(stub.config, database, who);
    assert.equal(contactReads(), start + 1, "without it, the contact is read again");
  } finally { console.warn = warn; await proxy.dispose(); }
});

test("the staff player page carries the newest registration and its link state for the progress stepper, with the CV and video", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    resetFieldCache(); await seed(database);
    const stub = ghl();
    let detail = await getPlayerDetail(stub.config, database, "ca");
    assert.deepEqual(detail?.registration, { status: "approved", linkState: null });
    await database.exec(seedVideoSql({ statuses: ["editing"], contactId: "ca", editorId: "a", suffix: "jr" }).replaceAll("\n", " "));
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES ('ca','a','Ann','own','approved','t','t')").run();
    await database.prepare("UPDATE onboarding_submissions SET status = 'awaiting_payment' WHERE id = 's-a'").run();
    await database.prepare("INSERT INTO payment_links(id,submission_id,token_hash,created_by_user_id,created_at,expires_at,sent_at) VALUES ('l1','s-a','h1','closer-1','2026-09-01T10:00:00.000Z','2099-01-01T00:00:00.000Z','2026-09-01T10:00:00.000Z')").run();
    detail = await getPlayerDetail(stub.config, database, "ca");
    assert.deepEqual(detail?.registration, { status: "awaiting_payment", linkState: "sent" });
    assert.equal(detail?.cv?.status, "approved");
    assert.equal(detail?.video?.status, "editing");
  } finally { await proxy.dispose(); }
});
