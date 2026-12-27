/**
 * Test data for fxp-epic-657-verify. Run by verify.mjs through tsx with apps/portal as the working directory; prints JSON on stdout and writes nothing itself.
 * Every id, email and name carries the prefix `e657verify` (names "E657 Verify <Slot>"). Plan players reuse the payment-flow seed shapes (src/server/payment-flow-seed.ts), renamed.
 *
 *   E657_PASSWORD=... E657_TARGET=local|staging [E657_GHL_FIELDS='[{"id":..}]'] tsx fixtures.mts
 *     -> {"slots":{slot:{accountId,email,name,...}},"create":{name:sql},"passwordFor":{accountId:sql},"setup":sql}
 *
 * Preconditions this file seeds by SQL (the report says so): the accounts, the plan players' payment plans, the CV players' contact and submission, the guardian link, the
 * invited player's reset-password link, the #659 player's contact copy and partners, and (local only) the GHL field list. What each check verifies is driven through the pages.
 */
import { hashPassword, tokenHash } from "../../../apps/portal/src/server/password";
import { setPasswordSql } from "../../../apps/portal/src/server/credentials";
import { clearSeedPlayerSql, seedLetterSql, seedPlayerSql, seedSettingsSql } from "../../../apps/portal/src/server/payment-flow-seed";
import type { SeedState } from "../../../apps/portal/src/server/payment-flow-seed";
import { INTAKE_MAP } from "../../../apps/portal/src/lib/intake-fields";
import { importContact } from "../../../apps/portal/src/lib/player-import";
import { PLAYING_LEVEL_FIELD_ID, matchFieldDefs } from "../../../apps/portal/src/lib/players";
import { emptySetup } from "../../../apps/portal/src/lib/payment-plan";
import { LETTER_SETUP, validAnswers } from "../../../apps/portal/tests/onboarding-fixtures";

