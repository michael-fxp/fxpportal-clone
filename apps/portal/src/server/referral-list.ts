import { playerDate } from "@/lib/dates";
import { euroText } from "@/lib/ghl-balance";
import { isOneWindow, membershipUpgradePrice } from "@/lib/membership";
import { programLabel } from "@/lib/price-book";
import { DUPLICATE_TEXT, REJECTION_TEXT, SHARED_CONTACT_TEXT, bonusStatus, payeeText, referralStatus, windowStatus } from "@/lib/referral-admin";
import type { PersonLink, ReferralChange, ReferralFilter, ReferralList, ReferralQuery, ReferralRow, ReferrerReferral, ReferrerView, RejectedRow } from "@/lib/referral-admin";
import type { ReferralRejection } from "@/lib/referral";
import type { Payee, ReferralStanding } from "@/lib/referral-rewards";
import { accountContactSql } from "./migrated-access";
import { ASKED_UPGRADE_PRICE_SQL, freeWindowPrice } from "./referral-admin";
import { readReferralStanding } from "./referral-rewards";
import { containsSql } from "./sql-text";

/**
 * Issue #797 (epic #787): what the admin's Referrals page reads. Who and when come from the stored rows; every amount, state, period and total comes from `readReferralStanding`.
 * The caller checks `referrals.manage`: this is who referred whom, with names and emails.
 */

const FIRM = (reward: string) => `(${reward}.email_matched = 1 OR ${reward}.confirmed_at IS NOT NULL)`;
/** A credited application with no reward, on a contact whose plan already gave its reward through another application. Not one whose own email has a registration that is still to be paid. */
const DUPLICATE = `(r.rejected_reason IS NULL AND w.application_id IS NULL
  AND EXISTS (SELECT 1 FROM referral_rewards ow JOIN onboarding_submissions o ON o.id = ow.submission_id LEFT JOIN payment_plans op ON op.submission_id = o.id
    WHERE ow.application_id <> r.id AND (lower(trim(o.player_email)) = r.email OR r.ghl_contact_id IN (o.ghl_contact_id, op.lead_contact_id)))
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions n WHERE lower(trim(n.player_email)) = r.email AND NOT EXISTS (SELECT 1 FROM referral_rewards nw WHERE nw.submission_id = n.id)))`;
const answer = (key: string) => `iif(json_valid(s.answers_json), json_extract(s.answers_json, '$.${key}'), NULL)`;
/** The friend by name: their login's, their registration's, their GHL contact's when it has the same email. Else the email or phone they applied with; null once those were erased. */
const FRIEND = `coalesce(nullif(trim(f.name), ''), nullif(trim(coalesce(${answer("firstName")}, '') || ' ' || coalesce(${answer("lastName")}, '')), ''), nullif(trim(c.first_name || ' ' || c.last_name), ''), r.email, r.phone)`;
const contactKnown = (contact: string) => `(SELECT k.contact_id FROM player_contacts k WHERE k.contact_id = ${contact})`;
/** `s` is the friend's registration: the one behind the reward, else the newest with the email they applied with. */
const FROM = `FROM referral_applications r LEFT JOIN referral_rewards w ON w.application_id = r.id LEFT JOIN account a ON a.id = r.referrer_account_id
  LEFT JOIN onboarding_submissions s ON s.id = coalesce(w.submission_id, (SELECT m.id FROM onboarding_submissions m WHERE lower(trim(m.player_email)) = r.email ORDER BY m.submitted_at DESC, m.rowid DESC LIMIT 1))
  LEFT JOIN account f ON f.id = s.player_account_id LEFT JOIN player_contacts c ON c.contact_id = r.ghl_contact_id AND lower(trim(c.email)) = r.email`;
const UPGRADED = "EXISTS (SELECT 1 FROM membership_upgrade_payments u WHERE u.submission_id = w.submission_id AND u.undone_at IS NULL)";
const cashPaid = (part: "base" | "upgrade") => `EXISTS (SELECT 1 FROM referral_settlements t WHERE t.application_id = r.id AND t.part = '${part}' AND t.undone_at IS NULL)`;
const FILTER: Record<ReferralFilter, string> = {
  all: "true", unpaid: `w.application_id IS NULL AND NOT ${DUPLICATE}`,
  cash_open: `w.kind = 'cash' AND w.removed_at IS NULL AND ${FIRM("w")} AND (NOT ${cashPaid("base")} OR (${UPGRADED} AND NOT ${cashPaid("upgrade")}))`,
  credit: "w.kind = 'credit' AND w.removed_at IS NULL", held: "w.kind = 'held' AND w.removed_at IS NULL",
  to_confirm: `w.removed_at IS NULL AND NOT ${FIRM("w")}`, removed: "w.removed_at IS NOT NULL",
  five: `(SELECT count(*) FROM referral_rewards n WHERE n.referrer_account_id = r.referrer_account_id AND n.removed_at IS NULL AND ${FIRM("n")}) >= 5`,
};
const SEARCHED = ["a.name", "a.email", "r.email", FRIEND].map(column => containsSql(`coalesce(${column}, '')`, "?1")).join(" OR ");

