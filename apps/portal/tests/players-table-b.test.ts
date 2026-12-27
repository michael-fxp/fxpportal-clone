import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GET } from "../src/app/api/players/route";
import { createAccountAuth } from "../src/server/account-auth";
import { hashPassword } from "../src/server/password";
import { asTier, levelRank, tierOf } from "../src/lib/levels";
import { mapPlayer, matchesAdvanced, matchFieldDefs, PLAYING_LEVEL_FIELD_ID } from "../src/lib/players";
import type { GhlField, Player } from "../src/lib/players";
import { DEFAULT_QUERY, filtersOf, parsePlayerQuery, playerQueryString, rankOf, SORT_OPTIONS, sortRows } from "../src/lib/player-query";
import type { SortableRow } from "../src/lib/player-query";
import { columnsValue, defaultColumns, parseColumns, visibleColumns } from "../src/lib/player-columns";
import { rowToPlayer } from "../src/server/players-store";
import { flow1State, flow2Plan, flow2State, videoStateOf } from "../src/server/player-list-extras";
import type { LedgerLine } from "../src/lib/payments";
import { issueItems, PlayerCard, playerColumns } from "../src/components/players-page";
import { IssuesList } from "@fxp/design-system";
import type { PlayerMenuHandlers } from "../src/components/players-page";
import { openPortalDb, carryOverPasswords } from "./portal-db";

/* Issue #153 (plan 0115 PR B): split positions and level in the snapshot, the column registry and `cols`, `view` and `level` keys, the payment and video states, and the cells. */
Object.assign(globalThis, { React });

const FIELDS: GhlField[] = [
  { id: "f-primary", name: "Primary Position" }, { id: "f-secondary", name: "Secondary Position" }, { id: PLAYING_LEVEL_FIELD_ID, name: "Application Playing Level" },
];
const base = (patch: Partial<Player> = {}): Player => ({
  id: "c1", name: "Ada Lovelace", window: "Single", passportRegion: "EU", passportCountry: ["Italy"], positions: ["CM", "ST"], partners: [], cvUrl: "", videoUrl: "", tmUrl: "",
  age: 20, preferredCountries: [], club: "", paymentPlan: "", status: "active", ...patch,
});

test("mapPlayer keeps primary and secondary positions apart (a repeat stays main) and the GHL level as a tier; the merged list stays for older readers", () => {
  const player = mapPlayer({ id: "c1", customFields: [{ id: "f-primary", value: ["CM (8)"] }, { id: "f-secondary", value: "ST, CM" }, { id: PLAYING_LEVEL_FIELD_ID, value: "High Semi-Pro" }] }, matchFieldDefs(FIELDS));
  assert.deepEqual([player.primaryPositions, player.secondaryPositions, player.positions], [["CM"], ["ST"], ["CM", "ST"]]);
  assert.equal(player.level, "High Semi Pro");
  const empty = mapPlayer({ id: "c2", customFields: [{ id: "f-secondary", value: "GK" }] }, matchFieldDefs(FIELDS));
  assert.deepEqual([empty.primaryPositions, empty.secondaryPositions, empty.level], [[], ["GK"], ""], "an empty primary field: no main position, a known split");
});

test("an older snapshot has an unknown split and no level; a broken level is dropped", () => {
  const row = (snapshot: object) => rowToPlayer({ contact_id: "c1", first_name: "A", last_name: "B", list_json: JSON.stringify(snapshot) });
  const old = row({ name: "A B", positions: ["CM", "ST"] });
  assert.equal(old.primaryPositions, undefined); assert.equal(old.level, "");
  const split = row({ name: "A B", positions: ["CM", "ST"], primaryPositions: ["CM"], secondaryPositions: ["ST"], level: "Entry Pro" });
  assert.deepEqual([split.primaryPositions, split.secondaryPositions, split.level], [["CM"], ["ST"], "Entry Pro"]);
  assert.equal(row({ level: "Galactic" }).level, "");
});

