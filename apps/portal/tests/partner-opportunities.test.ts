import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PARTNER_SUBMISSION_FIELDS, partnerOpportunitySchema } from "../src/lib/partner-opportunities";
import { PartnerHome } from "../src/components/partner-home";
import { PartnerSubmissionList } from "../src/components/partner-opportunities";
import { activityPage } from "../src/server/activity-log";
import { createPartner, setPartnerCountries, setPlayerPartners, updatePartner } from "../src/server/partners";
import { partnerOpportunitiesRoute, partnerSubmissions, staffPartnerOpportunitiesRoute, staffPartnerSubmissions } from "../src/server/partner-opportunities";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/*
 * Issue #268, slice C: the partner's opportunity form (migration 0082) and the admin's Publish or Decline. A partner sees only their own submissions and their status;
 * Publish makes a normal open Opportunities log row (never the team or the offer) and alerts as an opened staff row does; Decline records the reason the partner sees.
 */
const ORIGIN = "https://portal.test", ADMIN = "admin-1", AT = "2026-11-27T10:00:00Z";
const CONTACT = "SentinelContactAna01", EMAIL = "sentinel.player@leak.test";
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const form = { country: "PT", team: "Sentinel FC", positions: ["LW", "ST"], passport: "eu", kind: "trial", levelTier: "Semi pro", offer: "EUR 2,000 a month", notes: "Arrive early January." };

async function world() {
  const opened = await openPortalDb(), { database } = opened;
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  const account = (id: string, role: string, status = "active") =>
    run("INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (?,?,?,1,?,?,0,0)", id, `Name ${id}`, `${id}@example.test`, role, status);
  for (const [id, role] of [[ADMIN, "admin"], ["partner-a", "partner"], ["partner-b", "partner"], ["recruiter", "staff"], ["creative", "staff"], ["closer-1", "closer"], ["admin-off", "admin"]] as const) await account(id, role);
  await run("UPDATE account SET status = 'disabled' WHERE id = 'admin-off'");
  await run("INSERT INTO user_hub_access(user_id, hub) VALUES ('recruiter', 'recruitment'), ('creative', 'creatives')");
  const deps = { database, now: () => Date.parse(AT) };
  const a = await createPartner(deps, ADMIN, { name: "Agency A" }), b = await createPartner(deps, ADMIN, { name: "Agency B" });
  await run("UPDATE partners SET account_id = 'partner-a' WHERE id = ?", a.id);
  await run("UPDATE partners SET account_id = 'partner-b' WHERE id = ?", b.id);
  // A covers Portugal and Spain; B has no countries (any country).
  await setPartnerCountries(deps, ADMIN, a.id, { countries: ["PT", "ES"] });
  // A player with contact values, assigned to A: none of them may reach the partner's opportunity pages or APIs.
  await run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,'active','{}',?,?,?)", CONTACT, "Ana", "Player", EMAIL, ADMIN, AT, AT);
  await setPlayerPartners(deps, ADMIN, CONTACT, { partnerIds: [a.id] });
  return { ...opened, run, deps, a, b };
}