type Stored = {
  id: string; applied_at: string; code: string; rejected_reason: ReferralRejection | null; duplicate: number; referrer_id: string | null; referrer: string | null; referrer_contact: string | null; parent: string | null;
  friend: string | null; friend_contact: string | null; submission_id: string | null; package: string | null; upgraded: number; asked_price: number | null; one_window_minor: number | null; two_window_minor: number | null;
  rewarded: number; removed_at: string | null;
};
/** The rows of `where`, with names. `bind` is `?1`. */
const readStored = async (database: D1Database, where: string, bind: string) => (await database.prepare(`SELECT r.id, r.applied_at, r.code, r.rejected_reason, ${DUPLICATE} AS duplicate, r.referrer_account_id AS referrer_id, a.name AS referrer,
    ${contactKnown(accountContactSql("a.id"))} AS referrer_contact,
    coalesce((SELECT group_concat(n.name, ', ') FROM parent_links l JOIN account n ON n.id = l.parent_account_id WHERE l.player_account_id = a.id),
      (SELECT g.name FROM guardian_contacts g JOIN player_profiles gp ON gp.id = g.player_profile_id WHERE gp.user_id = a.id)) AS parent,
    ${FRIEND} AS friend, coalesce(${contactKnown("s.ghl_contact_id")}, c.contact_id) AS friend_contact, w.submission_id, p.package, ${UPGRADED} AS upgraded,
    ${ASKED_UPGRADE_PRICE_SQL("w.submission_id")} AS asked_price, pw.one_window_minor, pw.two_window_minor, w.application_id IS NOT NULL AS rewarded, w.removed_at
  ${FROM} LEFT JOIN payment_plans p ON p.submission_id = s.id LEFT JOIN plan_pathway pw ON pw.submission_id = s.id WHERE ${where} ORDER BY r.applied_at DESC, r.id DESC`).bind(bind).all<Stored>()).results;

const NO_DETAILS = "Details removed";
const friendOf = (row: Stored): PersonLink => ({ name: row.friend ?? NO_DETAILS, contactId: row.friend_contact });
const referrerOf = (row: Stored) => ({ accountId: row.referrer_id!, name: row.referrer ?? "Deleted account", contactId: row.referrer_contact });
const payeeName = (payee: Payee, row: Stored) => payeeText(payee, { player: referrerOf(row).name, parent: row.parent });
/** What is open for a referrer in all, bonus and free window included. */
const openText = (standing: ReferralStanding | null) => (standing ? [
  ...(standing.cashOwedMinor ? [`${euroText(standing.cashOwedMinor)} cash to pay`] : []), ...(standing.creditMinor ? [`${euroText(standing.creditMinor)} credit`] : []),
  ...(standing.heldMinor ? [`${euroText(standing.heldMinor)} held`] : []), ...(standing.windows.some(window => window.state === "open") ? ["Free window to use"] : []),
].join(", ") : "");

function referralRow(row: Stored, standing: ReferralStanding | null) {
  const lines = standing?.lines.filter(line => line.applicationId === row.id && line.part !== "bonus") ?? [], base = lines.find(line => line.part === "base");
  const window = standing?.windows.find(item => item.replaces.includes(row.id)), duplicate = row.duplicate === 1, removed = !!row.removed_at;
  const shown: ReferralRow = {
    applicationId: row.id, appliedAt: row.applied_at, referrer: referrerOf(row), open: openText(standing), friend: friendOf(row),
    window: row.package && `${programLabel(row.package)}${row.upgraded ? ", upgraded" : ""}`, paidAt: base?.earnedAt ?? null, payee: base ? payeeName(base.payee, row) : null,
    amountMinor: base ? lines.reduce((total, line) => total + line.amountMinor, 0) : null, kind: base?.kind ?? null, status: referralStatus({ lines, window, removed, duplicate }),
    ...(duplicate ? { note: DUPLICATE_TEXT } : base?.state === "to_confirm" && !removed ? { note: SHARED_CONTACT_TEXT } : {}),
  };
  return { shown, lines, window };
}

