/**
 * Opportunity work, as SQL only: who hears of it and how much of it waits. No imports, so the player's request route and every staff page's sidebar can read it without the partner
 * pages or the request queue.
 */

/**
 * SQL, one column `id`: who hears of a partner's submission, a player's request or a player's answer: admins and staff with the Recruitment hub, active. The same accounts
 * `opportunities.manage` lets in.
 */
export const OPPORTUNITY_RECIPIENTS = `SELECT a.id FROM account a WHERE a.status = 'active' AND (a.role = 'admin'
  OR (a.role = 'staff' AND EXISTS (SELECT 1 FROM user_hub_access h WHERE h.user_id = a.id AND h.hub = 'recruitment')))`;

/** Issue #862: unanswered player requests and undecided partner submissions. The tabs of Opportunities show each; the sidebar badge shows their sum. */
export type OpportunityWork = { requests: number; partners: number };
export async function opportunityWork(database: D1Database): Promise<OpportunityWork> {
  const row = await database.prepare("SELECT (SELECT COUNT(*) FROM opportunity_requests WHERE status = 'requested') AS requests, (SELECT COUNT(*) FROM partner_opportunities WHERE status = 'submitted') AS partners")
    .first<OpportunityWork>();
  return { requests: row?.requests ?? 0, partners: row?.partners ?? 0 };
}