test("positions match the main position only; Include secondary widens it; an unknown split matches any position; legacy positions keep the old list (AC 3)", () => {
  const match = (raw: string, row: Player) => matchesAdvanced(row, filtersOf(parsePlayerQuery(raw)));
  const split = base({ primaryPositions: ["CM"], secondaryPositions: ["ST"] }), unknown = base(), noMain = base({ positions: ["GK"], primaryPositions: [], secondaryPositions: ["GK"] });
  assert.equal(match("pos=CM", split), true); assert.equal(match("pos=ST", split), false, "a secondary position needs Include secondary");
  assert.equal(match("pos=ST&secondary=1", split), true);
  assert.equal(match("pos=ST", unknown), true, "an unknown split matches on any of its positions");
  assert.equal(match("pos=GK", noMain), false); assert.equal(match("pos=GK&secondary=1", noMain), true);
  assert.equal(match("positions=ST", split), true, "legacy positions alone is pos with secondary");
  assert.equal(match("pos=CM&positions=ST", base({ primaryPositions: ["ST"], secondaryPositions: ["CM"] })), false, "pos beats positions, with its own secondary (off)");
});

test("the level filter keeps one tier; a row with no level, a registration included, is left out", () => {
  const match = (raw: string, row: Player) => matchesAdvanced(row, filtersOf(parsePlayerQuery(raw)));
  assert.equal(match("level=low%20pro", base({ level: "Entry Pro" })), true, "the tier is read in any case");
  assert.equal(match("level=Low%20pro", base({ level: "Mid-Level Pro" })), false);
  assert.equal(match("level=Low%20pro", base()), false);
  assert.equal(match("level=Low%20pro", base({ registration: { status: "awaiting_payment", submittedAt: "t" }, level: "Entry Pro" })), true, "a flow 2 registration has its plan's level");
});

test("level tiers: free text maps to a tier; the rank puts the pro scale in LEVEL_TIERS order and College or academy outside it", () => {
  assert.deepEqual(["Semi-Pro", "lower semi", "Professional", "NCAA D1", "Sunday league"].map(tierOf), ["Semi Pro", "Entry Semi Pro", "Mid-Level Pro", "College or academy", ""]);
  // Issue #334: the live Application options read whole first; "Amateur or youth" is Amateur (it was College or academy), so the Level column moves for those contacts.
  assert.deepEqual(["Amateur or youth", "College or university", "International academy programme", "Semi Pro", "Professional"].map(tierOf), ["Amateur", "College or academy", "College or academy", "Semi Pro", "Mid-Level Pro"]);
  assert.equal(asTier("Entry Semi Pro"), "Entry Semi Pro"); assert.equal(asTier("semi professional"), "Semi Pro");
  assert.deepEqual(["Amateur", "High Amateur", "Entry Semi Pro", "Semi Pro", "High Semi Pro", "Entry Pro", "Mid-Level Pro", "College or academy", "", null].map(levelRank), [1, 2, 3, 4, 5, 6, 7, 0, null, null]);
});

test("level sort: highest first by default, lowest first reversed; College or academy after the scale and blanks last in both directions (decision 2)", () => {
  const rows: SortableRow[] = (["Amateur", "College or academy", "Mid-Level Pro", "", "Entry Pro", "High Amateur", "Entry Semi Pro", "High Semi Pro", "Semi Pro"] as const).map((level, index) => {
    const player = base({ id: `p${index}`, name: `P${index}`, level });
    return { player, added: "", firstName: `P${index}`, lastName: "", level: rankOf(player) };
  });
  const order = (dir: "asc" | "desc") => sortRows(rows, "level", dir).map(row => row.player.level || "-");
  assert.deepEqual(order("desc"), ["Mid-Level Pro", "Entry Pro", "High Semi Pro", "Semi Pro", "Entry Semi Pro", "High Amateur", "Amateur", "College or academy", "-"]);
  assert.deepEqual(order("asc"), ["Amateur", "High Amateur", "Entry Semi Pro", "Semi Pro", "High Semi Pro", "Entry Pro", "Mid-Level Pro", "College or academy", "-"]);
  assert.ok(SORT_OPTIONS.some(option => option.value === "level:desc") && SORT_OPTIONS.some(option => option.value === "level:asc"), "Level is in the sort dropdown");
});

