import type { ConversationRow } from "@/server/group-messages";
import type { InboxRow } from "@/server/messages";
import { staffThreadHref } from "./messages";

/**
 * Issue #419: a player thread of the team's inbox (#266) as a row of the one conversation list (#375). Pure, so the server list and the staff inbox's 30 s reload (messages_v2
 * off, which reads /api/messages) build the same rows.
 */
export const directConversation = (row: InboxRow): ConversationRow => ({
  key: `dm:${row.accountId}`, kind: "direct", id: row.accountId, name: row.name, preview: `${row.lastSide === "staff" ? "FXP team: " : ""}${row.preview}`, lastAt: row.lastAt,
  unread: row.unread, unreadCount: row.unreadCount, href: staffThreadHref(row.accountId), lastRole: row.lastRole, ...(row.paymentPending ? { paymentPending: true } : {}),
});