export const PREFIX = "e657verify";
const q = (value: string | number | null) => value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`;
const target = process.env.E657_TARGET === "staging" ? "staging" : "local";
export const accountId = (slot: string) => `${PREFIX}-${slot}`;
export const submissionId = (slot: string) => `${PREFIX}-sub-${slot}`;
/** The #659 players are in GHL (a contact ID that is not `skipped-`), or Edit is off for them; every other test player is portal-only. */
export const GHL_SLOTS = ["pat", "quin", "cva", "cvb", "cvc", "cvn", "cvl"];
export const contactId = (slot: string) => GHL_SLOTS.includes(slot) ? `${PREFIX}-ct-${slot}` : `skipped-${PREFIX}-${slot}`;
export const emailOf = (slot: string) => target === "staging" ? `delivered+${PREFIX}-${slot}@resend.dev` : `${PREFIX}-${slot}@example.test`;
export const nameOf = (slot: string) => `E657 Verify ${slot[0]!.toUpperCase()}${slot.slice(1)}`;

/** Plan players: a payment plan in a seed state, renamed. `profile` is the closer form's profile_json (passports, positions); a legacy one carries the removed nationality. */
export const PLAN_SLOTS = [
  { slot: "await", state: "awaiting_payment", code: "E7VAWT", profile: null, goals: true, letter: true },
  { slot: "proof", state: "proof_uploaded", code: "E7VPRF", profile: null, goals: false, letter: false },
  { slot: "uma", state: "awaiting_payment", code: "E7VUMA", profile: { nationality: "American", passports: "Nigeria, Ireland", positions: ["CM"], dateOfBirth: "2004-01-02" }, goals: false, letter: false },
  { slot: "una", state: "awaiting_payment", code: "E7VUNA", profile: { nationality: "American", passports: "", positions: ["ST"], dateOfBirth: "2004-01-02" }, goals: false, letter: false },
] as const satisfies readonly { slot: string; state: SeedState; code: string; profile: object | null; goals: boolean; letter: boolean }[];
const SEED_CODES: Partial<Record<SeedState, string>> = { awaiting_payment: "QAWAIT", proof_uploaded: "QAPRUF" };

/** The create SQL of one plan player: the seed's inserts without its leading clears, every seed token renamed. Throws when a seed token survives. */
function planSql(entry: (typeof PLAN_SLOTS)[number], passwordHash: string, now: string): string {
  const { slot, state, code } = entry, dash = state.replaceAll("_", "-"), spaced = state.replaceAll("_", " ");
  const offerExpiresOn = new Date(Date.parse(now) + 7 * 86_400_000).toISOString().slice(0, 10);
  const clearCount = clearSeedPlayerSql(state).split(";\n").length;
  const inserts = seedPlayerSql(state, { passwordHash, now, offerExpiresOn }).split(";\n").slice(clearCount).join(";\n");
  const renames: [string, string][] = [
    [`seed-pay:seed-pay-${state}`, `${PREFIX}:${accountId(slot)}`], [`seed-pay-${state}`, accountId(slot)], [`seed-sub-${dash}`, submissionId(slot)], [`skipped-seed-${dash}`, contactId(slot)],
    [`seed-pp-${dash}`, `${PREFIX}-pp-${slot}`], [`seed-ev-${state}`, `${PREFIX}-ev-${slot}`], [`seed-cr-${state}`, `${PREFIX}-cr-${slot}`], [`pay-${dash}@example.test`, emailOf(slot)], ["payer@example.test", emailOf(`${slot}-payer`)],
    [`"firstName":"Pay","lastName":"${spaced}"`, `"firstName":"E657 Verify","lastName":"${nameOf(slot).split(" ").pop()}"`], [`'Pay ${spaced}'`, `'${nameOf(slot)}'`],
    [SEED_CODES[state]!, code], [`'{"seed":true}'`, `'{"${PREFIX}":true}'`], [", 'seed', NULL,", `, '${PREFIX}', NULL,`], [", 'seed', '", `, '${PREFIX}', '`],
  ];
  let sql = renames.reduce((text, [from, to]) => text.replaceAll(from, to), inserts);
  const left = sql.match(/seed|QA[A-Z]{4}/i) ?? (target === "staging" ? sql.match(/example\.test/i) : null);
  if (left) throw new Error(`fixture for ${slot} still holds a seed token: ${sql.slice(Math.max(0, left.index! - 60), left.index! + 30)}`);
  const at = new Date().toISOString();
  // The letter fields the payments:seed gives its Awaiting record (a Two Window letter), so this record has the content the #656 baseline was measured on.
  const letter = entry.letter ? seedLetterSql(at).split(";\n").find(statement => statement.startsWith("UPDATE payment_plans SET strategy_call_on") && statement.includes("'seed-sub-awaiting-payment'")) : undefined;
  if (entry.letter && !letter) throw new Error("seedLetterSql no longer holds the Awaiting letter update");
  const letterSqlText = letter?.replaceAll("seed-sub-awaiting-payment", submissionId(slot)).replaceAll("https://example.test/stories/seed-story-robert", `https://${PREFIX}.invalid/stories/robert`).replaceAll("seed-story-robert", `${PREFIX}-story-robert`);
  if (letterSqlText && /seed/i.test(letterSqlText)) throw new Error("the letter update still holds a seed token");
  const extras = [
    ...(letterSqlText ? [letterSqlText] : []),
    ...(entry.profile ? [`UPDATE payment_plans SET profile_json = ${q(JSON.stringify(entry.profile))} WHERE submission_id = ${q(submissionId(slot))}`] : []),
    // The two cards the owner's screenshot shows on the Awaiting record: Goal and struggles, and Pathway (preconditions for the baseline comparison).
    ...(entry.goals ? [
      `INSERT OR REPLACE INTO player_goals(submission_id, move_key, purposes_json, regions_json, struggles_json, created_at, updated_at) VALUES (${q(submissionId(slot))},'abroad','["playing_time"]','["scandinavia"]','["agent"]',${q(at)},${q(at)})`,
      `INSERT OR REPLACE INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version, one_window_minor, two_window_minor, created_at, updated_at) VALUES (${q(submissionId(slot))},'committed_two',0,'2027-01','Semi Pro','game_time',6,'Entry Pro','half_season','two_only',139900,250000,${q(at)},${q(at)})`] : []),
  ];
  return `${sql};\n${extras.join(";\n")}${extras.length ? ";" : ""}`;
}

