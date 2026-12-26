import { playerDate } from "@/lib/dates";
import { euroText } from "@/lib/ghl-balance";
import { isOneWindow, membershipUpgradePrice } from "@/lib/membership";
import { programLabel } from "@/lib/price-book";
import { DUPLICATE_TEXT, REJECTION_TEXT, SHARED_CONTACT_TEXT, bonusStatus, parentText, payeeText, referralStatus, windowStatus } from "@/lib/referral-admin";
import type { PersonLink, ReferralChange, ReferralFilter, ReferralList, ReferralQuery, ReferralRow, ReferrerReferral, ReferrerView, RejectedRow } from "@/lib/referral-admin";
import type { ReferralRejection } from "@/lib/referral";
import { REFERRALS_FOR_BONUS, REWARD_UPGRADE_MINOR } from "@/lib/referral-rewards";
import type { Payee, ReferralStanding, RewardFact, RewardKind } from "@/lib/referral-rewards";
import { accountContactSql } from "./migrated-access";
import { ASKED_UPGRADE_PRICE_SQL, LINKED_PARENTS_SQL, freeWindowPrice, paidToOf, removalOf } from "./referral-admin";
import { playerNextWindow } from "./next-window";
import { readReferralStanding } from "./referral-rewards";
import type { StoredStanding } from "./referral-rewards";
import { containsSql } from "./sql-text";

/**
 * Issue #797 (epic #787): what the admin's Referrals page reads. Who and when come from the stored rows; every amount, state, period and total comes from `readReferralStanding`.
 * The caller checks `referrals.manage`: this is who referred whom, with names and emails.
 */

/** A credited application with no reward, on a contact whose plan already gave its reward through another application. Not one whose own email has a registration that is still to be paid. */
const DUPLICATE = `(r.rejected_reason IS NULL AND w.application_id IS NULL
  AND EXISTS (SELECT 1 FROM referral_rewards ow JOIN onboarding_submissions o ON o.id = ow.submission_id LEFT JOIN payment_plans op ON op.submission_id = o.id
    WHERE ow.application_id <> r.id AND (lower(trim(o.player_email)) = r.email OR r.ghl_contact_id IN (o.ghl_contact_id, op.lead_contact_id)))
  AND NOT EXISTS (SELECT 1 FROM onboarding_submissions n WHERE lower(trim(n.player_email)) = r.email AND NOT EXISTS (SELECT 1 FROM referral_rewards nw WHERE nw.submission_id = n.id)))`;
const answer = (row: string, key: string) => `iif(json_valid(${row}.answers_json), json_extract(${row}.answers_json, '$.${key}'), NULL)`;
/** A registration's person by name: their login's, else what they typed. */
const nameOf = (login: string, row: string) => `coalesce(nullif(trim(${login}.name), ''), nullif(trim(coalesce(${answer(row, "firstName")}, '') || ' ' || coalesce(${answer(row, "lastName")}, '')), ''))`;
/** The friend who APPLIED, by name: their own registration's, their GHL contact's when it has the same email. Else the email or phone they applied with; null once those were erased. */
const FRIEND = `coalesce(${nameOf("f", "s")}, nullif(trim(c.first_name || ' ' || c.last_name), ''), r.email, r.phone)`;
const contactKnown = (contact: string) => `(SELECT k.contact_id FROM player_contacts k WHERE k.contact_id = ${contact})`;
/**
 * Two people that can differ on a shared contact. `s` is the applicant's own registration: the one behind the reward when its email matched, else the newest with the email they applied with.
 * `b` is the payer's: the one behind the reward.
 */
const FROM = `FROM referral_applications r LEFT JOIN referral_rewards w ON w.application_id = r.id LEFT JOIN account a ON a.id = r.referrer_account_id
  LEFT JOIN onboarding_submissions s ON s.id = coalesce(iif(w.email_matched = 1, w.submission_id, NULL), (SELECT m.id FROM onboarding_submissions m WHERE lower(trim(m.player_email)) = r.email ORDER BY m.submitted_at DESC, m.rowid DESC LIMIT 1))
  LEFT JOIN account f ON f.id = s.player_account_id LEFT JOIN player_contacts c ON c.contact_id = r.ghl_contact_id AND lower(trim(c.email)) = r.email
  LEFT JOIN onboarding_submissions b ON b.id = w.submission_id LEFT JOIN account bf ON bf.id = b.player_account_id`;