test("level, view and cols round-trip through the URL; defaults write nothing; bad values fall back", () => {
  const query = parsePlayerQuery("level=mid%20pro&view=cards&cols=age,youtube,nonsense,name");
  assert.deepEqual([query.level, query.view, query.cols], ["Mid-Level Pro", "cards", ["name", "age", "youtube", "actions"]]);
  assert.equal(playerQueryString(query), "level=Mid-Level+Pro&view=cards&cols=age%2Cyoutube");
  assert.deepEqual(parsePlayerQuery(playerQueryString(query)), query);
  assert.deepEqual([parsePlayerQuery("level=elite").level, parsePlayerQuery("view=grid").view, parsePlayerQuery("cols=nope").cols], ["", "table", null]);
  assert.equal(playerQueryString({ ...DEFAULT_QUERY, cols: defaultColumns("all") }), "", "the tab's default columns are left out");
  assert.equal(playerQueryString({ ...DEFAULT_QUERY, cols: ["name", "actions"] }), "cols=none", "no optional column");
  assert.deepEqual(parseColumns("none"), ["name", "actions"]);
  assert.equal(columnsValue("active", defaultColumns("active")), "");
  assert.deepEqual(visibleColumns("all", ["actions", "level"]), ["name", "level", "actions"], "the player and actions cannot be hidden; registry order");
  assert.deepEqual(defaultColumns("all").filter(key => ["partners", "window"].includes(key)), [], "the second mockup: Partners and Window hidden");
});

// ---------- Payment state rules (flow 1 is the ledger, flow 2 the plan) ----------

let entry = 0;
/** A double entry of the flow 1 ledger: the debit and the credit line. */
function post(type: "price" | "payment_reported" | "payment_verified" | "reversal", amount: number, accounts: [LedgerLine["account"], LedgerLine["account"]], related?: string): { id: string; lines: LedgerLine[] } {
  const id = `e${++entry}`, common = { entryId: id, amountMinor: amount, currency: "EUR", entryType: type, relatedEntryId: related ?? null, paidOn: null, note: null, actorUserId: "admin", createdAt: `t${entry}`, entryKey: null };
  return { id, lines: [{ ...common, side: "debit", account: accounts[0] }, { ...common, side: "credit", account: accounts[1] }] as LedgerLine[] };
}
const price = (amount: number) => post("price", amount, ["receivable", "sales"]);
const reported = (amount: number) => post("payment_reported", amount, ["unverified_receipts", "receivable"]);
const verified = (amount: number, of: string) => post("payment_verified", amount, ["bank", "unverified_receipts"], of);

test("flow 1: a reversed verified payment no longer counts; a pending schedule revision changes nothing; full price verified is Paid in full", () => {
  const p = price(1000), r = reported(1000), v = verified(1000, r.id);
  const lines = [...p.lines, ...r.lines, ...v.lines];
  assert.equal(flow1State(lines, [], "2026-11-27"), "Paid in full");
  const back = post("reversal", 1000, ["unverified_receipts", "bank"], v.id);
  assert.equal(flow1State([...lines, ...back.lines], [], "2026-11-27"), "No payment", "the reversal nets the verified money out");
  const half = [...price(1000).lines, ...(() => { const one = reported(400); return [...one.lines, ...verified(400, one.id).lines]; })()];
  const approved = [{ revision: 1, seq: 1, dueDate: "2026-12-30", amountMinor: 600, requiresApproval: false, approvedAt: null }];
  assert.equal(flow1State(half, approved, "2026-11-27"), "Payment recorded");
  const pending = [...approved, { revision: 2, seq: 1, dueDate: "2026-10-01", amountMinor: 600, requiresApproval: true, approvedAt: null }];
  assert.equal(flow1State(half, pending, "2026-11-27"), "Payment recorded", "the unapproved revision (already due) is not the schedule");
  assert.equal(flow1State(half, [{ ...approved[0], dueDate: "2026-11-01" }], "2026-11-27"), "Overdue");
  assert.equal(flow1State(price(1000).lines, [], "2026-11-27"), "No payment");
});

type Plan = Parameters<typeof flow2State>[0];
const plan = (patch: Partial<Plan> = {}): Plan => ({
  payment_option: "full", split_custom: 0, paid_in_full_card: 0, paid_in_full_at: null, bt_price_minor: 250000, standard_price_minor: 263000, split_first_minor: null, split_second_minor: null,
  saving_minor: 13000, card_price_minor: null, schedule_json: null, overdue_flag_at: null, overdue_cleared_at: null, ...patch,
});
const split = (patch: Partial<Plan> = {}) => plan({ payment_option: "split", split_first_minor: 100000, split_second_minor: 150000, ...patch });
const part = (seq: number, amount: number, patch: { rejected_at?: string | null; recorded_at?: string | null } = {}) => ({ seq, amount_minor: amount, rejected_at: null, recorded_at: "t", ...patch });

