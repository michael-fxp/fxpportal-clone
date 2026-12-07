/**
 * Captures the onboarding screen sequence for @fxp/demo-slides (issue #418): every frame in sequence.ts as a full-page screenshot,
 * Player screens at iPhone 11 size (414 x 896) into shots/mobile, staff and System screens at web size (1440px) into shots/web.
 *
 * Safety:
 * - Targets DEMO_BASE_URL (default http://localhost:3000); refuses any non-localhost URL.
 * - Seeds local D1 only (`wrangler d1 execute portal-db-local --local`) with fictional
 *   players and @example.test accounts only.
 * - Blocks all non-GET portal requests except `/api/auth/sign-in` so no button click can
 *   trigger email, WhatsApp, GHL, Zoho or Airwallex traffic.
 * - Intercepts `/api/contacts/suggest` for Step 1 to show a fictional @example.test match
 *   without touching GHL.
 * - Masks bank numbers and set-password tokens and hides local mail-guard notices.
 */
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { launchBrowser } from "./browser";
import { DOM_CLEANUP_SCRIPT, maskSensitiveText } from "./mask";
import { deviceOf, DEVICES, FRAME_COUNT, SEQUENCE, shotPath, type Device } from "./sequence";
import { INDEX_PATH, renderSequences } from "./sequence-html";
import { startStaticServer } from "./server-util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(PKG_ROOT, "../..");
const PORTAL_DIR = path.join(REPO_ROOT, "apps", "portal");
const WELCOME_PDF_DIR = path.join(REPO_ROOT, "apps", "welcome-pdf");
const SHOTS_DIR = path.join(PKG_ROOT, "shots");

