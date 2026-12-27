import { KIND_LABEL, positionsText, storedPositions } from "@/lib/opportunities";
import type { OpportunityKind } from "@/lib/opportunities";
import { storedNames } from "@/lib/levels";
import { ACTIVE_GUARANTEE, GUARANTEE_STATUSES } from "@/lib/opportunity-decline";
import type { DeclineAction, DeclineDecision, DeclineReason, GuaranteeState, GuaranteeStatus } from "@/lib/opportunity-decline";
import type { NotifiedVia, PresentationChannel, PresentationKind, PresentationRow } from "@/lib/opportunity-presentations";
import { countryName } from "@/lib/payment-plan";

/**
 * Issue #593 (R3.1 spec 7.1 and 7.2): the permanent record, in one place. The tables (migration 0112) have no foreign key and nothing here deletes from them.
 * - `presentationStatement`: the one write of the presentation log. Merging is in the SQL: matched wins over open, a second way of telling the player makes the channel `both`,
 *   and `first_presented_at`, `created_by` and `shown` (the opportunity in words as it was shown: staff can edit the opportunity later) stay as first written. When the row first
 *   becomes matched, `matched_at` and `matched_by` are set, once (an open view can come first). A write that changes nothing writes no row.
 * - `readGuarantee`: the guarantee status of a player. No row is active.
 * - `playerPresentations`, `playerDeclines`: what staff read on the player's page.
 */
const SYSTEM = "System";

export type PresentationWrite = {
  opportunityId: string; accountId: string; kind: PresentationKind; via: NotifiedVia; at: string; /** A staff account id, or "system". */ by: string;
  /** The opportunity in words as it is now (`opportunitySentence`); kept from the first write. */ shown: string;
};

/** Issue #764: the guard of a new request's row, so it is written only while the opportunity is still as it was judged; bind the opportunity id, then `judgedLevel(level)`. */
export const STILL_AS_JUDGED = "WHERE EXISTS (SELECT 1 FROM opportunities WHERE id = ? AND status = 'open' AND archived_at IS NULL AND level_tier IN (SELECT value FROM json_each(?)))";
/** Issue #815: the level as judged, by every name the row can hold it under. */
export const judgedLevel = (level: string) => JSON.stringify(storedNames(level));
/** The guard of every other write in that batch, so none stays without the request row; bind the request id. */
export const WITH_REQUEST = "WHERE EXISTS (SELECT 1 FROM opportunity_requests WHERE id = ?)";
export const OPPORTUNITY_CHANGED = "This opportunity changed while it was being saved. Try again.";

const upsert = (source: string) => `INSERT INTO opportunity_presentations (id, opportunity_id, account_id, kind, first_presented_at, channel, created_by, shown, matched_at, matched_by) ${source}
  ON CONFLICT (opportunity_id, account_id) DO UPDATE SET
    channel = CASE WHEN opportunity_presentations.channel = excluded.channel THEN opportunity_presentations.channel ELSE 'both' END,
    kind = CASE WHEN opportunity_presentations.kind = 'matched' OR excluded.kind = 'matched' THEN 'matched' ELSE 'open' END,
    matched_at = COALESCE(opportunity_presentations.matched_at, excluded.matched_at),
    matched_by = COALESCE(opportunity_presentations.matched_by, excluded.matched_by)
  WHERE (opportunity_presentations.channel <> 'both' AND opportunity_presentations.channel <> excluded.channel) OR (opportunity_presentations.kind = 'open' AND excluded.kind = 'matched')`;

const UPSERT = upsert("VALUES (?,?,?,?,?,?,?,?,?,?)"), UPSERT_WITH_REQUEST = upsert(`SELECT ?,?,?,?,?,?,?,?,?,? ${WITH_REQUEST}`);

/** The upsert as a statement, so a caller can put it in the batch of the step that presents the opportunity. `requestId`: only when that request row was written. */
export const presentationStatement = (database: D1Database, write: PresentationWrite, requestId?: string) =>
  database.prepare(requestId ? UPSERT_WITH_REQUEST : UPSERT).bind(crypto.randomUUID(), write.opportunityId, write.accountId, write.kind, write.at, write.via, write.by, write.shown,
    write.kind === "matched" ? write.at : null, write.kind === "matched" ? write.by : null, ...(requestId ? [requestId] : []));

/** Records that the player was shown these open opportunities in the portal. A failure is logged and never reaches the player. */
export async function recordPortalPresentations(database: D1Database, accountId: string, shown: readonly { id: string; shown: string }[], at: string): Promise<void> {
  const items = [...new Map(shown.map(item => [item.id, item])).values()];
  if (!items.length) return;
  try { await database.batch(items.map(item => presentationStatement(database, { opportunityId: item.id, accountId, kind: "open", via: "portal", at, by: "system", shown: item.shown }))); }
  catch { console.error(JSON.stringify({ event: "opportunity_presentation_failed" })); }
}

/** The opportunities the team matched to this player. */
export async function matchedOpportunityIds(database: D1Database, accountId: string): Promise<Set<string>> {
  const { results } = await database.prepare("SELECT opportunity_id FROM opportunity_presentations WHERE account_id = ? AND kind = 'matched'").bind(accountId).all<{ opportunity_id: string }>();
  return new Set(results.map(row => row.opportunity_id));
}
export async function isMatched(database: D1Database, accountId: string, opportunityId: string): Promise<boolean> {
  return !!(await database.prepare("SELECT 1 FROM opportunity_presentations WHERE account_id = ? AND opportunity_id = ? AND kind = 'matched'").bind(accountId, opportunityId).first());
}