const upgradedSql = (submission: string) => `EXISTS (SELECT 1 FROM membership_upgrade_payments u WHERE u.submission_id = ${submission} AND u.undone_at IS NULL)`;
const SEARCHED = `(?1 = '' OR ${["a.name", "a.email", "r.email", FRIEND, nameOf("bf", "b"), "b.player_email"].map(column => containsSql(`coalesce(${column}, '')`, "?1")).join(" OR ")})`;

/** Referrers whose rewards one request reads, so one page never reads them all. */
const REFERRER_LIMIT = 50;
/**
 * A payment that a reward can still come from: a plan past Funds received with no reward, by this friend's email or contact. Too many is fine: `readReferralStanding` decides whether it is paid in
 * full, whose it is and what it earns, and writes it.
 */
const PENDING = `(w.removed_at IS NULL AND EXISTS (SELECT 1 FROM onboarding_submissions q LEFT JOIN payment_plans qp ON qp.submission_id = q.id WHERE q.flow_version = 2 AND q.status = 'funds_received'
  AND (lower(trim(q.player_email)) = r.email OR r.ghl_contact_id IN (q.ghl_contact_id, qp.lead_contact_id)) AND NOT EXISTS (SELECT 1 FROM referral_rewards x WHERE x.submission_id = q.id)))`;
/** A part with less settled than it is worth. A used window closes its parts whole. */
const partOpen = (part: "base" | "upgrade", worth: string) => `coalesce((SELECT iif(max(t.kind = 'window'), ${worth}, sum(t.amount_minor)) FROM referral_settlements t WHERE t.application_id = r.id AND t.part = '${part}' AND t.undone_at IS NULL), 0) < ${worth}`;
const NOT_SETTLED = `(w.removed_at IS NULL AND w.application_id IS NOT NULL AND (${partOpen("base", "w.amount_minor")} OR (${upgradedSql("w.submission_id")} AND ${partOpen("upgrade", String(REWARD_UPGRADE_MINOR))})))`;
/** Enough friends for a bonus, which can be open when every friend's own reward is settled. */
const MANY = `r.referrer_account_id IN (SELECT referrer_account_id FROM referral_rewards WHERE removed_at IS NULL GROUP BY referrer_account_id HAVING count(*) >= ${REFERRALS_FOR_BONUS})`;

const factOf = (standing: StoredStanding, id: string) => standing.facts.rewards.find(reward => reward.applicationId === id), counts = (reward?: RewardFact) => !!reward?.confirmed && !!reward.fullSince;
const isOpen = (standing: StoredStanding, id: string, kind: RewardKind) => standing.lines.some(line => line.applicationId === id && line.kind === kind && line.openMinor > 0);
/** The filters the ledger decides. `find`: the referrers that can have such a row, a wide net on purpose. `shows`: whether the ledger has it. The row of a bonus is the application it is kept under. */
const LEDGER: Partial<Record<ReferralFilter, { find: string; shows: (standing: StoredStanding, id: string) => boolean }>> = {
  cash_open: { find: `${NOT_SETTLED} OR ${MANY}`, shows: (standing, id) => isOpen(standing, id, "cash") },
  credit: { find: `${NOT_SETTLED} OR (w.kind = 'credit' AND w.removed_at IS NULL)`, shows: (standing, id) => { const reward = factOf(standing, id); return counts(reward) && reward!.kind === "credit"; } },
  held: { find: `${NOT_SETTLED} OR ${MANY}`, shows: (standing, id) => isOpen(standing, id, "held") },
  to_confirm: { find: "w.removed_at IS NULL AND w.email_matched = 0 AND w.confirmed_at IS NULL", shows: (standing, id) => { const reward = factOf(standing, id); return !!reward && !reward.confirmed && !!reward.fullSince; } },
  five: { find: MANY, shows: standing => standing.facts.rewards.filter(counts).length >= REFERRALS_FOR_BONUS },
};
/** The filters on a fact that is stored once and for all. `unpaid` is one after the pending payments were read. */
const STORED: Partial<Record<ReferralFilter, string>> = { all: "true", unpaid: `w.application_id IS NULL AND NOT ${DUPLICATE}`, removed: "w.removed_at IS NOT NULL" };