/** An account row (staff or player). `status` invited has no credential. */
function accountSql(slot: string, role: string, status: "active" | "invited", passwordHash: string | null, now: string, flags: Partial<Record<"is_funds_reviewer" | "is_funds_approver" | "is_vat_reviewer", 1>> = {}) {
  const columns = ["id", "name", "email", "emailVerified", "role", "status", "password_reset_required", "must_change_password", ...Object.keys(flags)];
  const values = [q(accountId(slot)), q(nameOf(slot)), q(emailOf(slot)), status === "active" ? 1 : 0, q(role), q(status), status === "active" ? 0 : 1, 0, ...Object.values(flags)];
  return [`INSERT INTO account (${columns.join(", ")}) VALUES (${values.join(", ")}) ON CONFLICT(id) DO UPDATE SET role = excluded.role, status = excluded.status, name = excluded.name${Object.keys(flags).map(key => `, ${key} = 1`).join("")}`,
    ...(passwordHash && status === "active" ? [setPasswordSql(accountId(slot), passwordHash, `${PREFIX}:${accountId(slot)}`, now).replace(/;$/, "")] : [])];
}

/** A CV player: the account, the approved registration, and the portal-only contact the CV pages read. */
function cvPlayerSql(slot: string, status: "active" | "invited", passwordHash: string | null, now: string) {
  const first = "E657 Verify", last = nameOf(slot).split(" ").pop()!, answers = JSON.stringify({ firstName: first, lastName: last, playerEmail: emailOf(slot) });
  return [
    ...accountSql(slot, "player", status, passwordHash, now),
    `INSERT OR REPLACE INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, ghl_contact_id, answers_json, files_json, status, player_account_id, flow_version, submitted_by_email) VALUES (${q(submissionId(slot))}, ${q(now)}, ${q(now)}, ${q(now)}, ${q(emailOf(slot))}, ${q(contactId(slot))}, ${q(answers)}, '[]', 'approved', ${q(accountId(slot))}, 1, ${q(PREFIX)})`,
    `INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES (${q(contactId(slot))}, ${q(first)}, ${q(last)}, ${q(emailOf(slot))}, 'active', ${q(JSON.stringify({ name: nameOf(slot), window: "Single", cvUrl: "" }))}, ${q(PREFIX)}, ${q(now)}, ${q(now)})`,
  ];
}

/** The invited player's CV in For Review, as a form the player sent leaves it (the invited player cannot sign in to send it): the CV row, the answers and the submission it names. */
function invitedCvSql(slot: string, now: string) {
  const answers = JSON.stringify({ name: nameOf(slot), position: "CB", aboutMe: "Throwaway CV of the e657verify check. Left-footed centre back who wins the first ball and steps into midfield with it. Calm under pressure and strong in the air. Looking for regular senior minutes abroad.", personal: { dob: "2008-03-14", pob: "Manila", passport: "Philippines" } });
  return [
    `INSERT OR REPLACE INTO player_cvs (contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (${q(contactId(slot))}, ${q(accountId(slot))}, ${q(nameOf(slot))}, 'generated', 'for_review', ${q(now)}, ${q(now)})`,
    `INSERT OR REPLACE INTO player_cv_answers (contact_id, answers, revision, submitted_answers, submitted_revision, submission_id, portal_flow, submitted_at, updated_at) VALUES (${q(contactId(slot))}, ${q(answers)}, 1, ${q(answers)}, 1, ${q(`${PREFIX}-cvsub-${slot}`)}, 1, ${q(now)}, ${q(now)})`,
    `INSERT INTO player_cv_events (contact_id, actor_account_id, from_status, to_status, note, created_at) VALUES (${q(contactId(slot))}, ${q(accountId(slot))}, 'not_started', 'for_review', NULL, ${q(now)})`,
  ];
}