test("flow 2 plan labels: Custom beats card; a split paid by card is Full (card); a Full plan paid by card stays Full", () => {
  assert.equal(flow2Plan(plan()), "Full");
  assert.equal(flow2Plan(plan({ paid_in_full_card: 1 })), "Full", "an originally Full plan paid by card");
  assert.equal(flow2Plan(split()), "Split");
  assert.equal(flow2Plan(split({ paid_in_full_card: 1 })), "Full (card)");
  assert.equal(flow2Plan(split({ split_custom: 1 })), "Custom");
  assert.equal(flow2Plan(split({ split_custom: 1, paid_in_full_card: 1 })), "Custom", "a custom split converted to card stays Custom");
});

test("flow 2 states: full, split both paid, a partial second payment, a split converted to card, rejected and voided parts, overdue, custom schedule", () => {
  assert.equal(flow2State(plan(), [part(1, 250000)]), "Paid in full");
  assert.equal(flow2State(plan(), []), "No payment");
  assert.equal(flow2State(split(), [part(1, 100000), part(2, 150000)]), "Paid in full");
  assert.equal(flow2State(split(), [part(1, 100000), part(2, 50000)]), "Payment recorded", "a partly recorded second payment");
  assert.equal(flow2State(split(), [part(1, 100000)]), "Payment recorded");
  assert.equal(flow2State(split({ paid_in_full_card: 1 }), [part(1, 263000)]), "Paid in full", "converted to one card payment: seq 1 only");
  assert.equal(flow2State(plan(), [part(1, 250000, { rejected_at: "t" })]), "No payment", "a rejected proof");
  assert.equal(flow2State(plan(), [part(1, 250000, { rejected_at: "t2", recorded_at: "t1" })]), "No payment", "a voided part also has rejected_at");
  assert.equal(flow2State(plan(), [part(1, 250000, { recorded_at: null })]), "No payment", "uploaded, not recorded");
  assert.equal(flow2State(split({ overdue_flag_at: "t" }), [part(1, 100000)]), "Overdue");
  assert.equal(flow2State(split({ overdue_flag_at: "t", overdue_cleared_at: "t2" }), [part(1, 100000)]), "Payment recorded", "a cleared flag");
  const custom = split({ split_custom: 1, schedule_json: JSON.stringify([{ amountMinor: 100000, dueOn: "a" }, { amountMinor: 100000, dueOn: "b" }, { amountMinor: 50000, dueOn: "c" }]) });
  assert.equal(flow2State(custom, [part(1, 100000), part(2, 100000)]), "Payment recorded", "a custom split with one instalment left");
  assert.equal(flow2State(custom, [part(1, 100000), part(2, 100000), part(3, 50000)]), "Paid in full");
});

test("video state: done is OK, files_missing Broken, any other status In progress; no row is Link only with a GHL link, else None (AC 12)", () => {
  assert.deepEqual([videoStateOf("done", ""), videoStateOf("files_missing", ""), videoStateOf("editing", ""), videoStateOf(undefined, "https://v.test"), videoStateOf(undefined, "")],
    ["OK", "Broken", "In progress", "Link only", "None"]);
});

// ---------- Cells and cards ----------

const handlers: PlayerMenuHandlers = { view: () => undefined, open: () => undefined, copy: () => undefined, workflow: () => undefined };
const cell = (key: Parameters<typeof playerColumns>[2][number], row: Player) =>
  renderToStaticMarkup(React.createElement(React.Fragment, null, playerColumns("all", handlers, [key]).find(column => column.key === key)!.render(row)));