const user = (id: string, role = "partner", extra: Record<string, unknown> = {}) => ({ id, role, status: "active", mustChangePassword: false, ...extra });
const recruiter = user("recruiter", "staff", { hubs: ["recruitment"] }), creative = user("creative", "staff", { hubs: ["creatives"] }), admin = user(ADMIN, "admin");
const post = (path: string, body: unknown, method = "POST", headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${path}`, { method, headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin", ...headers }, body: JSON.stringify(body) });
const get = (path: string) => new Request(`${ORIGIN}${path}`, { headers: { "sec-fetch-site": "same-origin" } });
const submit = (deps: { database: D1Database }, accountId: string, body: unknown = form) => partnerOpportunitiesRoute(post("/api/partner/opportunities", body), deps, user(accountId));
const decide = (deps: { database: D1Database; onOpened?: (id: string) => Promise<unknown> }, actor: ReturnType<typeof user>, id: string, body: unknown) =>
  staffPartnerOpportunitiesRoute(post(`/api/partner-opportunities/${id}`, body, "PATCH"), deps, actor, id);
const opportunityBody = { country: "PT", levelTier: "Semi pro", positions: ["LW", "ST"], kind: "trial", opportunityOn: "2026-11-27", passport: "eu", division: null, ageMin: null, ageMax: null, timing: null };

test("the form's country list: the partner's countries when set, otherwise any country; the same lists as the Opportunities log", () => {
  assert.equal(partnerOpportunitySchema(["PT", "ES"]).safeParse(form).success, true);
  assert.equal(partnerOpportunitySchema(["PT", "ES"]).safeParse({ ...form, country: "FR" }).error?.issues[0]?.message, "Choose one of your countries.");
  assert.equal(partnerOpportunitySchema([]).safeParse({ ...form, country: "fr" }).data?.country, "FR", "no countries set: any country");
  const bad = (patch: Record<string, unknown>) => partnerOpportunitySchema([]).safeParse({ ...form, ...patch }).error?.issues[0]?.message;
  assert.equal(bad({ team: " " }), "Enter the team.");
  assert.equal(bad({ team: "x".repeat(81) }), "Keep the team to 80 characters.");
  assert.equal(bad({ positions: [] }), "Choose at least one position.");
  assert.equal(bad({ positions: ["LW", "ST", "CB", "GK", "RW"] }), "Choose at most 4 positions.");
  assert.equal(bad({ positions: ["Winger"] }), "Choose the position.");
  assert.equal(bad({ passport: "uk" }), "Choose the passport requirement.");
  assert.equal(bad({ kind: "loan" }), "Choose trial or direct signing.");
  assert.equal(bad({ levelTier: "Pro" }), "Choose the minimum level.");
  assert.equal(bad({ offer: "x".repeat(201) }), "Keep the offer to 200 characters.");
  assert.equal(bad({ notes: "x".repeat(1001) }), "Keep the notes to 1000 characters.");
  assert.ok(bad({ contactId: CONTACT }), "unknown fields are refused");
  assert.deepEqual(partnerOpportunitySchema([]).parse({ ...form, offer: " ", notes: undefined }), { ...form, offer: null, notes: null });
});

test("a partner sends an opportunity: saved with its audit row, admins and Recruitment staff notified in-app, and only the partner's own submissions are listed", async () => {
  const { proxy, database, deps, a, b } = await world();
  try {
    const sent = await submit(deps, "partner-a");
    assert.equal(sent.status, 201);
    const { id } = await sent.json() as { id: string };
    assert.equal((await submit(deps, "partner-a", { ...form, country: "FR" })).status, 400, "A is limited to its countries");
    assert.equal((await submit(deps, "partner-b", { ...form, country: "FR", team: "Other FC" })).status, 201, "B has none: any country");
    const row = await database.prepare("SELECT partner_id, submitted_by, status, positions_json, offer FROM partner_opportunities WHERE id = ?").bind(id).first();
    assert.deepEqual(row, { partner_id: a.id, submitted_by: "partner-a", status: "submitted", positions_json: '["LW","ST"]', offer: "EUR 2,000 a month" });
    const audit = await database.prepare("SELECT actor_user_id, affected_user_id, metadata_json FROM audit_events WHERE action = 'partner.opportunity_submitted' ORDER BY created_at").all();
    assert.deepEqual(audit.results[0], { actor_user_id: "partner-a", affected_user_id: "partner-a", metadata_json: JSON.stringify({ id }) });
    const notices = (await database.prepare("SELECT account_id, kind, title, body, href FROM notifications WHERE kind = 'partner_opportunity' AND title LIKE '%Agency A' ORDER BY account_id").all()).results;
    assert.deepEqual(notices, [ADMIN, "recruiter"].map(account_id => ({ account_id, kind: "partner_opportunity", title: "New opportunity from Agency A", body: "Portugal · Trial · Semi pro", href: "/opportunities#from-partners" })),
      "admins and Recruitment staff only: no other staff, no disabled account, no partner");
    const own = await partnerSubmissions(database, a.id);
    assert.deepEqual(own.map(item => [item.team, item.status]), [["Sentinel FC", "submitted"]]);
    assert.deepEqual(Object.keys(own[0]!).sort(), [...PARTNER_SUBMISSION_FIELDS].sort(), "only the allow-listed fields");
    const listed = await partnerOpportunitiesRoute(get("/api/partner/opportunities"), deps, user("partner-b"));
    assert.deepEqual((await listed.json() as { submissions: { team: string }[] }).submissions.map(item => item.team), ["Other FC"], "B never sees A's");
    assert.equal((await partnerSubmissions(database, b.id)).length, 1);
  } finally { await proxy.dispose(); }
});

test("the partner opportunity API refuses anyone but an active partner with an active record, and cross-site writes", async () => {
  const { proxy, deps, a, run } = await world();
  try {
    assert.equal((await partnerOpportunitiesRoute(post("/api/partner/opportunities", form), deps, null)).status, 401);
    for (const other of [admin, recruiter, user("closer-1", "closer")]) assert.equal((await partnerOpportunitiesRoute(post("/api/partner/opportunities", form), deps, other)).status, 403, other.role);
    assert.equal((await partnerOpportunitiesRoute(post("/api/partner/opportunities", form, "POST", { origin: "https://evil.test", "sec-fetch-site": "cross-site" }), deps, user("partner-a"))).status, 403);
    assert.equal((await partnerOpportunitiesRoute(post("/api/partner/opportunities", form), deps, user("partner-a", "partner", { mustChangePassword: true }))).status, 401);
    await updatePartner(deps, ADMIN, a.id, { archived: true });
    await run("UPDATE account SET status = 'active' WHERE id = 'partner-a'"); // a leftover active login: the archived record still refuses
    assert.equal((await submit(deps, "partner-a")).status, 403, "an archived partner");
    assert.equal((await partnerOpportunitiesRoute(get("/api/partner/opportunities"), deps, user("partner-a"))).status, 403);
  } finally { await proxy.dispose(); }
});

test("Recruitment staff publish a submission: one normal open log row with the log's own fields (never the team or the offer), alerted, audited, once", async () => {
  const { proxy, database, deps, a } = await world();
  try {
    const { id } = await (await submit(deps, "partner-a")).json() as { id: string };
    const opened: string[] = [];
    const withAlert = { ...deps, onOpened: async (opportunityId: string) => { opened.push(opportunityId); } };
    assert.equal((await decide(withAlert, creative, id, { action: "publish", opportunity: opportunityBody })).status, 403, "staff without Recruitment");
    assert.equal((await decide(withAlert, user("partner-a"), id, { action: "publish", opportunity: opportunityBody })).status, 403, "the partner");
    assert.equal((await decide(withAlert, recruiter, id, { action: "publish", opportunity: { ...opportunityBody, division: "Sentinel FC" } })).status, 400, "a club name in the division");
    const published = await decide(withAlert, recruiter, id, { action: "publish", opportunity: opportunityBody });
    assert.equal(published.status, 200);
    const { opportunityId } = await published.json() as { opportunityId: string };
    assert.deepEqual(opened, [opportunityId], "the #267 alert runs as for an opened staff row");
    const row = await database.prepare("SELECT * FROM opportunities WHERE id = ?").bind(opportunityId).first<Record<string, unknown>>();
    assert.equal(row?.status, "open"); assert.equal(row?.country, "PT"); assert.equal(row?.positions_json, '["LW","ST"]'); assert.equal(row?.created_by, "recruiter");
    assert.ok(!JSON.stringify(row).includes("Sentinel FC") && !JSON.stringify(row).includes("2,000"), "no team and no offer on the log row");
    assert.deepEqual(await database.prepare("SELECT status, opportunity_id, decided_by FROM partner_opportunities WHERE id = ?").bind(id).first(), { status: "published", opportunity_id: opportunityId, decided_by: "recruiter" });
    assert.equal((await decide(withAlert, admin, id, { action: "publish", opportunity: opportunityBody })).status, 409, "a second Publish");
    assert.equal((await decide(withAlert, admin, id, { action: "decline", reason: "Late." })).status, 409, "Decline after Publish");
    assert.equal((await database.prepare("SELECT count(*) AS n FROM opportunities").first<{ n: number }>())?.n, 1);
    assert.deepEqual(opened.length, 1);
    const audit = await database.prepare("SELECT actor_user_id, affected_user_id, metadata_json FROM audit_events WHERE action = 'partner.opportunity_published'").all();
    assert.deepEqual(audit.results, [{ actor_user_id: "recruiter", affected_user_id: "partner-a", metadata_json: JSON.stringify({ id, opportunityId }) }]);
    assert.equal((await partnerSubmissions(database, a.id))[0]?.status, "published", "the partner sees Published");
    assert.deepEqual((await staffPartnerSubmissions(database)).map(item => [item.partnerName, item.status, item.opportunityId]), [["Agency A", "published", opportunityId]]);
    assert.equal((await decide(withAlert, recruiter, "0".repeat(8) + "-0000-0000-0000-" + "0".repeat(12), { action: "decline", reason: "x" })).status, 404);
  } finally { await proxy.dispose(); }
});

test("#489: staff may set the log's salary on Publish; the partner's own views never carry it, and the submission's offer is still never copied", async () => {
  const { proxy, database, deps, a } = await world();
  try {
    const { id } = await (await submit(deps, "partner-a")).json() as { id: string };
    const published = await decide(deps, recruiter, id, { action: "publish", opportunity: { ...opportunityBody, salary: "  EUR 1,234 / month  " } });
    assert.equal(published.status, 200);
    const { opportunityId } = await published.json() as { opportunityId: string };
    assert.equal((await database.prepare("SELECT salary FROM opportunities WHERE id = ?").bind(opportunityId).first<{ salary: string }>())?.salary, "EUR 1,234 / month", "trimmed");
    for (const view of [await partnerSubmissions(database, a.id), await staffPartnerSubmissions(database)]) assert.ok(!JSON.stringify(view).includes("1,234"), "no salary in the partner views");
  } finally { await proxy.dispose(); }
});

test("a decline records the reason the partner sees; the activity log lists submit, publish and decline once each", async () => {
  const { proxy, database, deps, a } = await world();
  try {
    const first = (await (await submit(deps, "partner-a")).json() as { id: string }).id;
    const second = (await (await submit(deps, "partner-a", { ...form, team: "Second FC", country: "ES" })).json() as { id: string }).id;
    assert.equal((await decide(deps, admin, second, { action: "decline", reason: " " })).status, 400, "a reason is required");
    assert.equal((await decide(deps, admin, second, { action: "decline", reason: "The level does not match our players." })).status, 200);
    assert.equal((await decide(deps, admin, second, { action: "decline", reason: "Again." })).status, 409);
    assert.equal((await decide(deps, recruiter, first, { action: "publish", opportunity: opportunityBody })).status, 200);
    const own = await partnerSubmissions(database, a.id);
    assert.deepEqual(own.find(item => item.id === second), { ...own.find(item => item.id === second)!, status: "declined", declineReason: "The level does not match our players." });
    const audit = await database.prepare("SELECT actor_user_id, affected_user_id FROM audit_events WHERE action = 'partner.opportunity_declined'").all();
    assert.deepEqual(audit.results, [{ actor_user_id: ADMIN, affected_user_id: "partner-a" }]);
    const html = renderToStaticMarkup(h(PartnerSubmissionList, { submissions: own }));
    assert.match(html, /Declined/); assert.match(html, /The level does not match our players\./); assert.match(html, /Published/);
    assert.ok(!html.includes(CONTACT) && !html.includes(EMAIL) && !html.includes("recruiter") && !html.includes(ADMIN), "no contact data and no staff account on the partner page");
    const entries = (await activityPage(database, { type: "opportunities", page: 1, size: 25 })).entries.filter(entry => entry.href === "/opportunities#from-partners");
    assert.deepEqual(entries.map(entry => [entry.title, entry.actor]).sort(), [
      ["Opportunity sent by a partner (Agency A, ES)", "Partner"], ["Opportunity sent by a partner (Agency A, PT)", "Partner"],
      ["Partner opportunity declined (Agency A, ES)", `Name ${ADMIN}`], ["Partner opportunity published (Agency A, PT)", "Name recruiter"],
    ].sort());
    assert.equal((await quietly(() => staffPartnerOpportunitiesRoute(get("/api/partner-opportunities"), deps, creative))).status, 403);
    const list = await staffPartnerOpportunitiesRoute(get("/api/partner-opportunities"), deps, recruiter);
    assert.deepEqual((await list.json() as { submissions: { partnerName: string }[] }).submissions.map(item => item.partnerName), ["Agency A", "Agency A"]);
  } finally { await proxy.dispose(); }
});

test("the partner's home has no Coming soon line; issue #473: nor the Opportunities callout (the sidebar's Opportunities link opens the form)", () => {
  const html = renderToStaticMarkup(h(PartnerHome, { name: "Scout", players: [] }));
  assert.ok(!html.includes('href="/partner/opportunities"'));
  assert.ok(!/Coming soon/.test(html));
  assert.match(html, /No players are assigned to you yet/);
});