/**
 * The activation link of the invited player (the page the real invite email links to: /accept-invite?token=<64 hex>): an invitation row and an `invite` token. The token is random; only its
 * SHA-256 (the portal's own `tokenHash`) is stored. Setting a password on that page signs the player in and sends them to the player page.
 */
function inviteSql(slot: string, hash: string, now: string) {
  const at = Math.floor(Date.parse(now) / 1000);
  return [
    `INSERT INTO invitations (id, user_id, token_hash, expires_at, created_at) VALUES (${q(`${PREFIX}-inv-${slot}`)}, ${q(accountId(slot))}, ${q(hash)}, datetime(${at + 86_400}, 'unixepoch'), ${q(now)})`,
    `INSERT INTO auth_tokens (token_hash, account_id, kind, expires_at, created_at) VALUES (${q(hash)}, ${q(accountId(slot))}, 'invite', ${at + 86_400}, ${at})`,
  ];
}

/** Fields of the GHL location: on staging the real list (E657_GHL_FIELDS, read first); locally the app's own intake map plus the profile fields, as the other verify seeds build it. */
type Field = { id: string; fieldKey: string; name: string; dataType: string };
function localFields(): Field[] {
  const fields = new Map<string, Field>();
  const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const add = (id: string, name: string, dataType = "TEXT") => { if (!fields.has(id)) fields.set(id, { id, fieldKey: `contact.${slug(name).replace(/-/g, "_")}`, name, dataType }); };
  for (const collection of INTAKE_MAP) for (const group of collection.groups) for (const spec of group.fields) {
    if (spec.standard) continue;
    const type = spec.kind === "date" ? "DATE" : spec.kind === "file" ? "FILE_UPLOAD" : spec.kind === "list" ? "MULTIPLE_OPTIONS" : /Motivation|Brief|highlighted|describe|qualities|Achievements/i.test(spec.label) ? "LARGE_TEXT" : "TEXT";
    add(spec.id ?? `f657-${slug(spec.label)}`, spec.label, type);
  }
  add("f657-cv-link", "CV Link"); add("f657-video", "Video Highlights Link"); add("f657-countries-a", "Countries Preferred", "MULTIPLE_OPTIONS"); add("f657-countries-b", "Preferred Countries", "MULTIPLE_OPTIONS"); add("f657-partner-access", "Partner Access", "MULTIPLE_OPTIONS");
  return [...fields.values()];
}

/** The #659 players: a D1 contact copy of a made-up player (portal-only `skipped-` contact: GHL never has it), two partners and a Partner Access assignment. */
const EDIT_SLOTS = [
  { slot: "pat", first: "E657 Verify", last: "Pat", level: "Semi Pro", dob: "2007-03-14", phone: "+34 600 111 222", positions: "CM, RW", second: "CAM", club: "CD Example Juvenil", countries: "Spain, Italy", passports: "Spain, Argentina", cv: "https://example.test/old-cv-pat", video: "https://example.test/video-pat", tm: "https://example.test/tm-pat", insta: "e657verify_pat" },
  { slot: "quin", first: "E657 Verify", last: "Quin", level: "Entry Pro", dob: "2006-11-02", phone: "+49 170 111 3344", positions: "CB", second: "RB", club: "FC Sample U19", countries: "Germany", passports: "Germany", cv: "", video: "", tm: "", insta: "" },
] as const;
const PARTNERS = [[`${PREFIX}-pt-1`, "E657 Verify Partner One"], [`${PREFIX}-pt-2`, "E657 Verify Partner Two"], [`${PREFIX}-pt-3`, "E657 Verify Partner Three"]] as const;