/**
 * One page of the list. The page's rows are found first; then the standing of each referrer on it is read, at most one per row (`REFERRAL_PAGE_SIZES`). A standing can write a reward that a payment did
 * not, so the names and dates are read last.
 */
export async function listReferrals(database: D1Database, query: ReferralQuery, now: number): Promise<ReferralList & { page: number }> {
  const rejected = query.tab === "not_counted";
  const where = `${rejected ? `(r.rejected_reason IS NOT NULL OR ${DUPLICATE})` : `r.rejected_reason IS NULL AND (${FILTER[query.show]})`} AND (?1 = '' OR ${SEARCHED})`;
  const total = (await database.prepare(`SELECT count(*) AS n ${FROM} WHERE ${where}`).bind(query.q).first<number>("n")) ?? 0;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / query.size)));
  const { results: found } = await database.prepare(`SELECT r.id, r.referrer_account_id AS referrer ${FROM} WHERE ${where} ORDER BY r.applied_at DESC, r.id DESC LIMIT ?2 OFFSET ?3`)
    .bind(query.q, query.size, (page - 1) * query.size).all<{ id: string; referrer: string | null }>();
  const read = () => readStored(database, "r.id IN (SELECT value FROM json_each(?1))", JSON.stringify(found.map(row => row.id)));
  if (rejected) return { tab: "not_counted", total, page, rows: (await read()).map((row): RejectedRow => ({
    applicationId: row.id, appliedAt: row.applied_at, friend: friendOf(row), referrer: row.referrer_id ? referrerOf(row) : null, code: row.code, reason: row.rejected_reason ? REJECTION_TEXT[row.rejected_reason] : DUPLICATE_TEXT,
  })) };
  const standings = new Map(await Promise.all([...new Set(found.map(row => row.referrer!))].map(async id => [id, await readReferralStanding(database, id, now)] as const)));
  return { tab: "referrals", total, page, rows: (await read()).map(row => referralRow(row, standings.get(row.referrer_id!) ?? null).shown) };
}

type Used = { use_id: string; kind: "cash" | "credit" | "window"; amount: number; payee: Payee | null; application_id: string; bonus: number; at: string; by: string | null; undone_at: string | null; undone_by: string | null; price: number | null };
type Confirmed = { id: string; application_id: string; at: string; by: string | null };
type Removed = { application_id: string; at: string; by: string | null; reason: string };
type Upgrade = { id: string; application_id: string; submission_id: string; amount: number; paid_on: string; at: string; by: string | null; undone_at: string | null; undone_by: string | null };
const actor = (id: string) => `(SELECT nullif(trim(name), '') FROM account WHERE id = ${id})`;

/** Everything an admin changed for this referrer, the newest first, with who and when. What was undone stays, with who undid it. */
async function readChanges(database: D1Database, accountId: string, rows: readonly Stored[], zone: string): Promise<ReferralChange[]> {
  const of = (sql: string) => database.prepare(sql).bind(accountId);
  const [used, confirmed, removed, upgrades] = await database.batch([
    of(`SELECT t.use_id, t.kind, sum(t.amount_minor) AS amount, max(t.payee) AS payee, min(t.application_id) AS application_id, max(t.part = 'bonus') AS bonus, min(t.settled_at) AS at, ${actor("t.settled_by")} AS by, t.undone_at, ${actor("t.undone_by")} AS undone_by,
      (SELECT iif(json_valid(e.metadata_json), json_extract(e.metadata_json, '$.priceMinor'), NULL) FROM audit_events e WHERE e.id = t.use_id) AS price FROM referral_settlements t WHERE t.referrer_account_id = ? GROUP BY t.use_id`),
    of(`SELECT e.id, json_extract(e.metadata_json, '$.applicationId') AS application_id, e.created_at AS at, ${actor("e.actor_user_id")} AS by FROM audit_events e WHERE e.affected_user_id = ? AND e.action = 'referral.confirmed' AND json_valid(e.metadata_json)`),
    of(`SELECT w.application_id, w.removed_at AS at, ${actor("w.removed_by")} AS by, w.removed_reason AS reason FROM referral_rewards w WHERE w.referrer_account_id = ? AND w.removed_at IS NOT NULL`),
    of(`SELECT u.id, w.application_id, u.submission_id, u.amount_minor AS amount, u.paid_on, u.recorded_at AS at, ${actor("u.recorded_by")} AS by, u.undone_at, ${actor("u.undone_by")} AS undone_by
      FROM membership_upgrade_payments u JOIN referral_rewards w ON w.submission_id = u.submission_id WHERE w.referrer_account_id = ?`),
  ]) as [D1Result<Used>, D1Result<Confirmed>, D1Result<Removed>, D1Result<Upgrade>];
  const friend = (id: string) => rows.find(row => row.id === id)?.friend ?? NO_DETAILS, by = (name: string | null) => name ?? "Deleted account";
  /** The change, and its undoing when it was undone. */
  const both = (id: string, text: string, row: { at: string; by: string | null; undone_at: string | null; undone_by: string | null }, undo: ReferralChange["undo"]): ReferralChange[] => [
    { id, at: row.at, by: by(row.by), text, ...(row.undone_at ? {} : { undo }) }, ...(row.undone_at ? [{ id: `${id}-undone`, at: row.undone_at, by: by(row.undone_by), text: `Undone: ${text}` }] : []),
  ];
  return [
    ...used.results.flatMap(row => {
      const text = row.kind === "cash" ? `Cash paid: ${euroText(row.amount)} to ${payeeName(row.payee ?? "player", rows[0])} for ${row.bonus ? "the bonus" : friend(row.application_id)}.`
        : row.kind === "credit" ? `Credit used: ${euroText(row.amount)} by ${referrerOf(rows[0]).name}.` : `Free window used by ${referrerOf(rows[0]).name}${row.price ? `, who pays ${euroText(row.price)} for it` : ""}.`;
      return both(row.use_id, text, row, { action: "undo", useId: row.use_id, what: text });
    }),
    ...upgrades.results.flatMap(row => {
      const text = `Paid upgrade: ${friend(row.application_id)} paid ${euroText(row.amount)} on ${playerDate(row.paid_on, zone)}.`;
      return both(row.id, text, row, { action: "upgrade_undone", submissionId: row.submission_id, what: text });
    }),
    ...confirmed.results.map(row => ({ id: row.id, at: row.at, by: by(row.by), text: `Reward confirmed: ${friend(row.application_id)}.` })),
    ...removed.results.map(row => ({ id: `removed-${row.application_id}`, at: row.at, by: by(row.by), text: `Reward removed: ${friend(row.application_id)}.`, reason: row.reason })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id));
}

