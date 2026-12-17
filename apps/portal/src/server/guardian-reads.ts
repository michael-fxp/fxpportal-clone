/**
 * Issue #604 (epic #606, #605 criterion 7): what a linked guardian has read of their child's 1:1 thread and bell notices, kept apart from the player's. The thread and the notices
 * are the child's (`message_threads`, `notifications`); a guardian's read writes only `guardian_reads` and `guardian_notice_reads` (migration 0121) and never `player_read_at` or
 * `notifications.read_at`, and the player's read never writes these. Every query joins `parent_links`, so an unlinked parent reads and writes nothing. With no read yet, what was
 * there before is not unread: `parent_links.unread_from` (set to the migration time for a link that predates it), else `created_at` (a `YYYY-MM-DD HH:MM:SS` time) read as the ISO time
 * with milliseconds the messages use, so two times in the same second compare right as text.
 */
export const LINK_BASELINE = "COALESCE(l.unread_from, strftime('%Y-%m-%dT%H:%M:%fZ', l.created_at))";

/** The messages from the team in the child's thread after the guardian last read it. */
export async function guardianThreadUnread(database: D1Database, parentId: string, childId: string): Promise<number> {
  const row = await database.prepare(`SELECT COUNT(*) AS n FROM parent_links l JOIN messages m ON m.player_account_id = l.player_account_id AND m.sender_side = 'staff'
    LEFT JOIN guardian_reads r ON r.parent_account_id = l.parent_account_id AND r.player_account_id = l.player_account_id
    WHERE l.parent_account_id = ?1 AND l.player_account_id = ?2 AND m.created_at > MAX(COALESCE(r.messages_read_at, ''), ${LINK_BASELINE})`).bind(parentId, childId).first<{ n: number }>();
  return row?.n ?? 0;
}

/** The statements of "the guardian has read the child's thread" (time `at`): the thread, and the bell's message notices. For a parent not linked to the child they change nothing. */
export function guardianThreadReadStatements(database: D1Database, parentId: string, childId: string, at: string): D1PreparedStatement[] {
  return [
    database.prepare(`INSERT INTO guardian_reads(parent_account_id, player_account_id, messages_read_at) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM parent_links WHERE parent_account_id = ?1 AND player_account_id = ?2)
      ON CONFLICT(parent_account_id, player_account_id) DO UPDATE SET messages_read_at = MAX(messages_read_at, excluded.messages_read_at)`).bind(parentId, childId, at),
    ...guardianNoticeReadStatements(database, parentId, childId, at, { kinds: ["message"] }),
  ];
}

/**
 * The statements that read the child's bell notices for the guardian: the given `ids`, or every one of the given `kinds` (default: all but the kinds in `skip`, which a guardian does
 * not see). Notices already read, and notices from before the link, get no row.
 */
export function guardianNoticeReadStatements(database: D1Database, parentId: string, childId: string, at: string,
  target: { ids?: readonly string[]; kinds?: readonly string[]; skip?: readonly string[] } = {}): D1PreparedStatement[] {
  const filters = [target.ids ? `n.id IN (${target.ids.map(() => "?").join(",")})` : "", target.kinds ? `n.kind IN (${target.kinds.map(() => "?").join(",")})` : "",
    target.skip?.length ? `n.kind NOT IN (${target.skip.map(() => "?").join(",")})` : ""].filter(Boolean);
  if (target.ids && !target.ids.length) return [];
  return [database.prepare(`INSERT INTO guardian_notice_reads(parent_account_id, notification_id, read_at)
    SELECT ?1, n.id, ?3 FROM notifications n JOIN parent_links l ON l.parent_account_id = ?1 AND l.player_account_id = n.account_id
    WHERE n.account_id = ?2 AND n.created_at > ${LINK_BASELINE} AND NOT EXISTS (SELECT 1 FROM guardian_notice_reads g WHERE g.parent_account_id = ?1 AND g.notification_id = n.id)
      ${filters.map(filter => `AND ${filter}`).join(" ")}
    ON CONFLICT(parent_account_id, notification_id) DO NOTHING`).bind(parentId, childId, at, ...(target.ids ?? []), ...(target.kinds ?? []), ...(target.skip ?? []))];
}