test("positions: the main position solid, secondary muted; an unknown split shows every chip muted (AC 11)", () => {
  const known = cell("positions", base({ primaryPositions: ["CM"], secondaryPositions: ["ST"] }));
  assert.match(known, /ds-position-chip--main" title="Central midfielder">CM<span class="sr-only">, main</);
  assert.match(known, /ds-position-chip--secondary" title="Striker">ST<span class="sr-only">, secondary</);
  const unknown = cell("positions", base());
  assert.doesNotMatch(unknown, /--main/);
  assert.match(unknown, /aria-label="Positions, main position not known"/);
  assert.doesNotMatch(cell("positions", base({ positions: ["GK"], primaryPositions: [], secondaryPositions: ["GK"] })), /--main/, "an empty primary field");
  assert.equal(cell("positions", base({ positions: [] })), '<span class="muted">—</span>');
});

test("level, video, player ID, YouTube, Issues and Manager cells; a missing value is the dash (issue #356: Issues and Manager are built)", () => {
  assert.match(cell("level", base({ level: "Entry Pro" })), /ds-tone-chip--gold">Entry Pro/, "a pro tier is the gold chip");
  assert.match(cell("level", base({ level: "College or academy" })), /ds-tone-chip--neutral">College or academy/);
  assert.equal(cell("level", base()), '<span class="muted">\u2014</span>');
  assert.match(cell("video", base({ video: "Broken" })), /ds-tone-chip--danger">Broken/);
  assert.match(cell("video", base({ video: "In progress" })), /ds-tone-chip--warning">In progress/);
  assert.equal(cell("video", base({ video: "None" })), '<span class="muted">None</span>');
  assert.equal(cell("video", base()), '<span class="muted">\u2014</span>', "no lookup (a registration, or it failed)");
  assert.equal(cell("playerId", base({ playerNumber: 42 })), "00042");
  assert.match(cell("youtube", base({ youtubeUrl: "https://www.youtube.com/watch?v=x" })), /href="https:\/\/www.youtube.com\/watch\?v=x" target="_blank" rel="noopener noreferrer"/);
  // Issues: the dash with none (or a failed lookup), an amber count for data gaps, a red "N critical" with any critical item.
  assert.equal(cell("issues", base()), '<span class="muted">\u2014</span>');
  assert.equal(cell("issues", base({ issues: { issues: [], critical: [] } })), '<span class="muted">\u2014</span>');
  const gaps = { issues: [{ code: "dob_missing", label: "Date of birth missing", href: "/players/c1?edit=1" }, { code: "level_missing", label: "Level not set", href: "/players/c1?edit=1" }], critical: [] } as Player["issues"];
  assert.match(cell("issues", base({ issues: gaps })), /ds-tone-chip--mono ds-tone-chip--warning" aria-label="Issues for Ada Lovelace: 2 issues"[^>]*>2<\/button>/);
  const critical = { ...gaps!, critical: [{ code: "video_broken", label: "Video broken: files missing", href: "/players/c1?tab=video" }] } as Player["issues"];
  assert.match(cell("issues", base({ issues: critical })), /ds-tone-chip--danger" aria-label="Issues for Ada Lovelace: 1 critical issue, 2 more"[^>]*>1 critical<\/button>/);
  // The popover's links: critical first, each to its fix.
  assert.deepEqual(issueItems(critical).map(item => [item.href, !!item.critical]), [["/players/c1?tab=video", true], ["/players/c1?edit=1", false], ["/players/c1?edit=1", false]]);
  const list = renderToStaticMarkup(React.createElement(IssuesList, { items: issueItems(critical) }));
  assert.match(list, /Critical<\/span><a href="\/players\/c1\?tab=video">Video broken: files missing/);
  // Manager: the name, a muted None, and the dash on a registration (no manager before approval).
  assert.equal(cell("manager", base({ manager: { id: "acc-1", name: "Jaden M" } })), '<span class="players-manager">Jaden M</span>');
  assert.equal(cell("manager", base({ manager: null })), '<span class="muted">None</span>');
  assert.equal(cell("manager", base({ registration: { status: "funds_received", submittedAt: "" } })), '<span class="muted">\u2014</span>');
  assert.match(cell("name", base({ club: "FC Test" })), /<a class="player-name-link" href="\/players\/c1">Ada Lovelace<\/a><small class="muted">FC Test<\/small>/, "the club under the name");
});

test("a player card shows the name, status, the facts and the Actions menu", () => {
  const html = renderToStaticMarkup(React.createElement(PlayerCard, { row: base({ playerNumber: 7, level: "Semi Pro", video: "OK", payment: { plan: "Full", state: "Paid in full" }, manager: null }), handlers }));
  for (const text of ["Ada Lovelace", "ID 00007", ">Active<", ">Age<", ">Passport<", ">Positions<", ">Level<", "Semi Pro", ">Manager<", ">None<", ">Payment<", "Paid in full", ">Issues<", ">Video<", 'aria-label="Actions for Ada Lovelace"']) assert.ok(html.includes(text), text);
  // Issue #356: the card shows the same Issues cell as the table.
  const flagged = renderToStaticMarkup(React.createElement(PlayerCard, { row: base({ manager: null, issues: { issues: [], critical: [{ code: "payment_overdue", label: "Payment overdue", href: "/players/c1?tab=payments" }] } }), handlers }));
  assert.match(flagged, />1 critical<\/button>/);
});

// ---------- The route: page lookups for payment, video, number, YouTube and the plan's level ----------

const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", PASSWORD = "players-table-b-password";
const CONTEXT = Symbol.for("__cloudflare-context__");

test("GET /api/players: GHL's tier beats the newest linked plan's, which fills in when GHL has none (issue #635 AC 4, 5); payment per flow; video, player number and YouTube for the page; no GHL call", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error("Network is off"); }) as typeof fetch;
  const { proxy, database, files } = await openPortalDb();
  const global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "l", GHL_API_BASE: "http://127.0.0.1:9" }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  try {
    const run = (sql: string, ...binds: unknown[]) => database.prepare(sql).bind(...binds).run();
    await run("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('adm','adm','adm@example.test','admin','active',1,?,0,0)", await hashPassword(PASSWORD));
    await carryOverPasswords(database);
    const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: "adm@example.test", password: PASSWORD }) }));
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    await run("INSERT INTO player_seed(id,apply_id,applied_by,applied_at) VALUES (1,'a','adm','t')");
    const snapshot = (name: string, patch: object = {}) => JSON.stringify({ name, window: "Single", passportRegion: "", passportCountry: [], positions: ["ST"], primaryPositions: ["ST"], secondaryPositions: [], partners: [], paymentPlan: "full", preferredCountries: [], club: "", cvUrl: "", videoUrl: "", tmUrl: "", dateOfBirth: null, level: "Amateur", ...patch });
    for (const [id, name, patch] of [["c-two", "Bea Two", { level: "Mid-Level Pro" }], ["c-one", "Cal One", { level: "" }], ["c-none", "Dee None", { level: "", videoUrl: "https://v.test/x" }]] as const)
      await run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,'active',?,'a','t','t')", id, name.split(" ")[0], name.split(" ")[1], `${id}@example.test`, snapshot(name, patch));
    const submission = (id: string, contact: string | null, flow: number, answers: object, status = "approved", at = "2026-02-01T00:00:00Z") =>
      run("INSERT INTO onboarding_submissions(id,player_email,ghl_contact_id,answers_json,files_json,status,submitted_at,flow_version) VALUES (?,?,?,?,'[]',?,?,?)", id, `${id}@example.test`, contact, JSON.stringify(answers), status, at, flow);
    const paymentPlan = (id: string, option: string, level: string | null, extra = "") =>
      run(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, split_first_minor, split_second_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, playing_level, created_at, updated_at${extra ? ", overdue_flag_at" : ""})
        VALUES (?, ?, ?, 'one_window', '[]', ?, 250000, 263000, 13000, ?, ?, '2026-12-31', 'PH', 'EUR', 'Payer', 'p@example.test', '+63900', ?, 't', 't'${extra ? ", 't'" : ""})`,
      id, id.slice(-6).toUpperCase().padEnd(6, "X"), `REF-${id}`, option, option === "split" ? 100000 : null, option === "split" ? 150000 : null, level);
    // Bea: flow 2 split, first payment recorded, overdue; GHL's Mid-Level Pro beats the plan's Semi Pro (AC 4).
    await submission("s-two", "c-two", 2, { firstName: "Bea" });
    await paymentPlan("s-two", "split", "Semi Pro", "overdue");
    await run("INSERT INTO plan_payments(id,submission_id,seq,amount_minor,recorded_at,created_at) VALUES ('pp1','s-two',1,100000,'t','t')");
    // Cal: flow 1 Custom, a reported and verified part payment.
    await submission("s-one", "c-one", 1, { firstName: "Cal", paymentPlan: "custom" });
    // Cal has no GHL tier, so the plan's Amateur is the level (AC 5).
    await paymentPlan("s-one", "full", "Amateur");
    for (const [entryId, type, side, account, related] of [["e1", "price", "debit", "receivable", null], ["e1", "price", "credit", "sales", null], ["e2", "payment_reported", "debit", "unverified_receipts", null], ["e2", "payment_reported", "credit", "receivable", null], ["e3", "payment_verified", "debit", "bank", "e2"], ["e3", "payment_verified", "credit", "unverified_receipts", "e2"]] as const) {
      const amount = type === "price" ? 1000 : 400;
      await run("INSERT INTO payments(id,entry_id,side,account,amount_minor,currency,submission_id,entry_type,related_entry_id,actor_user_id,created_at) VALUES (?,?,?,?,?,'EUR','s-one',?,?,'adm','t')", `${entryId}-${side}`, entryId, side, account, amount, type, related);
    }
    // A flow 2 registration (not linked yet) whose legacy answers have no plan: the plan and level still come from payment_plans.
    await submission("r-flow2", null, 2, { firstName: "Eve", lastName: "Reg" }, "awaiting_payment");
    await paymentPlan("r-flow2", "full", "Entry Semi Pro");
    // Videos, numbers and YouTube.
    await run("INSERT INTO player_videos(id,ghl_contact_id,player_name,status,created_at,updated_at) VALUES ('v-old','c-two','Bea','done','2026-01-01','t'),('v-new','c-two','Bea','files_missing','2026-02-01','t'),('v-one','c-one','Cal','done','2026-01-01','t')");
    await run("INSERT INTO player_video_youtube(video_id,url,set_at,set_by) VALUES ('v-one','https://www.youtube.com/watch?v=abc','t','adm')");
    await run("INSERT INTO player_numbers(contact_id,player_number,program_start,assigned_at,assigned_by) VALUES ('c-one',12,'2026-01-01','t','adm')");

    const response = await GET(new Request(`${ORIGIN}/api/players?sort=level`, { headers: { host: "portal.test", cookie } }));
    assert.equal(response.status, 200);
    const body = await response.json() as { rows: Player[] };
    assert.deepEqual(body.rows.map(row => [row.id, row.level]), [["c-two", "Mid-Level Pro"], ["r-flow2", "Entry Semi Pro"], ["c-one", "Amateur"], ["c-none", ""]], "level sort, highest first, blanks last");
    const byId = Object.fromEntries(body.rows.map(row => [row.id, row]));
    assert.deepEqual(byId["c-two"].payment, { plan: "Split", state: "Overdue" });
    assert.deepEqual(byId["c-one"].payment, { plan: "Custom", state: "Payment recorded" });
    assert.deepEqual(byId["c-none"].payment, { plan: "Full", state: "No schedule" }, "no linked submission: GHL's plan");
    assert.deepEqual(byId["r-flow2"].payment, { plan: "Full", state: "No payment" });
    assert.deepEqual([byId["c-two"].video, byId["c-one"].video, byId["c-none"].video, byId["r-flow2"].video], ["Broken", "OK", "Link only", undefined], "the newest video row counts");
    assert.deepEqual([byId["c-one"].playerNumber, byId["c-one"].youtubeUrl, byId["c-two"].playerNumber, byId["c-two"].youtubeUrl], [12, "https://www.youtube.com/watch?v=abc", null, ""]);
    const filtered = await (await GET(new Request(`${ORIGIN}/api/players?level=Mid%20pro`, { headers: { host: "portal.test", cookie } }))).json() as { rows: Player[]; total: number };
    assert.deepEqual([filtered.total, filtered.rows.map(row => row.id)], [1, ["c-two"]], "the level filter uses GHL's tier");
    const planOnly = async (level: string) => (await (await GET(new Request(`${ORIGIN}/api/players?level=${encodeURIComponent(level)}`, { headers: { host: "portal.test", cookie } }))).json() as { rows: Player[] }).rows.map(row => row.id);
    assert.deepEqual([await planOnly("Semi Pro"), await planOnly("Amateur")], [[], ["c-one"]], "the plan's tier only fills in when GHL has none");
  } finally {
    global[CONTEXT] = previous; globalThis.fetch = realFetch;
    await proxy.dispose();
  }
});