function editPlayersSql(list: Field[], now: string) {
  const byName = (name: string) => list.find(field => field.name === name);
  const defs = matchFieldDefs(list as never), statements: string[] = [];
  for (const p of EDIT_SLOTS) {
    const custom = (name: string, value: unknown) => { const field = byName(name); return field ? [{ id: field.id, value }] : []; };
    const id = contactId(p.slot);
    const contact = {
      id, type: "customer", firstName: p.first, lastName: p.last, email: emailOf(p.slot), phone: p.phone, dateOfBirth: p.dob, tags: ["pro_pathway", "shortlist_completed"],
      customFields: [...custom("Primary Position", p.positions), ...custom("Secondary Position", p.second), ...custom("Current Club", p.club), ...custom("Passport Countries", p.passports), ...custom("Countries Preferred", p.countries),
        ...custom("CV Link", p.cv), ...custom("Video Highlights Link", p.video), ...custom("Transfermarkt Link", p.tm), ...custom("Instagram Handle", p.insta), ...(p.level ? [{ id: PLAYING_LEVEL_FIELD_ID, value: p.level }] : []),
        ...custom("Application Motivation", "Wants a pro contract in Europe."), ...custom("Transfer Timeline", "Next window"), ...custom("Career Bottleneck", "Exposure")],
    };
    const imported = importContact(contact as never, defs, list as never);
    statements.push(`INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, contact_json, contact_copied_at, added_by, created_at, updated_at, ghl_status, migrated_live_at) VALUES (${q(id)},${q(p.first)},${q(p.last)},${q(imported.email)},'active',${q(imported.listJson)},${q(JSON.stringify(imported.copy))},${q(now)},${q(PREFIX)},${q(now)},${q(now)},'active',${q(now)})`);
  }
  for (const [id, name] of PARTNERS) statements.push(`INSERT OR REPLACE INTO partners (id, name, created_at, created_by, updated_at, updated_by) VALUES (${q(id)},${q(name)},${q(now)},${q(PREFIX)},${q(now)},${q(PREFIX)})`);
  // Pat starts with partners one and two; the check changes them in the modal.
  statements.push(`DELETE FROM player_partners WHERE contact_id = ${q(contactId("pat"))}`);
  for (const [partner, ref] of [[PARTNERS[0][0], "a1"], [PARTNERS[1][0], "a2"]] as const) statements.push(`INSERT INTO player_partners (contact_id, partner_id, assigned_by, assigned_at, ref) VALUES (${q(contactId("pat"))},${q(partner)},${q(PREFIX)},${q(now)},${q(`${PREFIX}${ref}`.padEnd(32, "0").slice(0, 32))})`);
  return statements;
}

/**
 * The #652 players, all GHL contacts: three with an approved portal CV (a file in R2 and the portal flow) and a Google Drive link, one with no CV, and one legacy player whose approved CV
 * has no confirmed partner copy (the hosted link would say "CV not available"). The scene puts the three files in R2 and the five contacts on its GHL stub.
 */
