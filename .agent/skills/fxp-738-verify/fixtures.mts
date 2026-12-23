/**
 * Throwaway fixture SQL generator for fxp-738-verify (run via tsx from apps/portal).
 * Prints JSON to stdout and writes nothing itself.
 */
import { hashPassword } from "../../../apps/portal/src/server/password";
import { setPasswordSql } from "../../../apps/portal/src/server/credentials";
import { seedSettingsSql } from "../../../apps/portal/src/server/payment-flow-seed";
import { PORTAL_ONLY_FLOW_INSERT } from "../../../apps/portal/src/server/portal-only-players";
import { TERMS_VERSION, paymentReference, pricing } from "../../../apps/portal/src/lib/payment-plan";

const PREFIX = "e738verify";
const NAME_MARK = "E738 Verify";
const SYNTHETIC_PHONE = "+12025550138";
const LAUNCH_KEY = "mail:launch:flag-payment-screen";
const MIN = 60_000;
const DAY = 86_400_000;

const q = (value: string | number | null) => value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`;
const target = process.env.E738_TARGET === "staging" ? "staging" : "local";
const accountId = (slot: string) => `${PREFIX}-${slot}`;
const submissionId = (slot: string) => `${PREFIX}-sub-${slot}`;
const contactId = (slot: string) => `skipped-${PREFIX}-${slot}`;
// On local (MAIL_CAPTURE=text, zero network), the active submitting closer uses Resend's test label so captureMailer logs the email subject + text.
// On staging, every throwaway account uses @example.test so the portal's mail guard refuses all outbound email (zero live Resend calls).
const emailOf = (slot: string) => target === "local" && slot === "closer"
  ? `delivered+${PREFIX}-closer@resend.dev`
  : `${PREFIX}-${slot}@example.test`;

function accountSql(slot: string, name: string, role: string, status: "active" | "disabled", passwordHash: string | null, now: string, flags: Partial<Record<"is_funds_reviewer" | "is_funds_approver", 1>> = {}) {
  const columns = ["id", "name", "email", "emailVerified", "role", "status", "password_reset_required", "must_change_password", ...Object.keys(flags)];
  const values = [q(accountId(slot)), q(name), q(emailOf(slot)), 1, q(role), q(status), 0, 0, ...Object.values(flags)];
  return [
    `INSERT INTO account (${columns.join(", ")}) VALUES (${values.join(", ")}) ON CONFLICT(id) DO UPDATE SET role = excluded.role, status = excluded.status, name = excluded.name, email = excluded.email`,
    ...(passwordHash && status === "active" ? [setPasswordSql(accountId(slot), passwordHash, `${PREFIX}:${accountId(slot)}`, now).replace(/;$/, "")] : []),
  ];
}

type PlanSpec = {
  slot: string;
  playerSlot: string;
  lastName: string;
  code: string;
  status: string;
  closerSlot: string | null;
  shownAtIso: string;
  viewerSlot: string;
  parentSlot?: string;
  expiresOn: string;
  deadlineAt?: string | null;
  fundsAt?: string | null;
  proof?: { id: string; uploadedAt: string; recordedAt?: string | null; rejectedAt?: string | null };
};

function planCaseSql(spec: PlanSpec, nowIso: string, inviteIso: string): string[] {
  const sub = submissionId(spec.slot);
  const playerId = accountId(spec.playerSlot);
  const playerEmail = emailOf(spec.playerSlot);
  const closerId = spec.closerSlot ? accountId(spec.closerSlot) : null;
  const parentId = spec.parentSlot ? accountId(spec.parentSlot) : null;
  const viewerId = accountId(spec.viewerSlot);
  const price = pricing(250000);
  const payerName = `${NAME_MARK} Payer ${spec.lastName}`;
  const payerEmail = emailOf(`${spec.slot}-payer`);
  const answers = JSON.stringify({
    firstName: NAME_MARK,
    lastName: spec.lastName,
    program: "One Window",
    respondentRole: "player",
    playerEmail,
    phoneCountry: "us",
    whatsappNational: "2025550138",
    consent: true,
  });
  const stmts: string[] = [
    `INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version)
      VALUES (${q(sub)}, ${q(inviteIso)}, ${q(inviteIso)}, ${q(nowIso)}, ${q(playerEmail)}, ${q(answers)}, '[]', ${q(spec.status)}, 1, ${q(PREFIX)}, ${q(closerId)}, ${q(playerId)}, ${q(contactId(spec.slot))}, 2)`,
    `INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, offer_deadline_at, country, settlement_currency, payer_name, payer_email, payer_whatsapp, activated_at, letter_sent_at, invite_sent_at, terms_accepted_at, terms_version, fx_currency, fx_fixed_at, funds_received_at, first_funds_on, paid_in_full_card, welcome_sent_at, parent_account_id, created_at, updated_at)
      VALUES (${q(sub)}, ${q(spec.code)}, ${q(paymentReference(spec.code))}, 'one_window', 'Winter 2027', 'full', ${price.btMinor}, ${price.standardMinor}, ${price.savingMinor}, ${q(spec.expiresOn)}, ${q(spec.deadlineAt ?? null)}, 'US', 'USD', ${q(payerName)}, ${q(payerEmail)}, ${q(SYNTHETIC_PHONE)}, ${q(inviteIso)}, ${q(inviteIso)}, ${q(inviteIso)}, ${q(inviteIso)}, ${q(TERMS_VERSION)}, 'EUR', ${q(spec.shownAtIso)}, ${q(spec.fundsAt ?? null)}, ${spec.fundsAt ? q(spec.fundsAt.slice(0, 10)) : "NULL"}, ${spec.status === "card_requested" || spec.status === "card_link_sent" ? 1 : 0}, ${q(spec.fundsAt ?? null)}, ${q(parentId)}, ${q(inviteIso)}, ${q(nowIso)})`,
    PORTAL_ONLY_FLOW_INSERT.replace("s.id = ?", `s.id = ${q(sub)}`),
    `INSERT INTO plan_events (id, submission_id, at, kind, actor_user_id, detail_json) VALUES (${q(`${PREFIX}-ev-setup-${spec.slot}`)}, ${q(sub)}, ${q(inviteIso)}, 'setup_saved', ${q(closerId)}, '{"${PREFIX}":true}')`,
    `INSERT INTO plan_events (id, submission_id, at, kind, actor_user_id, detail_json) VALUES (${q(`${PREFIX}-ev-shown-${spec.slot}`)}, ${q(sub)}, ${q(spec.shownAtIso)}, 'payment_screen_shown', ${q(viewerId)}, '{"fxCurrency":"EUR","locked":true}')`,
  ];
  if (spec.proof) {
    stmts.push(`INSERT INTO plan_payments (id, submission_id, seq, uploaded_at, created_at, recorded_at, rejected_at) VALUES (${q(spec.proof.id)}, ${q(sub)}, 1, ${q(spec.proof.uploadedAt)}, ${q(spec.proof.uploadedAt)}, ${q(spec.proof.recordedAt ?? null)}, ${q(spec.proof.rejectedAt ?? null)})`);
  }
  return stmts;
}

if (process.argv[1]?.endsWith("fixtures.mts")) {
  const password = process.env.E738_PASSWORD ?? "";
  if (password.length < 16) { console.error("E738_PASSWORD must be at least 16 characters."); process.exit(3); }
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const inviteIso = new Date(nowMs - 30 * MIN).toISOString();
  const shown20m = new Date(nowMs - 20 * MIN).toISOString();
  const shown5m = new Date(nowMs - 5 * MIN).toISOString();
  // On staging, respect the existing launchedAt cutoff (passed in E738_LAUNCHED_AT); on local, seed it 60m ago.
  const launchMs = process.env.E738_LAUNCHED_AT ? Date.parse(process.env.E738_LAUNCHED_AT) : nowMs - 60 * MIN;
  const launchIso = new Date(launchMs).toISOString();
  const shownPreLaunch = new Date(launchMs - 30 * MIN).toISOString();
  const expiresFuture = new Date(nowMs + 7 * DAY).toISOString().slice(0, 10);
  const hash = await hashPassword(password);

  const stmts: string[] = [];
  if (target === "local") {
    stmts.push(seedSettingsSql(nowIso));
    stmts.push(`INSERT INTO scheduled_sends (key, sent_at, completed_at) VALUES (${q(LAUNCH_KEY)}, ${q(launchIso)}, ${q(launchIso)}) ON CONFLICT(key) DO UPDATE SET sent_at = excluded.sent_at, completed_at = excluded.completed_at`);
  }

  stmts.push(
    ...accountSql("closer", `${NAME_MARK} Closer`, "closer", "active", hash, nowIso),
    ...accountSql("other-closer", `${NAME_MARK} Other Closer`, "closer", "active", hash, nowIso),
    ...accountSql("disabled-closer", `${NAME_MARK} Disabled Closer`, "closer", "disabled", null, nowIso),
    ...accountSql("admin", `${NAME_MARK} Admin`, "admin", "active", hash, nowIso, { is_funds_reviewer: 1, is_funds_approver: 1 }),
    ...accountSql("guardian", `${NAME_MARK} Guardian`, "parent", "active", hash, nowIso),
  );

  const cases: PlanSpec[] = [
    { slot: "ac1", playerSlot: "p-ac1", lastName: "Alex", code: "E738A1", status: "awaiting_payment", closerSlot: "closer", shownAtIso: shown20m, viewerSlot: "p-ac1", expiresOn: expiresFuture },
    { slot: "ac2", playerSlot: "p-ac2", lastName: "Maya", code: "E738A2", status: "awaiting_payment", closerSlot: "closer", shownAtIso: shown20m, viewerSlot: "guardian", parentSlot: "guardian", expiresOn: expiresFuture },
    { slot: "ac3", playerSlot: "p-ac3", lastName: "Fresh", code: "E738A3", status: "awaiting_payment", closerSlot: "closer", shownAtIso: shown5m, viewerSlot: "p-ac3", expiresOn: expiresFuture },
    { slot: "ac4-proof", playerSlot: "p-ac4-proof", lastName: "Proof", code: "E738P1", status: "proof_uploaded", closerSlot: "closer", shownAtIso: shown20m, viewerSlot: "p-ac4-proof", expiresOn: expiresFuture, proof: { id: `${PREFIX}-pp-proof`, uploadedAt: shown5m } },
    { slot: "ac4-unrej", playerSlot: "p-ac4-unrej", lastName: "Unrej", code: "E738P2", status: "awaiting_payment", closerSlot: "closer", shownAtIso: shown20m, viewerSlot: "p-ac4-unrej", expiresOn: expiresFuture, proof: { id: `${PREFIX}-pp-unrej`, uploadedAt: shown5m } },
    { slot: "ac4-paid", playerSlot: "p-ac4-paid", lastName: "Paid", code: "E738P3", status: "awaiting_payment", closerSlot: "closer", shownAtIso: shown20m, viewerSlot: "p-ac4-paid", expiresOn: expiresFuture, fundsAt: shown5m },
    { slot: "ac4-cardreq", playerSlot: "p-ac4-cardreq", lastName: "Cardreq", code: "E738C1", status: "card_requested", closerSlot: "closer", shownAtIso: shown20m, viewerSlot: "p-ac4-cardreq", expiresOn: expiresFuture },
    { slot: "ac4-cardlink", playerSlot: "p-ac4-cardlink", lastName: "Cardlink", code: "E738C2", status: "card_link_sent", closerSlot: "closer", shownAtIso: shown20m, viewerSlot: "p-ac4-cardlink", expiresOn: expiresFuture },
    { slot: "ac4-expired", playerSlot: "p-ac4-expired", lastName: "Expired", code: "E738EX", status: "awaiting_payment", closerSlot: "closer", shownAtIso: shown20m, viewerSlot: "p-ac4-expired", expiresOn: "2020-01-01", deadlineAt: "2020-01-01T18:00:00.000Z" },
    { slot: "ac6", playerSlot: "p-ac6", lastName: "Prelaunch", code: "E738PL", status: "awaiting_payment", closerSlot: "closer", shownAtIso: shownPreLaunch, viewerSlot: "p-ac6", expiresOn: expiresFuture },
    { slot: "ac7-disabled", playerSlot: "p-ac7-disabled", lastName: "Discloser", code: "E738D1", status: "awaiting_payment", closerSlot: "disabled-closer", shownAtIso: shown20m, viewerSlot: "p-ac7-disabled", expiresOn: expiresFuture },
    { slot: "ac7-missing", playerSlot: "p-ac7-missing", lastName: "Nocloser", code: "E738D2", status: "awaiting_payment", closerSlot: null, shownAtIso: shown20m, viewerSlot: "p-ac7-missing", expiresOn: expiresFuture },
  ];

  for (const spec of cases) {
    stmts.push(...accountSql(spec.playerSlot, `${NAME_MARK} ${spec.lastName}`, "player", "active", null, nowIso));
    if (spec.parentSlot) {
      stmts.push(`INSERT OR IGNORE INTO parent_links (parent_account_id, player_account_id) VALUES (${q(accountId(spec.parentSlot))}, ${q(accountId(spec.playerSlot))})`);
    }
    stmts.push(...planCaseSql(spec, nowIso, inviteIso));
  }

  console.log(JSON.stringify({
    launchIso,
    expiresFuture,
    closerEmail: emailOf("closer"),
    cases: Object.fromEntries(cases.map(spec => [spec.slot, {
      submissionId: submissionId(spec.slot),
      playerName: `${NAME_MARK} ${spec.lastName}`,
      playerEmail: emailOf(spec.playerSlot),
      payerName: `${NAME_MARK} Payer ${spec.lastName}`,
      payerEmail: emailOf(`${spec.slot}-payer`),
      payerPhone: SYNTHETIC_PHONE,
      reference: paymentReference(spec.code),
    }])),
    sql: `${stmts.join(";\n")};\n`,
  }));
}