type WordsRow = { country: string; division: string | null; positions_json: string | null; position: string; kind: OpportunityKind; timing: string | null };
/** The opportunity in words for staff and for the player's portal message: never a club name, the row holds none. */
type WordsInput = { [K in keyof WordsRow]?: WordsRow[K] | null };
export const opportunityWords = (row: WordsInput | undefined | null): { title: string; detail: string } => !row?.country ? { title: "Opportunity", detail: "" } : {
  title: [countryName(row.country), row.division].filter(Boolean).join(" · "),
  detail: [positionsText(storedPositions(row.positions_json, row.position ?? "")), row.kind ? KIND_LABEL[row.kind] : "", row.timing].filter(Boolean).join(" · "),
};
/** "Sweden · Division 2: Striker · Trial". */
export const shownSentence = ({ title, detail }: { title: string; detail: string }) => detail ? `${title}: ${detail}` : title;
export const opportunitySentence = (row: WordsInput | undefined | null) => shownSentence(opportunityWords(row));

export async function readGuarantee(database: D1Database, accountId: string): Promise<GuaranteeState> {
  const row = await database.prepare("SELECT status, changed_at, changed_by, reason FROM player_guarantee WHERE account_id = ?").bind(accountId)
    .first<{ status: string; changed_at: string; changed_by: string; reason: string | null }>();
  return row && (GUARANTEE_STATUSES as readonly string[]).includes(row.status)
    ? { status: row.status as GuaranteeStatus, changedAt: row.changed_at, changedBy: row.changed_by, reason: row.reason } : ACTIVE_GUARANTEE;
}

type PresentationDb = { opportunity_id: string; kind: PresentationKind; channel: PresentationChannel; first_presented_at: string; created_by: string; by_name: string | null; shown: string;
  matched_at: string | null; matched_by: string | null; matched_by_name: string | null };

/** The player's log, newest first (staff read it on the player's page). */
export async function playerPresentations(database: D1Database, accountId: string): Promise<PresentationRow[]> {
  const { results } = await database.prepare(`SELECT p.opportunity_id, p.kind, p.channel, p.first_presented_at, p.created_by, a.name AS by_name, p.shown, p.matched_at, p.matched_by, m.name AS matched_by_name
    FROM opportunity_presentations p LEFT JOIN account a ON a.id = p.created_by LEFT JOIN account m ON m.id = p.matched_by
    WHERE p.account_id = ? ORDER BY p.first_presented_at DESC, p.id LIMIT 300`).bind(accountId).all<PresentationDb>();
  const staff = (id: string, name: string | null) => id === "system" ? SYSTEM : name?.trim() || "Staff";
  return results.map(row => ({
    opportunityId: row.opportunity_id, shown: row.shown, kind: row.kind, channel: row.channel, firstPresentedAt: row.first_presented_at, by: staff(row.created_by, row.by_name),
    matchedAt: row.matched_at, matchedBy: row.matched_by ? staff(row.matched_by, row.matched_by_name) : null,
  }));
}

/** A decline as staff read it. `decision` is null while the team has not decided; a Decline anyway never has one. */
export type AdminDecline = {
  id: string; opportunityId: string; /** The opportunity in words as it was when the player declined. */ shown: string; action: DeclineAction; reason: DeclineReason | null; note: string | null; createdAt: string;
  decision: DeclineDecision | null; decidedAt: string | null; decidedBy: string | null;
};
type DeclineDb = { id: string; opportunity_id: string; shown: string; action: DeclineAction; reason: DeclineReason | null; note: string | null; created_at: string; decision: DeclineDecision | null; decided_at: string | null; decided_by_name: string | null };
export async function playerDeclines(database: D1Database, accountId: string): Promise<AdminDecline[]> {
  const { results } = await database.prepare(`SELECT d.id, d.opportunity_id, d.action, d.reason, d.note, d.created_at, d.decision, d.decided_at, a.name AS decided_by_name, d.shown
    FROM opportunity_declines d LEFT JOIN account a ON a.id = d.decided_by
    WHERE d.account_id = ? ORDER BY d.created_at DESC, d.id LIMIT 100`).bind(accountId).all<DeclineDb>();
  return results.map(row => ({
    id: row.id, opportunityId: row.opportunity_id, shown: row.shown, action: row.action, reason: row.reason, note: row.note, createdAt: row.created_at,
    decision: row.decision, decidedAt: row.decided_at, decidedBy: row.decision ? row.decided_by_name?.trim() || "Staff" : null,
  }));
}

/** The zone the player reads times in: their newest new-flow plan's offer zone, else the business zone. */
export async function playerZone(database: D1Database, accountId: string, fallback: string): Promise<string> {
  const row = await database.prepare(`SELECT p.offer_zone FROM onboarding_submissions s JOIN payment_plans p ON p.submission_id = s.id
    WHERE s.player_account_id = ? AND s.flow_version = 2 ORDER BY s.submitted_at DESC, s.rowid DESC LIMIT 1`).bind(accountId).first<{ offer_zone: string | null }>().catch(() => null);
  return row?.offer_zone || fallback;
}