export const CV_LINK_PLAYERS = [{ slot: "cva", cv: "portal" }, { slot: "cvb", cv: "portal" }, { slot: "cvc", cv: "portal" }, { slot: "cvn", cv: "none" }, { slot: "cvl", cv: "legacy" }] as const;
export const driveLink = (slot: string) => `https://drive.google.com/file/d/${PREFIX}${slot}/view`;
export const cvFileKey = (slot: string) => `cv/${contactId(slot)}/${PREFIX}-${slot}.pdf`;
function cvLinkPlayersSql(now: string) {
  const out: string[] = [];
  for (const { slot, cv } of CV_LINK_PLAYERS) {
    const id = contactId(slot), first = "E657 Verify", last = slot[0]!.toUpperCase() + slot.slice(1), link = cv === "none" ? "" : driveLink(slot);
    out.push(`INSERT OR REPLACE INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES (${q(id)}, ${q(first)}, ${q(last)}, ${q(emailOf(slot))}, 'active', ${q(JSON.stringify({ name: `${first} ${last}`, window: "Single", cvUrl: link }))}, ${q(PREFIX)}, ${q(now)}, ${q(now)})`);
    if (cv === "none") continue;
    out.push(`INSERT OR REPLACE INTO player_cvs (contact_id, player_account_id, player_name, source, status, file_key, file_name, approved_at, created_at, updated_at) VALUES (${q(id)}, ${q(accountId(slot))}, ${q(`${first} ${last}`)}, 'generated', 'approved', ${q(cvFileKey(slot))}, 'cv.pdf', ${q(now)}, ${q(now)}, ${q(now)})`);
    out.push(`INSERT INTO player_cv_events (contact_id, actor_account_id, from_status, to_status, note, created_at) VALUES (${q(id)}, ${q(accountId(slot))}, 'ready_for_player', 'approved', NULL, ${q(now)})`);
    if (cv === "portal") out.push(`INSERT OR REPLACE INTO player_cv_answers (contact_id, answers, revision, submitted_answers, submitted_revision, submission_id, portal_flow, submitted_at, updated_at) VALUES (${q(id)}, '{}', 1, '{}', 1, ${q(`${PREFIX}-cvsub-${slot}`)}, 1, ${q(now)}, ${q(now)})`);
  }
  return out;
}

/** A price list (one window and two window at EUR 2,500) assigned to the closer, so the closer's setup can name a price row: the same shape the tests' `seedTestPriceList` makes. */
const priceListSql = (now: string) => [
  `INSERT OR REPLACE INTO price_lists(id, name, created_at, updated_at) VALUES (${q(`${PREFIX}-pl`)}, 'E657 Verify list', ${q(now)}, ${q(now)})`,
  `INSERT OR REPLACE INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES (${q(`${PREFIX}-pr-one`)}, ${q(`${PREFIX}-pl`)}, 'one_window', 250000, 125000, 125000, ${q(now)}, ${q(now)}), (${q(`${PREFIX}-pr-two`)}, ${q(`${PREFIX}-pl`)}, 'two_window', 250000, 125000, 125000, ${q(now)}, ${q(now)})`,
  `INSERT INTO price_list_closers(account_id, list_id, assigned_at) VALUES (${q(accountId("closer"))}, ${q(`${PREFIX}-pl`)}, ${q(now)}) ON CONFLICT(account_id) DO UPDATE SET list_id = ${q(`${PREFIX}-pl`)}`,
];
/** What the Onboard Player form posts (answers and setup), for the #658 AC4 save. `stale: true` adds the removed `nationality` an old open tab would still send. */
const onboardingPayload = (slot: string, stale: boolean) => ({
  answers: validAnswers({ program: "", firstName: "E657 Verify", lastName: slot[0]!.toUpperCase() + slot.slice(1), playerEmail: emailOf(slot), whatsappNational: "202 555 0147" }),
  setup: { ...emptySetup(), package: "two_window", windows: "Summer 2027", paymentOption: "full", btPrice: "2500", priceRowId: `${PREFIX}-pr-two`, country: "US", expiryPreset: "72h", payerIsPlayer: "yes", ...LETTER_SETUP, passports: "NG, IE", positions: "ST, RW", ...(stale ? { nationality: "American" } : {}) },
});

