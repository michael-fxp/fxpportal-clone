import { activityFrom, nextActionFor, paymentStatusLabel } from "@/lib/player-detail";
import type { ActivityInput, PlayerDetail } from "@/lib/player-detail";
import { summarize } from "@/lib/payments";
import type { ApprovalStatus } from "@/lib/player-approvals";
import { getPlayer } from "./ghl";
import type { GhlConfig } from "./ghl";
import { loadLedger } from "./payments-ledger";

/** A GHL contact ID as the Players table has it. Anything else is answered as not found without asking GHL. */
export const CONTACT_ID = /^[A-Za-z0-9_-]{1,120}$/;

type SubmissionRow = { id: string; status: ApprovalStatus; submitted_at: string; resubmitted_from: string | null; closer_name: string | null; submitted_by_email: string | null };

/**
 * One player for the Player Detail page (plan 0068), keyed by GHL contact ID, or undefined when GHL has no such player of the required type.
 * GHL gives the profile (two reads: the cached field list and the contact). D1 gives the registrations made in the portal for this contact: the ones linked to it
 * (`ghl_contact_id`, set on approval) and the ones not linked yet whose player email is the contact's email, so a registration still waiting for payment or approval shows too.
 * The newest registration is the one the page describes; the activity covers all of them, plus pauses recorded by the portal. Nothing is written anywhere.
 * A player onboarded before the portal has no D1 rows: every D1 part is then empty.
 */
export async function getPlayerDetail(config: GhlConfig, database: D1Database, contactId: string): Promise<PlayerDetail | undefined> {
  if (!CONTACT_ID.test(contactId)) return undefined;
  const player = await getPlayer(config, contactId);
  if (!player) return undefined;
  const email = player.email.toLowerCase();
  const { results: submissions } = await database.prepare(`SELECT s.id, s.status, s.submitted_at, s.resubmitted_from, s.submitted_by_email, c.name AS closer_name
      FROM onboarding_submissions s LEFT JOIN account c ON c.id = s.submitted_by_user_id
      WHERE s.ghl_contact_id = ? OR (s.ghl_contact_id IS NULL AND ? <> '' AND lower(s.player_email) = ?) ORDER BY s.submitted_at DESC, s.rowid DESC`)
    .bind(contactId, email, email).all<SubmissionRow>();
  const ids = submissions.map(row => row.id), marks = ids.map(() => "?").join(",");
  const many = async <T,>(sql: string) => (ids.length ? (await database.prepare(sql).bind(...ids).all<T>()).results : []);
  const [decisions, links, payments, pauses] = await Promise.all([
    many<{ id: string; decision: ActivityInput["decisions"][number]["decision"]; decided_at: string }>(`SELECT id, decision, decided_at FROM onboarding_decisions WHERE submission_id IN (${marks})`),
    many<{ id: string; sent_at: string }>(`SELECT id, sent_at FROM payment_links WHERE sent_at IS NOT NULL AND submission_id IN (${marks})`),
    // One line per entry (the debit side). A reversal counts only when it undoes a reported payment; the reversal of its verification and price edits are not events.
    many<{ entry_id: string; entry_type: ActivityInput["payments"][number]["type"]; amount_minor: number; currency: string; created_at: string; reverses_payment: number }>(`SELECT p.entry_id, p.entry_type, p.amount_minor, p.currency, p.created_at,
        COALESCE((SELECT r.entry_type FROM payments r WHERE r.entry_id = p.related_entry_id LIMIT 1) = 'payment_reported', 0) AS reverses_payment
      FROM payments p WHERE p.side = 'debit' AND p.entry_type IN ('payment_reported', 'payment_verified', 'reversal') AND p.submission_id IN (${marks})`),
    database.prepare("SELECT id, reason, started_at, resumed_at FROM player_pause WHERE contact_id = ? ORDER BY started_at DESC").bind(contactId).all<{ id: string; reason: string; started_at: string; resumed_at: string | null }>().then(result => result.results),
  ]);
  const current = submissions[0];
  const summary = current ? summarize(await loadLedger(database, current.id)) : null;
  const label = paymentStatusLabel(summary);
  const submission = current ? { id: current.id, status: current.status, submittedAt: current.submitted_at } : null;
  const open = pauses.find(row => row.resumed_at === null);
  const activity = activityFrom({
    submissions: submissions.map(row => ({ id: row.id, submittedAt: row.submitted_at, resubmittedFrom: row.resubmitted_from, closerName: row.closer_name ?? row.submitted_by_email })),
    decisions: decisions.map(row => ({ id: row.id, decision: row.decision, decidedAt: row.decided_at })),
    links: links.map(row => ({ id: row.id, sentAt: row.sent_at })),
    payments: payments.map(row => ({ entryId: row.entry_id, type: row.entry_type, amountMinor: row.amount_minor, currency: row.currency, createdAt: row.created_at, reversesPayment: row.reverses_payment === 1 })),
    pauses: pauses.map(row => ({ id: row.id, startedAt: row.started_at, resumedAt: row.resumed_at, reason: row.reason })),
  });
  return {
    player, submission,
    closer: current && (current.closer_name ?? current.submitted_by_email) ? { name: (current.closer_name ?? current.submitted_by_email)! } : null,
    payment: summary && summary.priceMinor > 0 ? { label, priceMinor: summary.priceMinor, verifiedMinor: summary.verifiedMinor, remainingMinor: summary.remainingMinor, currency: summary.currency } : null,
    pause: open ? { reason: open.reason, startedAt: open.started_at } : null,
    activity,
    nextAction: nextActionFor({ submission, payment: label, player }),
  };
}
