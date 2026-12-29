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

/** Issue #862: the bell kinds that name a player and go to these recipients only. */
export const REQUEST_ADMIN_NOTICE_KIND = "opportunity_request_new", ANSWER_NOTICE_KIND = "opportunity_answer";
/**
 * SQL, for any read of an account's own notices: a request or answer alert counts only while the account is still a recipient. The alert stays stored after the Recruitment hub or the
 * admin role is taken away, and it names a player. `account` is an SQL expression for the reader; `kind` is the notice's column.
 */
export const noticeAllowedSql = (account: string, kind = "kind") => `(${kind} NOT IN ('${REQUEST_ADMIN_NOTICE_KIND}', '${ANSWER_NOTICE_KIND}') OR ${account} IN (${OPPORTUNITY_RECIPIENTS}))`;

/** Issue #862: unanswered player requests and undecided partner submissions. The tabs of Opportunities show each; the sidebar badge shows their sum. */
export type OpportunityWork = { requests: number; partners: number };
export async function opportunityWork(database: D1Database): Promise<OpportunityWork> {
  const row = await database.prepare("SELECT (SELECT COUNT(*) FROM opportunity_requests WHERE status = 'requested') AS requests, (SELECT COUNT(*) FROM partner_opportunities WHERE status = 'submitted') AS partners")
    .first<OpportunityWork>();
  return { requests: row?.requests ?? 0, partners: row?.partners ?? 0 };
}