if (process.argv[1]?.endsWith("fixtures.mts")) {
  const password = process.env.E657_PASSWORD ?? "";
  if (password.length < 16) { console.error("E657_PASSWORD must be at least 16 characters."); process.exit(3); }
  const hash = await hashPassword(password), now = new Date().toISOString();
  const fields: Field[] = process.env.E657_GHL_FIELDS ? JSON.parse(process.env.E657_GHL_FIELDS) : localFields();
  const resetToken = process.env.E657_RESET_TOKEN ?? "";
  if (!/^[a-f0-9]{64}$/.test(resetToken)) { console.error("E657_RESET_TOKEN must be 64 hex characters."); process.exit(3); }
  const create: Record<string, string> = {};
  const join = (list: string[]) => `${list.join(";\n")};`;
  // The admin of a local run; on staging the funds reviewer of #656 only (the seed admin is not one). The closer and the staff account for the denied checks.
  create.admin = join(accountSql("admin", "admin", "active", hash, now, { is_funds_reviewer: 1, is_funds_approver: 1, is_vat_reviewer: 1 }));
  create.closer = join(accountSql("closer", "closer", "active", hash, now));
  // Staff open a player's page only with the CV & Profiles or the Opportunities hub (players.detail); the Players table is the admin's alone (players.list).
  create.staff = join([...accountSql("staff", "staff", "active", hash, now), ...["creatives", "recruitment"].map(hub => `INSERT OR IGNORE INTO user_hub_access (user_id, hub) VALUES (${q(accountId("staff"))}, ${q(hub)})`)]);
  create.pricing = join(priceListSql(now));
  // The payment flow switch, the placeholder bank details and the rates: a local run only. Staging has its own and this skill never changes them.
  if (target === "local") create.settings = `${seedSettingsSql(now)};`;
  // The CV chain: ann (active player), gus (her guardian), dee (invited: no password, CV already For Review, a reset link).
  create.ann = join(cvPlayerSql("ann", "active", hash, now));
  create.gus = join([...accountSql("gus", "parent", "active", hash, now), `INSERT OR REPLACE INTO parent_links (parent_account_id, player_account_id) VALUES (${q(accountId("gus"))}, ${q(accountId("ann"))})`]);
  create.dee = join([...cvPlayerSql("dee", "invited", null, now), ...invitedCvSql("dee", now), ...inviteSql("dee", await tokenHash(resetToken), now)]);
  for (const entry of PLAN_SLOTS) create[entry.slot] = planSql(entry, hash, now);
  create.edit = join(editPlayersSql(fields, now));
  create.cvlinks = join(cvLinkPlayersSql(now));
  const setup = target === "local" ? join([...fields.map(field => `INSERT OR IGNORE INTO ghl_fields (id, field_key, name, data_type, updated_at) VALUES (${q(field.id)},${q(field.fieldKey)},${q(field.name)},${q(field.dataType)},${q(now)})`),
    `INSERT OR IGNORE INTO player_seed (id, apply_id, applied_by, applied_at) VALUES (1, 'e657verify', 'e657verify', ${q(now)})`]) : "";
  const slots = Object.fromEntries(["admin", "closer", "staff", "ann", "gus", "dee", ...PLAN_SLOTS.map(entry => entry.slot), ...EDIT_SLOTS.map(entry => entry.slot)].map(slot => [slot, { accountId: accountId(slot), email: emailOf(slot), name: nameOf(slot), contactId: contactId(slot), submissionId: submissionId(slot) }]));
  const payloads = { fresh: onboardingPayload("nova", false), stale: onboardingPayload("nina", true) };
  const cvlinks = CV_LINK_PLAYERS.map(({ slot, cv }) => ({ slot, cv, contactId: contactId(slot), first: "E657 Verify", last: slot[0]!.toUpperCase() + slot.slice(1), email: emailOf(slot), link: cv === "none" ? "" : driveLink(slot), fileKey: cv === "portal" ? cvFileKey(slot) : null }));
  console.log(JSON.stringify({ slots, create, setup, payloads, cvlinks, partners: PARTNERS.map(([id, name]) => ({ id, name })),
    passwordFor: Object.fromEntries(["admin", "closer", "staff", "ann", "gus", ...PLAN_SLOTS.map(entry => entry.slot)].map(slot => [accountId(slot), setPasswordSql(accountId(slot), hash, `${PREFIX}:${accountId(slot)}`, now)])) }));
}