/** One referrer: every friend, bonus and free window with what can be done now, and the history. Null when nobody is credited to them. */
export async function readReferrer(database: D1Database, accountId: string, now: number, zone: string): Promise<ReferrerView | null> {
  const standing = await readReferralStanding(database, accountId, now);
  if (!standing) return null;
  const rows = await readStored(database, "r.referrer_account_id = ?1 AND r.rejected_reason IS NULL", accountId);
  const [changes, windows] = await Promise.all([readChanges(database, accountId, rows, zone), Promise.all(standing.windows.map(async window => ({
    applicationId: window.applicationId, earnedAt: window.earnedAt, expiresAt: window.expiresAt, state: window.state, status: windowStatus(window), friends: window.replaces.length,
    priceMinor: window.state === "open" ? await freeWindowPrice(database, accountId, window) : 0,
  })))]);
  const cash = standing.lines.filter(line => line.kind === "cash" && line.openMinor > 0);
  return {
    referrer: referrerOf(rows[0]), parent: rows[0].parent, creditMinor: standing.creditMinor, heldMinor: standing.heldMinor, earnedMinor: standing.earnedMinor,
    cash: (["player", "parent"] as const).flatMap(payee => { const openMinor = cash.filter(line => line.payee === payee).reduce((total, line) => total + line.openMinor, 0); return openMinor ? [{ payee, name: payeeName(payee, rows[0]), openMinor }] : []; }),
    period: standing.period && { paid: standing.period.paid, endsAt: standing.period.endsAt },
    referrals: rows.map((row): ReferrerReferral => {
      const { shown, lines, window } = referralRow(row, standing), live = row.rewarded === 1 && !row.removed_at;
      return { ...shown, actions: {
        confirm: live && shown.status.label === "To confirm", remove: live, settled: lines.some(line => line.settledMinor > 0) || window?.state === "used",
        cashMinor: lines.filter(line => line.kind === "cash").reduce((total, line) => total + line.openMinor, 0),
        upgrade: live && row.submission_id && row.package && isOneWindow(row.package) && !row.upgraded ? { submissionId: row.submission_id, priceMinor: row.asked_price ?? membershipUpgradePrice(row.one_window_minor, row.two_window_minor) } : null,
      } };
    }),
    bonuses: standing.lines.filter(line => line.part === "bonus").map(line => ({ applicationId: line.applicationId, kind: line.kind, payee: payeeName(line.payee, rows[0]), amountMinor: line.amountMinor, openMinor: line.openMinor, earnedAt: line.earnedAt, status: bonusStatus(line) })),
    windows, changes,
  };
}