type Standings = Map<string, StoredStanding | null>;
/**
 * The standings of the referrers that `find` finds, at most `limit`. Reading one writes the rewards that its payments show. Of the ones `q` does not name, only those with a payment that has no reward yet:
 * its payer has no name here before the reward is written. Who `q` names comes first, then the newest applications, so no other payment pushes them out.
 */
async function readCandidates(database: D1Database, find: string, q: string, now: number, limit: number): Promise<{ standings: Standings; limited?: { read: number; of: number } }> {
  const { results } = await database.prepare(`SELECT r.referrer_account_id AS id, max(${SEARCHED}) AS named, count(*) OVER () AS n ${FROM} WHERE r.rejected_reason IS NULL AND r.referrer_account_id IN (SELECT r.referrer_account_id
      FROM referral_applications r LEFT JOIN referral_rewards w ON w.application_id = r.id WHERE r.rejected_reason IS NULL AND (${find})) GROUP BY r.referrer_account_id HAVING named OR max(${PENDING}) ORDER BY named DESC, max(r.applied_at) DESC, r.referrer_account_id LIMIT ?2`)
    .bind(q, limit).all<{ id: string; n: number }>();
  const of = results[0]?.n ?? 0;
  return { standings: await readStandings(database, results.map(row => row.id), now), ...(of > limit ? { limited: { read: limit, of } } : {}) };
}
const readStandings = async (database: D1Database, accountIds: readonly string[], now: number): Promise<Standings> => new Map(await Promise.all([...new Set(accountIds)].map(async id => [id, await readReferralStanding(database, id, now)] as const)));

type Stored = {
  id: string; applied_at: string; code: string; rejected_reason: ReferralRejection | null; duplicate: number; referrer_id: string | null; referrer: string | null; referrer_contact: string | null; /** JSON: the linked parents' names, else the guardian's on the profile. */ parent_names: string | null; /** JSON: the linked parents' account ids. */ parents: string;
  friend: string | null; email: string | null; matched: number | null; payer: string | null; payer_email: string | null; payer_contact: string | null; friend_contact: string | null; submission_id: string | null; package: string | null; upgraded: number; asked_price: number | null; one_window_minor: number | null; two_window_minor: number | null;
  rewarded: number; removed_at: string | null;
};
/** The rows of `where`, with names. `bind` is `?1`. */
const readStored = async (database: D1Database, where: string, bind: string) => (await database.prepare(`SELECT r.id, r.applied_at, r.code, r.rejected_reason, ${DUPLICATE} AS duplicate, r.referrer_account_id AS referrer_id, a.name AS referrer,
    ${contactKnown(accountContactSql("a.id"))} AS referrer_contact,
    coalesce((SELECT nullif(json_group_array(name), '[]') FROM (SELECT n.name FROM parent_links l JOIN account n ON n.id = l.parent_account_id WHERE l.player_account_id = a.id ORDER BY n.id)),
      (SELECT json_array(g.name) FROM guardian_contacts g JOIN player_profiles gp ON gp.id = g.player_profile_id WHERE gp.user_id = a.id)) AS parent_names, ${LINKED_PARENTS_SQL("a.id")} AS parents,
    ${FRIEND} AS friend, r.email, w.email_matched AS matched, ${nameOf("bf", "b")} AS payer, nullif(trim(b.player_email), '') AS payer_email, ${contactKnown("b.ghl_contact_id")} AS payer_contact,
    coalesce(${contactKnown("s.ghl_contact_id")}, c.contact_id) AS friend_contact, w.submission_id, p.package, ${upgradedSql("w.submission_id")} AS upgraded,
    ${ASKED_UPGRADE_PRICE_SQL("w.submission_id")} AS asked_price, pw.one_window_minor, pw.two_window_minor, w.application_id IS NOT NULL AS rewarded, w.removed_at
  ${FROM} LEFT JOIN payment_plans p ON p.submission_id = coalesce(w.submission_id, s.id) LEFT JOIN plan_pathway pw ON pw.submission_id = p.submission_id WHERE ${where} ORDER BY r.applied_at DESC, r.id DESC`).bind(bind).all<Stored>()).results;