const BASE_URL = (process.env.DEMO_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const LOCAL_PASSWORD = process.env.DEMO_SEED_PASSWORD ?? "SlideDeck!2026";
const INVITE_TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

function assertLoopback(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid DEMO_BASE_URL: ${url}`);
  }
  if (!["localhost", "127.0.0.1"].includes(parsed.hostname)) {
    throw new Error(`Refusing non-local DEMO_BASE_URL (${url}). Only localhost or 127.0.0.1 is allowed.`);
  }
}

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 }, key, 256);
  return `pbkdf2-sha256$100000$${hex(salt)}$${hex(bits)}`;
}

async function sha256Hex(value: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

const q = (value: string | number | null): string =>
  value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`;

function runD1Sql(sql: string): void {
  const wrangler = path.join(PORTAL_DIR, "node_modules", ".bin", "wrangler");
  const dir = mkdtempSync(path.join(tmpdir(), "fxp-demo-slides-sql-"));
  const file = path.join(dir, "seed.sql");
  try {
    writeFileSync(file, sql, "utf8");
    execFileSync(wrangler, ["d1", "execute", "portal-db-local", "--local", "--file", file], {
      cwd: PORTAL_DIR,
      stdio: ["ignore", "pipe", "inherit"],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function seedLocalDatabase(): Promise<void> {
  const nowMs = Date.now();
  const iso = (offsetDays = 0) => new Date(nowMs + offsetDays * 86_400_000).toISOString();
  const day = (offsetDays = 0) => iso(offsetDays).slice(0, 10);
  const now = iso(0);
  const passHash = await hashPassword(LOCAL_PASSWORD);
  const inviteTokenHash = await sha256Hex(INVITE_TOKEN);
  const expiresEpoch = Math.floor((nowMs + 30 * 86_400_000) / 1000);
  const createdEpoch = Math.floor(nowMs / 1000);

  const banks = {
    EUR: {
      accountName: "FUTXPERFORM LTD (DEMO)",
      bankName: "Demo Transfer Bank EU",
      accountNumber: "DE00 0000 0000 0000 0000 00",
      routing: "TESTDEFFXXX",
      address: "1 Example Way, Demo City",
    },
    USD: {
      accountName: "FUTXPERFORM LTD (DEMO)",
      bankName: "Demo Transfer Bank US",
      accountNumber: "000000000",
      routing: "000000000",
      address: "1 Example Way, Demo City",
    },
    GBP: {
      accountName: "FUTXPERFORM LTD (DEMO)",
      bankName: "Demo Transfer Bank UK",
      accountNumber: "00000000",
      routing: "00-00-00",
      address: "1 Example Way, Demo City",
    },
  };

  const setting = (key: string, value: string) =>
    `INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES (${q(key)}, ${q(value)}, ${q(now)}, 'slide-seed') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`;

  const cred = (accountId: string) =>
    `INSERT INTO credential(id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES (${q(`slide-cred-${accountId}`)}, ${q(accountId)}, 'credential', ${q(accountId)}, ${q(passHash)}, ${q(now)}, ${q(now)}) ON CONFLICT(userId, providerId) DO UPDATE SET password = excluded.password, updatedAt = excluded.updatedAt;`;

  const accountSql = (
    id: string,
    name: string,
    email: string,
    role: string,
    status = "active",
    flags: { approver?: number; funds?: number; fundsApprover?: number; vat?: number } = {},
  ) =>
    `INSERT INTO account(id, name, email, emailVerified, role, status, password_reset_required, must_change_password, is_player_approver, is_funds_reviewer, is_funds_approver, is_vat_reviewer, createdAt, updatedAt)
     VALUES (${q(id)}, ${q(name)}, ${q(email)}, 1, ${q(role)}, ${q(status)}, 0, 0, ${flags.approver ?? 0}, ${flags.funds ?? 0}, ${flags.fundsApprover ?? 0}, ${flags.vat ?? 0}, ${q(now)}, ${q(now)})
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, email=excluded.email, role=excluded.role, status=excluded.status, is_player_approver=excluded.is_player_approver, is_funds_reviewer=excluded.is_funds_reviewer, is_funds_approver=excluded.is_funds_approver, is_vat_reviewer=excluded.is_vat_reviewer, updatedAt=excluded.updatedAt;`;

  const profileJson = JSON.stringify({
    dateOfBirth: "2004-06-14",
    nationality: "Spain",
    passports: "ES, IT",
    positions: ["ST", "RW"],
    country: "ES",
  });

  const makeAnswers = (first: string, last: string, email: string) =>
    JSON.stringify({
      firstName: first,
      lastName: last,
      program: "Two Window",
      respondentRole: "player",
      playerEmail: email,
      phoneCountry: "es",
      whatsappNational: "600555010",
      consent: true,
    });

  const fxRatesJson = JSON.stringify({ USD: "1.08", GBP: "0.85" });

  const cvAnswers = JSON.stringify({
    name: "Mateo Alvarez",
    position: "ST, RW",
    aboutMe:
      "Direct centre-forward and wide attacker who attacks space behind the back line, presses aggressively from the front, and finishes cleanly with both feet. Seeking regular senior first-team minutes in Northern or Central Europe.",
    personal: {
      dob: "2004-06-14",
      pob: "Valencia, Spain",
      passport: "Spain, Italy",
      currentClub: "CD Ejemplo B",
      height: "181 cm",
      weight: "74 kg",
      foot: "Right",
    },
    contact: { phone: "+34 600 555 010", email: "mateo.cv@example.test" },
    stats: { season: "2025/26", appearances: "28", goals: "16", assists: "7" },
    clubs: [
      { name: "CD Ejemplo B", country: "Spain", years: "2024–2026" },
      { name: "UD Prueba Juvenil A", country: "Spain", years: "2022–2024" },
    ],
    languages: [
      { name: "Spanish", level: "Native" },
      { name: "English", level: "Fluent" },
    ],
    achievementTitle: "Highlights & Honours",
    achievements: ["Top scorer, Regional Liga Grupo 4 (16 goals)", "Team of the Season 2025/26"],
    references: [{ name: "Carlos Coach", role: "Head Coach, CD Ejemplo B", phone: "+34 600 555 019", email: "coach@example.test" }],
    photoFileId: null,
  });

  const clearIds = [
    "slide-sub-unpaid",
    "slide-sub-proof-invoice",
    "slide-sub-proof-review",
    "slide-sub-funds",
    "slide-sub-cv",
    "slide-sub-live",
  ];
  const inSubs = clearIds.map(q).join(", ");
  const clearContacts = [
    "slide-contact-unpaid",
    "slide-contact-proof-invoice",
    "slide-contact-proof-review",
    "slide-contact-funds",
    "slide-contact-cv",
    "slide-contact-live",
    "skipped-slide-unpaid",
    "skipped-slide-proof-invoice",
    "skipped-slide-proof-review",
    "skipped-slide-funds",
    "skipped-slide-cv",
    "skipped-slide-live",
    "slide-contact-vid-1",
    "slide-contact-vid-2",
    "slide-contact-vid-3",
    "slide-contact-vid-4",
    "slide-contact-vid-5",
  ];
  const inContacts = clearContacts.map(q).join(", ");
  const clearAccounts = [
    "slide-admin",
    "slide-closer",
    "slide-editor",
    "slide-invited",
    "slide-unpaid",
    "slide-proof-invoice",
    "slide-proof-review",
    "slide-funds",
    "slide-cv",
    "slide-live",
  ];
  const inAccounts = clearAccounts.map(q).join(", ");

  const listJsonFor = (name: string, positions: string[], passports: string[]) =>
    JSON.stringify({
      name,
      window: "Double",
      passportRegion: "EU",
      passportCountry: passports,
      positions,
      partners: [],
      cvUrl: "",
      videoUrl: "",
      tmUrl: "",
      preferredCountries: ["SE", "NO", "DE"],
      club: "CD Ejemplo B",
      paymentPlan: "full",
      dateOfBirth: "2004-06-14",
    });

  const statements: string[] = [
    // Clean prior slide-seed rows
    `DELETE FROM player_video_events WHERE video_id LIKE 'slide-vid-%';`,
    `DELETE FROM player_videos WHERE id LIKE 'slide-vid-%';`,
    `DELETE FROM player_cv_events WHERE contact_id IN (${inContacts});`,
    `DELETE FROM player_cv_answers WHERE contact_id IN (${inContacts});`,
    `DELETE FROM player_cv_versions WHERE contact_id IN (${inContacts});`,
    `DELETE FROM player_cvs WHERE contact_id IN (${inContacts});`,
    `DELETE FROM player_stages WHERE account_id IN (${inAccounts});`,
    `DELETE FROM player_tasks WHERE submission_id IN (${inSubs});`,
    `DELETE FROM invoice_details WHERE submission_id IN (${inSubs});`,
    `DELETE FROM plan_payments WHERE submission_id IN (${inSubs});`,
    `DELETE FROM plan_events WHERE submission_id IN (${inSubs});`,
    `DELETE FROM plan_pathway WHERE submission_id IN (${inSubs});`,
    `DELETE FROM payment_plan_extras WHERE submission_id IN (${inSubs});`,
    `DELETE FROM payment_plans WHERE submission_id IN (${inSubs});`,
    `DELETE FROM onboarding_submissions WHERE id IN (${inSubs});`,
    `DELETE FROM player_contacts WHERE contact_id IN (${inContacts});`,
    `DELETE FROM invitations WHERE id LIKE 'slide-inv-%';`,
    `DELETE FROM auth_tokens WHERE account_id IN (${inAccounts});`,
    `DELETE FROM session WHERE userId IN (${inAccounts});`,
    `DELETE FROM opportunities WHERE id LIKE 'slide-opp-%';`,
    `DELETE FROM results WHERE id LIKE 'slide-res-%';`,
    `DELETE FROM window_dates WHERE id LIKE 'slide-wd-%';`,
    // Local D1 only: reset the sign-in throttle buckets so repeated capture runs do not hit the portal's 15-minute 429.
    `DELETE FROM auth_rate_limits;`,

    // Settings (new payment flow on, placeholder banks, shortlist on)
    setting("payment_flow_v2", "on"),
    setting("shortlist_v1", "on"),
    ...Object.entries(banks).map(([ccy, details]) => setting(`bank:${ccy}`, JSON.stringify(details))),
    setting("fx:USD", "1.08"),
    setting("fx:GBP", "0.85"),

    // Staff & Closer accounts
    accountSql("slide-admin", "Alex Admin", "slide-admin@example.test", "admin", "active", {
      approver: 1,
      funds: 1,
      fundsApprover: 1,
      vat: 1,
    }),
    cred("slide-admin"),
    accountSql("slide-closer", "Casey Closer", "slide-closer@example.test", "closer", "active"),
    cred("slide-closer"),
    `INSERT OR IGNORE INTO user_hub_access(user_id, hub) VALUES ('slide-closer', 'closers');`,
    `INSERT OR REPLACE INTO price_list_closers(account_id, list_id, assigned_at, assigned_by) VALUES ('slide-closer', 'pl-main', ${q(now)}, 'slide-admin');`,
    accountSql("slide-editor", "Sam Editor", "slide-editor@example.test", "staff", "active"),
    cred("slide-editor"),
    `INSERT OR IGNORE INTO user_hub_access(user_id, hub) VALUES ('slide-editor', 'highlight_editors');`,

    // Window date + fictional Results + Opportunities (populates Unpaid Home & Live Home)
    `INSERT INTO window_dates(id, country, window_name, opens_on, closes_on, status, created_at, updated_at, updated_by)
     VALUES ('slide-wd-1', 'ALL', 'Winter', ${q(day(42))}, ${q(day(72))}, 'confirmed', ${q(now)}, ${q(now)}, 'slide-admin');`,
    `INSERT INTO results(id, label, country, level_tier, outcome, result_month, permission_confirmed, permission_confirmed_at, permission_confirmed_by, created_at, updated_at, route_from, route_to, level_tag)
     VALUES
       ('slide-res-1', 'Lucas M. (ST)', 'SE', 'Semi pro', 'signed_paid', '2026-08', 1, ${q(now)}, 'slide-admin', ${q(now)}, ${q(now)}, 'western_europe', 'scandinavia', 'Semi pro'),
       ('slide-res-2', 'Diego R. (RW)', 'NO', 'Low pro', 'trial', '2026-09', 1, ${q(now)}, 'slide-admin', ${q(now)}, ${q(now)}, 'western_europe', 'scandinavia', 'Low pro');`,
    `INSERT INTO opportunities(id, country, level_tier, position, kind, opportunity_on, passport, created_at, created_by, updated_at, updated_by, status, division, positions_json, age_min, age_max, timing)
     VALUES
       ('slide-opp-1', 'SE', 'Semi pro', 'ST', 'trial', ${q(day(20))}, 'eu', ${q(now)}, 'slide-admin', ${q(now)}, 'slide-admin', 'open', 'Division 2', '["ST","RW"]', 18, 26, 'Winter 2027'),
       ('slide-opp-2', 'NO', 'Low pro', 'RW', 'signing', ${q(day(25))}, 'any', ${q(now)}, 'slide-admin', ${q(now)}, 'slide-admin', 'open', '2. divisjon', '["RW","ST"]', 18, 25, 'Winter 2027'),
       ('slide-opp-3', 'DE', 'Semi pro', 'ST', 'trial', ${q(day(30))}, 'eu', ${q(now)}, 'slide-admin', ${q(now)}, 'slide-admin', 'open', 'Oberliga', '["ST"]', 19, 27, 'Winter 2027');`,

    // Step 4: Invited player (Set password)
    accountSql("slide-invited", "Mateo Alvarez", "mateo.invited@example.test", "player", "invited"),
    `INSERT INTO invitations(id, user_id, token_hash, expires_at, created_at, sent_at)
     VALUES ('slide-inv-1', 'slide-invited', ${q(inviteTokenHash)}, datetime(${expiresEpoch}, 'unixepoch'), ${q(now)}, ${q(now)});`,
    `INSERT INTO auth_tokens(token_hash, account_id, kind, expires_at, created_at)
     VALUES (${q(inviteTokenHash)}, 'slide-invited', 'invite', ${expiresEpoch}, ${createdEpoch});`,

    // Step 5 & 6: Unpaid player (Unpaid Home + Payment wizard)
    accountSql("slide-unpaid", "Mateo Alvarez", "mateo.unpaid@example.test", "player", "active"),
    cred("slide-unpaid"),
    `INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version)
     VALUES ('slide-sub-unpaid', ${q(iso(-1))}, ${q(iso(-1))}, ${q(now)}, 'mateo.unpaid@example.test', ${q(makeAnswers("Mateo", "Alvarez", "mateo.unpaid@example.test"))}, '[]', 'awaiting_payment', 1, 'slide-closer@example.test', 'slide-closer', 'slide-unpaid', 'skipped-slide-unpaid', 2);`,
    `INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, split_first_minor, split_second_minor, offer_expires_on, offer_expires_time, offer_zone, offer_deadline_at, country, settlement_currency, fx_rates_json, payer_name, payer_email, payer_whatsapp, activated_at, letter_sent_at, invite_sent_at, profile_json, price_list_name, playing_level, created_at, updated_at)
     VALUES ('slide-sub-unpaid', 'SLD56U', 'FXP-SLD56U', 'two_window', 'Winter 2027 and Summer 2027', 'split', 260000, 250000, 0, 160000, 100000, ${q(day(3))}, '23:59', 'Europe/Madrid', ${q(iso(3))}, 'ES', 'EUR', ${q(fxRatesJson)}, 'Mateo Alvarez', 'mateo.unpaid@example.test', '+34600555010', ${q(iso(-1))}, ${q(iso(-1))}, ${q(iso(-1))}, ${q(profileJson)}, 'Main', 'Semi pro', ${q(iso(-1))}, ${q(now)});`,
    `INSERT INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version, one_window_minor, two_window_minor, created_at, updated_at)
     VALUES ('slide-sub-unpaid', 'committed_two', 0, '2027-01', 'Semi pro', 'senior_minutes', 6, 'Low pro', 'step_up', 'two_only', 160000, 250000, ${q(iso(-1))}, ${q(now)});`,
    `INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, contact_json)
     VALUES ('skipped-slide-unpaid', 'Mateo', 'Alvarez', 'mateo.unpaid@example.test', 'onboarding', ${q(listJsonFor("Mateo Alvarez", ["ST", "RW"], ["ES", "IT"]))}, 'portal-approval', ${q(now)}, ${q(now)}, '{}');`,

    // Step 7: Proof uploaded, Invoice details gate pending
    accountSql("slide-proof-invoice", "Mateo Alvarez", "mateo.proof@example.test", "player", "active"),
    cred("slide-proof-invoice"),
    `INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version)
     VALUES ('slide-sub-proof-invoice', ${q(iso(-2))}, ${q(iso(-2))}, ${q(now)}, 'mateo.proof@example.test', ${q(makeAnswers("Mateo", "Alvarez", "mateo.proof@example.test"))}, '[]', 'proof_uploaded', 1, 'slide-closer@example.test', 'slide-closer', 'slide-proof-invoice', 'skipped-slide-proof-invoice', 2);`,
    `INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, fx_rates_json, payer_name, payer_email, payer_whatsapp, activated_at, letter_sent_at, invite_sent_at, terms_accepted_at, terms_version, profile_json, price_list_name, created_at, updated_at)
     VALUES ('slide-sub-proof-invoice', 'SLD7PR', 'FXP-SLD7PR', 'two_window', 'Winter 2027 and Summer 2027', 'full', 250000, 250000, 0, ${q(day(3))}, 'ES', 'EUR', ${q(fxRatesJson)}, 'Mateo Alvarez', 'mateo.proof@example.test', '+34600555010', ${q(iso(-2))}, ${q(iso(-2))}, ${q(iso(-2))}, ${q(iso(-1))}, '2026-11', ${q(profileJson)}, 'Main', ${q(iso(-2))}, ${q(now)});`,
    `INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at, declared_currency)
     VALUES ('slide-pp-7', 'slide-sub-proof-invoice', 1, ${q(iso(-1))}, ${q(iso(-1))}, 'EUR');`,
    `INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, contact_json)
     VALUES ('skipped-slide-proof-invoice', 'Mateo', 'Alvarez', 'mateo.proof@example.test', 'onboarding', ${q(listJsonFor("Mateo Alvarez", ["ST", "RW"], ["ES", "IT"]))}, 'portal-approval', ${q(now)}, ${q(now)}, '{}');`,

    // Step 8: Proof uploaded awaiting Funds Reviewer on /approvals/slide-sub-proof-review
    accountSql("slide-proof-review", "Sofia Morales", "sofia.morales@example.test", "player", "active"),
    cred("slide-proof-review"),
    `INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version)
     VALUES ('slide-sub-proof-review', ${q(iso(-2))}, ${q(iso(-2))}, ${q(now)}, 'sofia.morales@example.test', ${q(makeAnswers("Sofia", "Morales", "sofia.morales@example.test"))}, '[]', 'proof_uploaded', 1, 'slide-closer@example.test', 'slide-closer', 'slide-proof-review', 'skipped-slide-proof-review', 2);`,
    `INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, fx_rates_json, payer_name, payer_email, payer_whatsapp, activated_at, letter_sent_at, invite_sent_at, terms_accepted_at, terms_version, profile_json, price_list_name, created_at, updated_at)
     VALUES ('slide-sub-proof-review', 'SLD8FR', 'FXP-SLD8FR', 'two_window', 'Winter 2027 and Summer 2027', 'full', 250000, 250000, 0, ${q(day(4))}, 'GB', 'GBP', ${q(fxRatesJson)}, 'Sofia Morales', 'sofia.morales@example.test', '+447700900123', ${q(iso(-2))}, ${q(iso(-2))}, ${q(iso(-2))}, ${q(iso(-1))}, '2026-11', ${q(profileJson)}, 'Main', ${q(iso(-2))}, ${q(now)});`,
    `INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at, declared_currency)
     VALUES ('slide-pp-8', 'slide-sub-proof-review', 1, ${q(iso(-1))}, ${q(iso(-1))}, 'GBP');`,
    `INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at)
     VALUES ('slide-sub-proof-review', 'slide-proof-review', 'Sofia Morales', '14 Demo Road', 'Testborough', 'TE1 1ST', 'GB', 'sofia.morales@example.test', 'Confirmed', ${q(iso(-1))});`,
    `INSERT INTO plan_events(id, submission_id, at, kind, detail_json)
     VALUES ('slide-ev-8', 'slide-sub-proof-review', ${q(iso(-1))}, 'proof_uploaded', '{"currency":"GBP"}');`,
    `INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, contact_json)
     VALUES ('skipped-slide-proof-review', 'Sofia', 'Morales', 'sofia.morales@example.test', 'onboarding', ${q(listJsonFor("Sofia Morales", ["CM"], ["GB"]))}, 'portal-approval', ${q(now)}, ${q(now)}, '{}');`,

    // Step 9: Funds received -> You're in
    accountSql("slide-funds", "Mateo Alvarez", "mateo.funds@example.test", "player", "active"),
    cred("slide-funds"),
    `INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version)
     VALUES ('slide-sub-funds', ${q(iso(-4))}, ${q(iso(-4))}, ${q(now)}, 'mateo.funds@example.test', ${q(makeAnswers("Mateo", "Alvarez", "mateo.funds@example.test"))}, '[]', 'funds_received', 1, 'slide-closer@example.test', 'slide-closer', 'slide-funds', 'skipped-slide-funds', 2);`,
    `INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, fx_rates_json, payer_name, payer_email, payer_whatsapp, activated_at, letter_sent_at, invite_sent_at, terms_accepted_at, terms_version, funds_received_at, funds_received_by, first_funds_on, paid_in_full_at, welcome_sent_at, profile_json, price_list_name, created_at, updated_at)
     VALUES ('slide-sub-funds', 'SLD9IN', 'FXP-SLD9IN', 'two_window', 'Winter 2027 and Summer 2027', 'full', 250000, 250000, 0, ${q(day(3))}, 'ES', 'EUR', ${q(fxRatesJson)}, 'Mateo Alvarez', 'mateo.funds@example.test', '+34600555010', ${q(iso(-4))}, ${q(iso(-4))}, ${q(iso(-4))}, ${q(iso(-3))}, '2026-11', ${q(iso(-1))}, 'slide-admin', ${q(day(-1))}, ${q(iso(-1))}, ${q(iso(-1))}, ${q(profileJson)}, 'Main', ${q(iso(-4))}, ${q(now)});`,
    `INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at, method, amount_minor, received_on, recorded_at, checked_at, declared_currency)
     VALUES ('slide-pp-9', 'slide-sub-funds', 1, ${q(iso(-2))}, ${q(iso(-2))}, 'bank_transfer', 250000, ${q(day(-1))}, ${q(iso(-1))}, ${q(iso(-1))}, 'EUR');`,
    `INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at)
     VALUES ('slide-sub-funds', 'slide-funds', 'Mateo Alvarez', '22 Calle Ejemplo', 'Valencia', '46001', 'ES', 'mateo.funds@example.test', 'Confirmed', ${q(iso(-2))});`,
    `INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at)
     VALUES ('slide-sub-funds', ${q(iso(-1))});`,
    `INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, contact_json)
     VALUES ('skipped-slide-funds', 'Mateo', 'Alvarez', 'mateo.funds@example.test', 'onboarding', ${q(listJsonFor("Mateo Alvarez", ["ST", "RW"], ["ES", "IT"]))}, 'portal-approval', ${q(now)}, ${q(now)}, '{}');`,

    // Step 10: CV submitted -> admin CV Review (/cv-review/skipped-slide-cv)
    accountSql("slide-cv", "Mateo Alvarez", "mateo.cv@example.test", "player", "active"),
    cred("slide-cv"),
    `INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version)
     VALUES ('slide-sub-cv', ${q(iso(-5))}, ${q(iso(-5))}, ${q(now)}, 'mateo.cv@example.test', ${q(makeAnswers("Mateo", "Alvarez", "mateo.cv@example.test"))}, '[]', 'funds_received', 1, 'slide-closer@example.test', 'slide-closer', 'slide-cv', 'skipped-slide-cv', 2);`,
    `INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, activated_at, letter_sent_at, invite_sent_at, terms_accepted_at, terms_version, funds_received_at, funds_received_by, first_funds_on, paid_in_full_at, profile_json, created_at, updated_at)
     VALUES ('slide-sub-cv', 'SLD10C', 'FXP-SLD10C', 'two_window', 'Winter 2027 and Summer 2027', 'full', 250000, 250000, 0, ${q(day(3))}, 'ES', 'EUR', 'Mateo Alvarez', 'mateo.cv@example.test', '+34600555010', ${q(iso(-5))}, ${q(iso(-5))}, ${q(iso(-5))}, ${q(iso(-4))}, '2026-11', ${q(iso(-3))}, 'slide-admin', ${q(day(-3))}, ${q(iso(-3))}, ${q(profileJson)}, ${q(iso(-5))}, ${q(now)});`,
    `INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at)
     VALUES ('slide-sub-cv', 'slide-cv', 'Mateo Alvarez', '22 Calle Ejemplo', 'Valencia', '46001', 'ES', 'mateo.cv@example.test', 'Confirmed', ${q(iso(-4))});`,
    `INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, contact_json)
     VALUES ('skipped-slide-cv', 'Mateo', 'Alvarez', 'mateo.cv@example.test', 'onboarding', ${q(listJsonFor("Mateo Alvarez", ["ST", "RW"], ["ES", "IT"]))}, 'portal-approval', ${q(now)}, ${q(now)}, '{}');`,
    `INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, created_at, updated_at)
     VALUES ('skipped-slide-cv', 'slide-cv', 'Mateo Alvarez', 'generated', 'for_review', ${q(iso(-2))}, ${q(now)});`,
    `INSERT INTO player_cv_answers(contact_id, answers, revision, submitted_answers, submitted_revision, submission_id, portal_flow, submitted_at, updated_at)
     VALUES ('skipped-slide-cv', ${q(cvAnswers)}, 1, ${q(cvAnswers)}, 1, 'slide-cv-sub-1', 1, ${q(iso(-1))}, ${q(now)});`,
    `INSERT INTO player_cv_events(contact_id, actor_account_id, from_status, to_status, note, created_at)
     VALUES ('skipped-slide-cv', 'slide-cv', 'form_sent', 'for_review', 'Submitted via portal CV form.', ${q(iso(-1))});`,

    // Step 11: Video highlights pipeline across admin & editor boards (/video)
    `INSERT INTO player_videos(id, ghl_contact_id, player_name, status, assigned_editor_id, assigned_at, on_screen_label, clip_note, revision_count, created_at, updated_at)
     VALUES
       ('slide-vid-1', 'slide-contact-vid-1', 'Mateo Alvarez', 'admin_review', NULL, NULL, 'Mateo Alvarez · ST / RW · 2004', '3 match clips (3:45 total)', 0, ${q(iso(-1))}, ${q(now)}),
       ('slide-vid-2', 'slide-contact-vid-2', 'Liam Novak', 'ready_for_editing', 'slide-editor', ${q(iso(-1))}, 'Liam Novak · CB · 2003', 'Full-match footage + 2 highlight reels', 0, ${q(iso(-2))}, ${q(now)}),
       ('slide-vid-3', 'slide-contact-vid-3', 'Noah Lindholm', 'editing', 'slide-editor', ${q(iso(-3))}, 'Noah Lindholm · CM · 2005', 'Priority winter window cut', 0, ${q(iso(-3))}, ${q(now)}),
       ('slide-vid-4', 'slide-contact-vid-4', 'Sofia Morales', 'final_review', 'slide-editor', ${q(iso(-4))}, 'Sofia Morales · CM · 2004', 'Final cut uploaded for check', 0, ${q(iso(-4))}, ${q(now)}),
       ('slide-vid-5', 'slide-contact-vid-5', 'Tomas Vega', 'player_review', 'slide-editor', ${q(iso(-5))}, 'Tomas Vega · GK · 2002', 'Waiting on player approval', 1, ${q(iso(-5))}, ${q(now)});`,

    // Step 12: Live activated player (CV + Video approved, club outreach active, Market + Opportunities unlocked)
    accountSql("slide-live", "Mateo Alvarez", "mateo.live@example.test", "player", "active"),
    cred("slide-live"),
    `INSERT INTO onboarding_submissions(id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version)
     VALUES ('slide-sub-live', ${q(iso(-14))}, ${q(iso(-14))}, ${q(now)}, 'mateo.live@example.test', ${q(makeAnswers("Mateo", "Alvarez", "mateo.live@example.test"))}, '[]', 'funds_received', 1, 'slide-closer@example.test', 'slide-closer', 'slide-live', 'skipped-slide-live', 2);`,
    `INSERT INTO payment_plans(submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, activated_at, letter_sent_at, invite_sent_at, terms_accepted_at, terms_version, funds_received_at, funds_received_by, first_funds_on, paid_in_full_at, welcome_sent_at, youre_in_seen_at, profile_json, playing_level, created_at, updated_at)
     VALUES ('slide-sub-live', 'SLD12L', 'FXP-SLD12L', 'two_window', 'Winter 2027 and Summer 2027', 'full', 250000, 250000, 0, ${q(day(-7))}, 'ES', 'EUR', 'Mateo Alvarez', 'mateo.live@example.test', '+34600555010', ${q(iso(-14))}, ${q(iso(-14))}, ${q(iso(-14))}, ${q(iso(-13))}, '2026-11', ${q(iso(-12))}, 'slide-admin', ${q(day(-12))}, ${q(iso(-12))}, ${q(iso(-12))}, ${q(iso(-11))}, ${q(profileJson)}, 'Semi pro', ${q(iso(-14))}, ${q(now)});`,
    `INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at, method, amount_minor, received_on, recorded_at, checked_at, declared_currency)
     VALUES ('slide-pp-12', 'slide-sub-live', 1, ${q(iso(-13))}, ${q(iso(-13))}, 'bank_transfer', 250000, ${q(day(-12))}, ${q(iso(-12))}, ${q(iso(-12))}, 'EUR');`,
    `INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at)
     VALUES ('slide-sub-live', 'slide-live', 'Mateo Alvarez', '22 Calle Ejemplo', 'Valencia', '46001', 'ES', 'mateo.live@example.test', 'Confirmed', ${q(iso(-13))});`,
    `INSERT INTO player_tasks(submission_id, account_id, task, completed_at, detail_json)
     VALUES
       ('slide-sub-live', 'slide-live', 'welcome_video', ${q(iso(-11))}, '{}'),
       ('slide-sub-live', 'slide-live', 'confirm_details', ${q(iso(-11))}, '{}');`,
    `INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, approved_at, created_at, updated_at)
     VALUES ('skipped-slide-live', 'slide-live', 'Mateo Alvarez', 'generated', 'approved', ${q(iso(-3))}, ${q(iso(-10))}, ${q(iso(-3))});`,
    `INSERT INTO player_videos(id, ghl_contact_id, player_name, status, assigned_editor_id, assigned_at, on_screen_label, clip_note, revision_count, approved_at, created_at, updated_at)
     VALUES ('slide-vid-live', 'skipped-slide-live', 'Mateo Alvarez', 'done', 'slide-editor', ${q(iso(-8))}, 'Mateo Alvarez · ST / RW · 2004', 'Approved highlight reel', 0, ${q(iso(-2))}, ${q(iso(-9))}, ${q(iso(-2))});`,
    `INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at, profile_live_at, live_seen_at)
     VALUES ('slide-sub-live', ${q(iso(-12))}, ${q(iso(-2))}, ${q(iso(-2))});`,
    `INSERT INTO player_stages(account_id, stage, set_at, set_by)
     VALUES ('slide-live', 1, ${q(iso(-2))}, 'slide-admin');`,
    `INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at, contact_json)
     VALUES ('skipped-slide-live', 'Mateo', 'Alvarez', 'mateo.live@example.test', 'active', ${q(listJsonFor("Mateo Alvarez", ["ST", "RW"], ["ES", "IT"]))}, 'portal-approval', ${q(now)}, ${q(now)}, '{}');`,
  ];

  runD1Sql(statements.join("\n"));
}

/**
 * A read-only stand-in for GHL on 127.0.0.1:4976 that serves the fictional seed players, so the player pages load.
 * Start the portal with GHL_API_BASE=http://127.0.0.1:4976 (the portal accepts only a loopback address there). Every write gets 405.
 */
const GHL_STUB_PORT = Number(process.env.DEMO_GHL_STUB_PORT ?? 4976);
const STUB_PLAYERS: Record<string, [string, string, string]> = {
  "skipped-slide-unpaid": ["Mateo", "Alvarez", "mateo.unpaid@example.test"],
  "skipped-slide-proof-invoice": ["Mateo", "Alvarez", "mateo.proof@example.test"],
  "skipped-slide-proof-review": ["Sofia", "Morales", "sofia.morales@example.test"],
  "skipped-slide-funds": ["Mateo", "Alvarez", "mateo.funds@example.test"],
  "skipped-slide-cv": ["Mateo", "Alvarez", "mateo.cv@example.test"],
  "skipped-slide-live": ["Mateo", "Alvarez", "mateo.live@example.test"],
};

function startGhlStub(): Promise<Server> {
  const contact = (id: string) => {
    const [firstName, lastName, email] = STUB_PLAYERS[id];
    return { id, type: "customer", contactName: `${firstName} ${lastName}`, firstName, lastName, email, dateOfBirth: "2004-06-14", tags: [], customFields: [] };
  };
  const server = createServer((req, res) => {
    const pathOnly = (req.url ?? "/").split("?")[0];
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    req.resume();
    req.on("end", () => {
      const read = req.method === "GET" || req.method === "HEAD" || (req.method === "POST" && pathOnly === "/contacts/search");
      if (!read) return reply(405, { error: "This stub refuses writes." });
      if (pathOnly.startsWith("/locations/")) return reply(200, { customFields: [] });
      if (pathOnly === "/contacts/search") return reply(200, { contacts: [], total: 0 });
      if (pathOnly === "/contacts/search/duplicate") return reply(200, { contact: null });
      const id = decodeURIComponent(pathOnly.replace(/^\/contacts\//, ""));
      return STUB_PLAYERS[id] ? reply(200, { contact: contact(id) }) : reply(400, { error: "Unknown contact." });
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(GHL_STUB_PORT, "127.0.0.1", () => resolve(server));
  });
}

type Issue = { kind: "console" | "pageerror" | "http" | "requestfailed"; url: string; text: string };
const issues: Issue[] = [];

/** Records console errors, page errors, HTTP 4xx/5xx and failed requests (not the ones this script blocks on purpose) for the QA summary. */
function watch(page: Page): void {
  page.on("console", msg => { if (msg.type() === "error") issues.push({ kind: "console", url: page.url(), text: maskSensitiveText(msg.text()).slice(0, 300) }); });
  page.on("pageerror", err => issues.push({ kind: "pageerror", url: page.url(), text: maskSensitiveText(err.message).slice(0, 300) }));
  page.on("response", res => { if (res.status() >= 400) issues.push({ kind: "http", url: maskSensitiveText(res.url()), text: `${res.request().method()} ${res.status()}` }); });
  page.on("requestfailed", req => {
    const reason = req.failure()?.errorText ?? "failed";
    if (/BLOCKED_BY_CLIENT|blockedbyclient|ERR_ABORTED/i.test(reason)) return;
    issues.push({ kind: "requestfailed", url: maskSensitiveText(req.url()), text: `${req.method()} ${reason}` });
  });
}

function contextOptions(device: Device) {
  const { viewport, isMobile } = DEVICES[device];
  return { viewport, isMobile, hasTouch: isMobile, colorScheme: "dark" as const, deviceScaleFactor: 2 };
}

async function createSafeContext(browser: Browser, device: Device): Promise<BrowserContext> {
  const context = await browser.newContext(contextOptions(device));
  await context.addInitScript(DOM_CLEANUP_SCRIPT);
  context.on("page", watch);
  await context.route("**/*", async route => {
    const req = route.request();
    const url = req.url();
    const method = req.method();
    // Allow sign-in POSTs and all GET/HEAD requests to localhost only
    if (method !== "GET" && method !== "HEAD") {
      if (url.startsWith(BASE_URL) && url.includes("/api/auth/sign-in")) {
        await route.continue();
        return;
      }
      await route.abort("blockedbyclient");
      return;
    }
    await route.continue();
  });
  return context;
}

async function signIn(page: Page, email: string, attempt = 1): Promise<void> {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
  // The dev server can reload a page while it compiles it for the first time; try again.
  const res = await page.evaluate(
    async ({ email: userEmail, password }) => {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: userEmail, password }),
      });
      return { ok: response.ok, status: response.status, text: await response.text() };
    },
    { email, password: LOCAL_PASSWORD },
  ).catch(async (err: unknown) => {
    if (attempt >= 3 || !/context was destroyed/i.test(String(err))) throw err;
    await page.waitForTimeout(2000);
    return null;
  });
  if (res === null) return signIn(page, email, attempt + 1);
  if (!res.ok) {
    throw new Error(`Sign-in failed for ${email}: HTTP ${res.status} ${res.text}`);
  }
}

let captured = 0;

/**
 * Saves frame `index` of `step` as a full-page screenshot (bank numbers and tokens masked), but only in the size its role is shown at
 * (Player on an iPhone 11, staff and System on the web): at the other size it does nothing.
 */
async function snap(page: Page, device: Device, step: number, index: number, opts: { fullPage?: boolean } = {}): Promise<void> {
  const frame = SEQUENCE[step]?.[index];
  if (!frame) throw new Error(`No frame ${index} for step ${step} in sequence.ts`);
  if (deviceOf(frame) !== device) return;
  await page.evaluate(DOM_CLEANUP_SCRIPT);
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(300);
  const rel = shotPath(step, index, frame);
  await page.screenshot({ path: path.join(PKG_ROOT, rel), fullPage: opts.fullPage ?? true });
  captured++;
  console.log(`  captured ${rel}`);
}

/**
 * Generates Step 3 (Acceptance Letter email + Acceptance Letter PDF preview) completely
 * offline using the portal's real letterMail() template and welcome-pdf's real renderLetterPdf().
 */
async function captureStep3LetterAndPdf(browser: Browser, device: Device): Promise<void> {
  const tempDir = mkdtempSync(path.join(tmpdir(), "fxp-demo-slides-letter-"));
  try {
    const portalTsx = path.join(PORTAL_DIR, "node_modules", ".bin", "tsx");
    const emailHtml = execFileSync(
      portalTsx,
      [
        "-e",
        `
        import { letterMail } from "./src/lib/payment-flow-mail";
        const mail = letterMail({
          to: "mateo.alvarez@example.test",
          playerName: "Mateo Alvarez",
          firstName: "Mateo",
          package: "two_window",
          windows: "Winter 2027 and Summer 2027",
          offerExpiresOn: "2026-12-08",
          deadlineOn: "2026-12-08",
          reference: "FXP-SLD56U",
          paymentOption: "split",
          btPriceMinor: 260000,
          standardPriceMinor: 250000,
          savingMinor: 0,
          splitFirstMinor: 160000,
          splitSecondMinor: 100000,
          splitDueDate: "2027-01-05",
          firstFundsOn: null,
          baseUrl: ${JSON.stringify(BASE_URL)},
          copy: false,
          setPasswordUrl: ${JSON.stringify(`${BASE_URL}/accept-invite?token=${INVITE_TOKEN}`)},
        });
        process.stdout.write(JSON.stringify({ subject: mail.subject, html: mail.html }));
        `,
      ],
      { cwd: PORTAL_DIR, encoding: "utf8" },
    );
    const parsedMail = JSON.parse(emailHtml) as { subject: string; html: string };

    const welcomeTsx = path.join(WELCOME_PDF_DIR, "node_modules", ".bin", "tsx");
    const pdfBase64 = execFileSync(
      welcomeTsx,
      [
        "-e",
        `
        import { renderLetterPdf } from "./src/render-letter";
        (async () => {
        const bytes = await renderLetterPdf({
          issuedOn: "04/12/2026",
          reference: "FXP-SLD56U",
          headlineName: "Mateo",
          strategyCallOn: "04/12/2026",
          packageLabel: "Two Window Pathway",
          windows: "Winter 2027 and Summer 2027",
          goal: "Play regular senior football in Northern or Central Europe and step up inside two transfer windows.",
          playingLevel: "Semi pro",
          playingLevelDetail: "Spanish regional senior football",
          pathway: "Window one secures senior minutes and footage; window two uses them to step up a level.",
          opening: "You want regular senior football abroad and a clear route up within two windows. Right now you have the game film and passport eligibility, and need direct club introductions.",
          included: [
            "Personalised FXP CV built with the team",
            "Edited highlight reel ready for clubs",
            "Direct club outreach across target regions",
          ],
          includedTwoWindow: [
            "Profile rebuild between Window 1 and Window 2",
            "Two consecutive transfer windows of outreach",
          ],
          guaranteeIntro: "Our club opportunity guarantee covers every agreed transfer window.",
          guarantee: [
            "Guaranteed club opportunities across both agreed transfer windows.",
          ],
          header: { letterRef: "FXP-SLD56U", fullName: "Mateo Alvarez", closerName: "Casey Closer", closerFirstName: "Casey" },
          player: { player: "Mateo Alvarez", position: "ST, RW", email: "mateo.alvarez@example.test", whatsapp: "+34 600 555 010", basedIn: "Spain", passports: "Spain, Italy" },
          struggleRows: [
            { found: "Strong performances not reaching decision-makers at overseas clubs.", fix: "We build your FXP CV and highlights reel and present you directly to club directors and scouts." },
          ],
          pathwaySection: {
            version: "two_only",
            headline: "YOUR TWO WINDOW PATHWAY",
            intro: "Two consecutive transfer windows designed to build momentum and move up.",
            steps: [
              { label: "NOW", level: "SEMI PRO", why: "Current baseline" },
              { label: "WINDOW 1 · JANUARY 2027", level: "SEMI PRO", why: "Secure senior minutes abroad" },
              { label: "WINDOW 2 · JULY 2027", level: "LOW PRO", why: "Step up with verified club feedback" },
            ],
            coverage: [{ label: "TWO WINDOW", text: "Covers Window 1 and Window 2" }],
            cards: [{ label: "TWO WINDOW PATHWAY", price: "€2,500.00", anchor: "€3,200.00", keep: "You keep €700.00", note: "Or split: €1,600.00 now + €1,000.00 later" }],
            extras: ["Profile rebuild between windows", "Two transfer windows of outreach"],
            quote: "Two windows give clubs proof and give you leverage.",
            quoteBy: "Jay · FUTXPERFORM",
          },
          guaranteeSection: {
            rows: [{ label: "Two Window", text: "Guaranteed club opportunities across both agreed windows." }],
            note: "Every opportunity is a real trial or signing request from a club.",
          },
          payment: {
            pathway: "Two Window Pathway",
            investment: "€2,600.00",
            youPay: "",
            rateOn: "",
            planLine: "Split: €1,600.00 now, then €1,000.00 later",
            planNote: "Once your CV and highlight video are approved, we start presenting you to clubs.",
          },
          nextSteps: {
            window: "Winter 2027 and Summer 2027",
            heldUntil: "Tuesday 8 December 2026 at 23:59",
            reopen: "If your offer expires, you can request one 24-hour reopen in the portal.",
          },
          plan: {
            kind: "split",
            lines: [
              { amount: "€1,600.00", when: "now" },
              { amount: "€1,000.00", when: "due 28 days after first payment" },
            ],
            payInFull: { amount: "€2,500.00", save: "€100.00" },
          },
          pay: null,
          termsUrl: "https://portal.example.test/terms",
          heldUntil: "08/12/2026, 23:59 Europe/Madrid",
          caseStudy: null,
        });
        process.stdout.write(Buffer.from(bytes).toString("base64"));
        })();
        `,
      ],
      { cwd: WELCOME_PDF_DIR, encoding: "utf8" },
    );

    const pdfPath = path.join(tempDir, "letter.pdf");
    writeFileSync(pdfPath, Buffer.from(pdfBase64, "base64"));
    const safeEmailHtml = maskSensitiveText(parsedMail.html).replaceAll(BASE_URL, BASE_URL);
    writeFileSync(path.join(tempDir, "email.html"), safeEmailHtml, "utf8");

    const fromDesignSystem = createRequire(path.join(REPO_ROOT, "apps", "shared", "design-system", "package.json"));
    const fromReactPdf = createRequire(fromDesignSystem.resolve("react-pdf"));
    const pdfjsDir = path.join(path.dirname(fromReactPdf.resolve("pdfjs-dist/package.json")), "build");
    const pdfHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #1f1f1f; padding: 16px; display: flex; flex-direction: column; align-items: center; gap: 16px; }
  canvas { width: 100%; max-width: 900px; height: auto; border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); }
</style>
</head>
<body>
  <script type="module">
    try {
      const pdfjsLib = await import("/pdfjs/pdf.min.mjs");
      pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
      const doc = await pdfjsLib.getDocument({ url: "/letter.pdf" }).promise;
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        document.body.appendChild(canvas);
        await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
      }
      window.__pdfDone = true;
    } catch (err) {
      window.__pdfError = String(err && err.stack ? err.stack : err);
    }
  </script>
</body>
</html>`;
    writeFileSync(path.join(tempDir, "pdf.html"), pdfHtml, "utf8");

    const { url, close } = await startStaticServer({
      rootDir: tempDir,
      aliases: { "/pdfjs/": pdfjsDir },
      host: "127.0.0.1",
      port: 0,
    });
    try {
      const ctx = await browser.newContext(contextOptions(device));
      try {
        const page = await ctx.newPage();
        await page.goto(`${url}/email.html`, { waitUntil: "networkidle" });
        await snap(page, device, 3, 0);
        await page.goto(`${url}/pdf.html`, { waitUntil: "networkidle" });
        await page.waitForFunction(
          () => {
            const w = window as unknown as { __pdfDone?: boolean; __pdfError?: string };
            return Boolean(w.__pdfDone || w.__pdfError);
          },
          { timeout: 30_000 },
        );
        const pdfErr = await page.evaluate(() => (window as unknown as { __pdfError?: string }).__pdfError ?? "");
        if (pdfErr) throw new Error(`PDF render error: ${pdfErr}`);
        await snap(page, device, 3, 1);
      } finally {
        await ctx.close();
      }
    } finally {
      await close();
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

/** Runs one role's screens at one device size in a fresh, signed-in, write-blocked context. */
async function asRole(
  browser: Browser,
  device: Device,
  email: string | null,
  run: (page: Page) => Promise<void>,
): Promise<void> {
  const ctx = await createSafeContext(browser, device);
  try {
    const page = await ctx.newPage();
    if (email) await signIn(page, email);
    await run(page);
  } finally {
    await ctx.close();
  }
}

const open = async (page: Page, route: string, settleMs = 300): Promise<void> => {
  await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(settleMs);
};

async function captureDevice(browser: Browser, device: Device): Promise<void> {
  console.log(`\n${DEVICES[device].label} (${DEVICES[device].viewport.width}px wide):`);

  // Steps 1 & 2: closer on Onboard Player
  await asRole(browser, device, "slide-closer@example.test", async page => {
    await page.route("**/api/onboarding/contacts/suggest*", async route => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          matches: [
            { id: "ghl-demo-mateo", firstName: "Mateo", lastName: "Alvarez", email: "mateo.alvarez@example.test" },
            { id: "ghl-demo-sofia", firstName: "Sofia", lastName: "Morales", email: "sofia.morales@example.test" },
          ],
        }),
      });
    });
    await open(page, "/onboarding");
    await snap(page, device, 1, 0);
    const searchInput = page.locator('input[name="leadSearch"]');
    await searchInput.click();
    await searchInput.fill("Mateo");
    await page.waitForTimeout(1400);
    // Full-page shots of an open dropdown can close it on resize, so this frame is the visible screen.
    await snap(page, device, 1, 1, { fullPage: false });

    await open(page, "/onboarding");
    await snap(page, device, 2, 0);
    const expandBtn = page.getByRole("button", { name: /Expand all sections/i });
    if (await expandBtn.isVisible()) await expandBtn.click();
    await page.waitForTimeout(400);
    await snap(page, device, 2, 1);
  });

  // Step 3: Acceptance Letter email + PDF, rendered offline
  await captureStep3LetterAndPdf(browser, device);

  // Step 4: set password
  await asRole(browser, device, null, async page => {
    await open(page, `/accept-invite?token=${INVITE_TOKEN}`);
    await snap(page, device, 4, 0);
    const fields = page.locator('input[type="password"]');
    const count = await fields.count();
    for (let i = 0; i < count; i++) await fields.nth(i).fill("Example-Passw0rd!");
    await page.waitForTimeout(200);
    await snap(page, device, 4, 1);
  });

  // Steps 5 & 6: unpaid player
  await asRole(browser, device, "mateo.unpaid@example.test", async page => {
    await open(page, "/player/home");
    await snap(page, device, 5, 0);
    await open(page, "/player/home?step=onboarding");
    await snap(page, device, 6, 0);
    const continueBtn = page.getByRole("button", { name: /Continue/i }).first();
    if (await continueBtn.isVisible()) {
      await continueBtn.click();
      await page.waitForTimeout(500);
    }
    await snap(page, device, 6, 1);
  });

  // Step 7: proof sent
  await asRole(browser, device, "mateo.proof@example.test", async page => {
    await open(page, "/player/home");
    await snap(page, device, 7, 0);
  });

  // Steps 8, 10, 11: admin
  await asRole(browser, device, "slide-admin@example.test", async page => {
    await open(page, "/approvals");
    await snap(page, device, 8, 0);
    await open(page, "/approvals/slide-sub-proof-review");
    await snap(page, device, 8, 1);
    await open(page, "/cv-review");
    await snap(page, device, 10, 0);
    await open(page, "/cv-review/skipped-slide-cv");
    await snap(page, device, 10, 1);
    await open(page, "/video", 600);
    await snap(page, device, 11, 0);
  });

  // Step 9: funds received
  await asRole(browser, device, "mateo.funds@example.test", async page => {
    await open(page, "/player/home?step=onboarding");
    await snap(page, device, 9, 0);
  });

  // Step 12: activation
  await asRole(browser, device, "mateo.live@example.test", async page => {
    await open(page, "/player/home");
    await snap(page, device, 12, 0);
    await open(page, "/player/market");
    await snap(page, device, 12, 1);
    await open(page, "/player/opportunities");
    await snap(page, device, 12, 2);
  });
}

async function main(): Promise<void> {
  assertLoopback(BASE_URL);
  for (const device of Object.keys(DEVICES)) {
    rmSync(path.join(SHOTS_DIR, device), { recursive: true, force: true });
    mkdirSync(path.join(SHOTS_DIR, device), { recursive: true });
  }

  console.log(`Seeding local D1 for @fxp/demo-slides (target: ${BASE_URL})...`);
  await seedLocalDatabase();

  const stub = await startGhlStub();
  console.log(`GHL read stub on http://127.0.0.1:${GHL_STUB_PORT} (start the portal with GHL_API_BASE pointing here).`);
  const browser = await launchBrowser();
  try {
    for (const device of Object.keys(DEVICES) as Device[]) await captureDevice(browser, device);
  } finally {
    await browser.close();
    stub.close();
  }

  const expected = FRAME_COUNT;
  console.log(`\nCaptured ${captured} of ${expected} full-page screenshots to apps/demo-slides/shots/{web,mobile}/.`);
  if (issues.length) {
    console.log(`QA: ${issues.length} console error(s), page error(s) or failed request(s):`);
    for (const issue of issues) console.log(`  [${issue.kind}] ${issue.text} (${issue.url})`);
  } else {
    console.log("QA: no console errors, page errors or failed requests.");
  }
  if (captured !== expected) process.exit(1);
  writeFileSync(INDEX_PATH, renderSequences(readFileSync(INDEX_PATH, "utf8")), "utf8");
  console.log("Wrote the Web and Mobile sequences into index.html.");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