const NO_DETAILS = "Details removed";
const friendOf = (row: Stored): PersonLink => ({ name: row.friend ?? NO_DETAILS, contactId: row.friend_contact });
/** A person with their email, to compare two people. */
const person = (name: string | null, email: string | null) => (name && email && name !== email ? `${name} (${email})` : name ?? email ?? NO_DETAILS);
const pairOf = (row: Stored, payer = person(row.payer, row.payer_email)) => `Applied: ${person(row.friend, row.email)}, Paid: ${payer}`;
/** Found by a shared contact alone: the payer is maybe not the friend, also after an admin confirmed it. */
const isPair = (row: Stored) => row.matched === 0;
const referrerOf = (row: Stored) => ({ accountId: row.referrer_id!, name: row.referrer ?? "Deleted account", contactId: row.referrer_contact });
const parentsOf = (row: Stored) => (JSON.parse(row.parent_names ?? "[]") as (string | null)[]).flatMap(name => name?.trim() || []);
const payeeName = (payee: Payee, row: Stored) => payeeText(payee, { player: referrerOf(row).name, parents: parentsOf(row) });
/** What is open for a referrer in all, bonus and free window included. */
const openText = (standing: ReferralStanding | null) => (standing ? [
  ...(standing.cashOwedMinor ? [`${euroText(standing.cashOwedMinor)} cash to pay`] : []), ...(standing.creditMinor ? [`${euroText(standing.creditMinor)} credit`] : []),
  ...(standing.heldMinor ? [`${euroText(standing.heldMinor)} held`] : []), ...(standing.windows.some(window => window.state === "open") ? ["Free window to use"] : []),
].join(", ") : "");

function referralRow(row: Stored, standing: ReferralStanding | null) {
  const lines = standing?.lines.filter(line => line.applicationId === row.id && line.part !== "bonus") ?? [], base = lines.find(line => line.part === "base");
  const window = standing?.windows.find(item => item.replaces.includes(row.id)), duplicate = row.duplicate === 1, removed = !!row.removed_at;
  const notes = [...(isPair(row) ? [`${pairOf(row)}.`] : []), ...(duplicate ? [DUPLICATE_TEXT] : base?.state === "to_confirm" && !removed ? [SHARED_CONTACT_TEXT] : [])];
  const shown: ReferralRow = {
    applicationId: row.id, appliedAt: row.applied_at, referrer: referrerOf(row), open: openText(standing), friend: friendOf(row),
    ...(isPair(row) ? { paidBy: { name: row.payer ?? row.payer_email ?? NO_DETAILS, contactId: row.payer_contact }, pair: pairOf(row) } : {}),
    window: row.package && `${programLabel(row.package)}${row.upgraded ? ", upgraded" : ""}`, paidAt: base?.earnedAt ?? null, payee: base ? payeeName(base.payee, row) : null,
    amountMinor: base ? lines.reduce((total, line) => total + line.amountMinor, 0) : null, kind: base?.kind ?? null, status: referralStatus({ lines, window, removed, duplicate }),
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
  return { shown, lines };
}

/** A bonus that is still open shows on the row it is kept under, also when that friend's own reward is settled. */
const bonusNote = (row: ReferralRow, standing: ReferralStanding | null) => {
  const bonus = standing?.lines.find(line => line.part === "bonus" && line.applicationId === row.applicationId && line.openMinor > 0);
  return bonus ? { ...row, note: [row.note, `The ${euroText(bonus.openMinor)} bonus for 5 friends ${bonus.kind === "held" ? "is held" : "is not paid yet"}. It is on the page of ${row.referrer.name}.`].filter(Boolean).join(" ") } : row;
};

/**
 * One page of the list. A filter of the ledger reads the standings first, at most `limit`, and counts and pages the rows they have, so the count, the rows and their status agree. Any other filter finds
 * the page's rows first and reads the standing of each referrer on it, at most one per row (`REFERRAL_PAGE_SIZES`). A standing can write a reward that a payment did not: `unpaid`, `not_counted` and a
 * search in all referrals read the pending payments before they look, and the names and dates are read last.
 */
export async function listReferrals(database: D1Database, query: ReferralQuery, now: number, limit = REFERRER_LIMIT): Promise<ReferralList & { page: number }> {
  const rejected = query.tab === "not_counted", ledger = rejected ? undefined : LEDGER[query.show];
  const { standings: read, limited }: Partial<Awaited<ReturnType<typeof readCandidates>>> = ledger ? await readCandidates(database, `${ledger.find} OR ${PENDING}`, query.q, now, limit)
    : rejected || query.show === "unpaid" || (query.show === "all" && query.q) ? await readCandidates(database, PENDING, query.q, now, limit) : {};
  const where = `${rejected ? `(r.rejected_reason IS NOT NULL OR ${DUPLICATE})` : ledger ? "r.rejected_reason IS NULL AND r.referrer_account_id IN (SELECT value FROM json_each(?2))" : `r.rejected_reason IS NULL AND (${STORED[query.show]})`} AND ${SEARCHED}`;
  const ORDER = "ORDER BY r.applied_at DESC, r.id DESC", pageOf = (total: number) => Math.min(query.page, Math.max(1, Math.ceil(total / query.size)));
  type Found = { id: string; referrer: string | null };
  let total: number, page: number, found: Found[];
  if (ledger) {
    const { results } = await database.prepare(`SELECT r.id, r.referrer_account_id AS referrer ${FROM} WHERE ${where} ${ORDER}`).bind(query.q, JSON.stringify([...read!.keys()])).all<Found>();
    const rows = results.filter(row => { const standing = read!.get(row.referrer!); return !!standing && ledger.shows(standing, row.id); });
    total = rows.length; page = pageOf(total); found = rows.slice((page - 1) * query.size, page * query.size);
  } else {
    total = (await database.prepare(`SELECT count(*) AS n ${FROM} WHERE ${where}`).bind(query.q).first<number>("n")) ?? 0; page = pageOf(total);
    ({ results: found } = await database.prepare(`SELECT r.id, r.referrer_account_id AS referrer ${FROM} WHERE ${where} ${ORDER} LIMIT ?2 OFFSET ?3`).bind(query.q, query.size, (page - 1) * query.size).all<Found>());
  }
  const stored = () => readStored(database, "r.id IN (SELECT value FROM json_each(?1))", JSON.stringify(found.map(row => row.id))), more = limited ? { limited } : {};
  if (rejected) return { tab: "not_counted", total, page, ...more, rows: (await stored()).map((row): RejectedRow => ({
    applicationId: row.id, appliedAt: row.applied_at, friend: friendOf(row), referrer: row.referrer_id ? referrerOf(row) : null, code: row.code, reason: row.rejected_reason ? REJECTION_TEXT[row.rejected_reason] : DUPLICATE_TEXT,
  })) };
  const standings = ledger ? read! : await readStandings(database, found.map(row => row.referrer!), now);
  return { tab: "referrals", total, page, ...more, rows: (await stored()).map(row => { const standing = standings.get(row.referrer_id!) ?? null; return bonusNote(referralRow(row, standing).shown, standing); }) };
}

type Used = { use_id: string; kind: "cash" | "credit" | "window"; amount: number; payee: Payee | null; application_id: string; bonus: number; at: string; by: string | null; undone_at: string | null; undone_by: string | null; price: number | null; /** JSON: who the parents of that moment are, null for a deleted account. */ parents: string };
type Confirmed = { id: string; application_id: string; at: string; by: string | null; paid_by: string | null; payer: string | null; payer_email: string | null };
type Removed = { application_id: string; at: string; by: string | null; reason: string };
type Upgrade = { id: string; payer: string | null; payer_email: string | null; amount: number; paid_on: string; at: string; by: string | null; undone_at: string | null; undone_by: string | null };
const actor = (id: string) => `(SELECT nullif(trim(name), '') FROM account WHERE id = ${id})`;

/**
 * Everything an admin changed for this referrer, the newest first, with who and when. What was undone stays, with who undid it. A person is the one of that moment: the parents who were linked when
 * cash was paid and the plan that was confirmed are in the audit row, by id.
 */
async function readChanges(database: D1Database, accountId: string, rows: readonly Stored[], zone: string): Promise<ReferralChange[]> {
  const of = (sql: string) => database.prepare(sql).bind(accountId);
  const [used, confirmed, removed, upgrades] = await database.batch([
    of(`SELECT t.use_id, t.kind, sum(t.amount_minor) AS amount, max(t.payee) AS payee, min(t.application_id) AS application_id, max(t.part = 'bonus') AS bonus, min(t.settled_at) AS at, ${actor("t.settled_by")} AS by, t.undone_at, ${actor("t.undone_by")} AS undone_by,
      (SELECT iif(json_valid(e.metadata_json), json_extract(e.metadata_json, '$.priceMinor'), NULL) FROM audit_events e WHERE e.id = t.use_id) AS price,
      (SELECT json_group_array(nullif(trim(n.name), '')) FROM audit_events e, json_each(iif(json_valid(e.metadata_json), e.metadata_json, '{}'), '$.parents') j LEFT JOIN account n ON n.id = j.value WHERE e.id = t.use_id) AS parents FROM referral_settlements t WHERE t.referrer_account_id = ? GROUP BY t.use_id`),
    of(`SELECT e.id, json_extract(e.metadata_json, '$.applicationId') AS application_id, e.created_at AS at, ${actor("e.actor_user_id")} AS by, b.id AS paid_by, ${nameOf("bf", "b")} AS payer, nullif(trim(b.player_email), '') AS payer_email
      FROM audit_events e LEFT JOIN onboarding_submissions b ON b.id = json_extract(e.metadata_json, '$.submissionId') LEFT JOIN account bf ON bf.id = b.player_account_id WHERE e.affected_user_id = ? AND e.action = 'referral.confirmed' AND json_valid(e.metadata_json)`),
    of(`SELECT w.application_id, w.removed_at AS at, ${actor("w.removed_by")} AS by, w.removed_reason AS reason FROM referral_rewards w WHERE w.referrer_account_id = ? AND w.removed_at IS NOT NULL`),
    of(`SELECT u.id, ${nameOf("bf", "b")} AS payer, nullif(trim(b.player_email), '') AS payer_email, u.amount_minor AS amount, u.paid_on, u.recorded_at AS at, ${actor("u.recorded_by")} AS by, u.undone_at, ${actor("u.undone_by")} AS undone_by
      FROM membership_upgrade_payments u JOIN referral_rewards w ON w.submission_id = u.submission_id LEFT JOIN onboarding_submissions b ON b.id = u.submission_id LEFT JOIN account bf ON bf.id = b.player_account_id WHERE w.referrer_account_id = ?`),
  ]) as [D1Result<Used>, D1Result<Confirmed>, D1Result<Removed>, D1Result<Upgrade>];
  /** "Reward removed: Ann Lee.", or both people of a shared contact. `payer`: who paid then, else who paid what the reward is for now. */
  const about = (text: string, joined: string, id: string, payer?: string) => { const row = rows.find(item => item.id === id); return row && (payer || isPair(row)) ? `${text.replace(/,$/, "")}. ${pairOf(row, payer)}.` : `${text}${joined}${row?.friend ?? NO_DETAILS}.`; };
  const cashTo = (row: Used) => {
    const player = referrerOf(rows[0]).name, parents = JSON.parse(row.parents) as (string | null)[];
    if (row.payee !== "parent") return player;
    return parents.some(Boolean) ? parentText(parents.map(name => name ?? "Deleted account"))! : `the parent or guardian of ${player}${parents.length ? "" : ", who had no portal account,"}`;
  };
  const by = (name: string | null) => name ?? "Deleted account";
  /** The change, and its undoing when it was undone. */
  const both = (id: string, text: string, row: { at: string; by: string | null; undone_at: string | null; undone_by: string | null }, undo: ReferralChange["undo"]): ReferralChange[] => [
    { id, at: row.at, by: by(row.by), text, ...(row.undone_at ? {} : { undo }) }, ...(row.undone_at ? [{ id: `${id}-undone`, at: row.undone_at, by: by(row.undone_by), text: `Undone: ${text}` }] : []),
  ];
  return [
    ...used.results.flatMap(row => {
      const text = row.kind === "cash" ? (row.bonus ? `Cash paid: ${euroText(row.amount)} to ${cashTo(row)} for the bonus.` : about(`Cash paid: ${euroText(row.amount)} to ${cashTo(row)}`, " for ", row.application_id))
        : row.kind === "credit" ? `Credit used: ${euroText(row.amount)} by ${referrerOf(rows[0]).name}.` : `Free window used by ${referrerOf(rows[0]).name}${row.price ? `, who pays ${euroText(row.price)} for it` : ""}.`;
      return both(row.use_id, text, row, { action: "undo", useId: row.use_id, what: text });
    }),
    ...upgrades.results.flatMap(row => {
      const text = `Paid upgrade: ${row.payer ?? row.payer_email ?? NO_DETAILS} paid ${euroText(row.amount)} on ${playerDate(row.paid_on, zone)}.`;
      return both(row.id, text, row, { action: "upgrade_undone", paymentId: row.id, what: text });
    }),
    ...confirmed.results.map(row => ({ id: row.id, at: row.at, by: by(row.by), text: about("Reward confirmed", ": ", row.application_id, row.paid_by ? person(row.payer, row.payer_email) : undefined) })),
    ...removed.results.map(row => ({ id: `removed-${row.application_id}`, at: row.at, by: by(row.by), text: about("Reward removed", ": ", row.application_id), reason: row.reason })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id));
}

/** One referrer: every friend, bonus and free window with what can be done now, and the history. Null when nobody is credited to them. */
export async function readReferrer(database: D1Database, accountId: string, now: number, zone: string): Promise<ReferrerView | null> {
  const standing = await readReferralStanding(database, accountId, now);
  if (!standing) return null;
  const rows = await readStored(database, "r.referrer_account_id = ?1 AND r.rejected_reason IS NULL", accountId);
  const [{ priceMinor: nextPriceMinor }, changes, windows] = await Promise.all([playerNextWindow(database, accountId), readChanges(database, accountId, rows, zone), Promise.all(standing.windows.map(async window => ({
    applicationId: window.applicationId, earnedAt: window.earnedAt, expiresAt: window.expiresAt, state: window.state, status: windowStatus(window), friends: window.replaces.length,
    priceMinor: window.state === "open" ? await freeWindowPrice(database, accountId, window) : 0,
  })))]);
  const cash = standing.lines.filter(line => line.kind === "cash" && line.openMinor > 0), cashTo = (payee: Payee) => paidToOf(payee, accountId, JSON.parse(rows[0].parents) as string[]);
  return {
    referrer: referrerOf(rows[0]), parent: parentsOf(rows[0]).join(", ") || null, creditMinor: standing.creditMinor, heldMinor: standing.heldMinor, earnedMinor: standing.earnedMinor,
    cash: (["player", "parent"] as const).flatMap(payee => { const openMinor = cash.filter(line => line.payee === payee).reduce((total, line) => total + line.openMinor, 0); return openMinor ? [{ payee, name: payeeName(payee, rows[0]), openMinor }] : []; }),
    period: standing.period && { paid: standing.period.paid, endsAt: standing.period.endsAt },
    referrals: rows.map((row): ReferrerReferral => {
      const { shown, lines } = referralRow(row, standing), live = row.rewarded === 1 && !row.removed_at;
      return { ...shown, actions: {
        confirm: live && row.submission_id && lines.some(line => line.state === "to_confirm") ? { submissionId: row.submission_id } : null, remove: live && row.submission_id ? { submissionId: row.submission_id, removal: removalOf(standing.facts, row.id, now, nextPriceMinor) } : null, cashTo: cashTo(lines[0]?.payee ?? "player"),
        cashMinor: lines.filter(line => line.kind === "cash").reduce((total, line) => total + line.openMinor, 0),
        upgrade: live && row.submission_id && row.package && isOneWindow(row.package) && !row.upgraded ? { submissionId: row.submission_id, priceMinor: row.asked_price ?? membershipUpgradePrice(row.one_window_minor, row.two_window_minor) } : null,
      } };
    }),
    bonuses: standing.lines.filter(line => line.part === "bonus").map(line => ({ applicationId: line.applicationId, kind: line.kind, payee: payeeName(line.payee, rows[0]), amountMinor: line.amountMinor, openMinor: line.openMinor, cashTo: cashTo(line.payee), earnedAt: line.earnedAt, status: bonusStatus(line) })),
    windows, changes,
  };
}
