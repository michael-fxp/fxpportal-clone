import { EMAIL_AFTER_MS, EMAIL_EVERY_MS, sentFromNote, staffThreadHref } from "@/lib/messages";
import { SUPPORT_MESSAGING_SETTING } from "@/lib/support-target";
import { EMAIL_SUPPORT_ADDRESS, bodyLine, emailButton, emailLogoUrl, emailNote, emailParagraph, renderEmail } from "@/lib/email-layout";
import type { Mail } from "@/lib/approval-notice";
import type { MessageMailDeps } from "./messages";

/**
 * Issue #438 (epic #606): the `support_messaging` switch and the team's email nudge. The switch is the D1 setting `support_messaging` = "on" in portal_settings (the `messages_v2`
 * pattern, without an env override, so an admin turns it on or off with no deploy). Off (or any read failure): today's behaviour, support by email. It does not depend on messages_v2.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const iso = (ms: number) => new Date(ms).toISOString();

export async function supportMessagingEnabled(database: D1Database): Promise<boolean> {
  try { return (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(SUPPORT_MESSAGING_SETTING).first<{ value: string }>())?.value === "on"; }
  catch { log("support_messaging_setting_failed"); return false; }
}

export const NUDGE_SUBJECT = (name: string) => `${name} is waiting for a reply in Messages`;
/**
 * The email to the team's support address: a player wrote and nobody on the team has answered. It names the player and the screen they wrote from, never the message text; the team
 * signs in and opens the thread. A staff email: no player support line in its footer.
 */
export function supportNudgeMail(input: { to: string; playerName: string; accountId: string; context: string | null; baseUrl: string }): Mail {
  const name = bodyLine(input.playerName) || "A player";
  const link = new URL(staffThreadHref(input.accountId), input.baseUrl).href, from = sentFromNote(input.context);
  const subject = NUDGE_SUBJECT(name);
  return { to: input.to, subject, ...renderEmail({ preheader: subject, logoUrl: emailLogoUrl(link), headline: subject, staff: true,
    blocks: [emailParagraph(`${name} wrote to the FXP team in the portal and has had no reply for 15 minutes.`), ...(from ? [emailNote(from)] : []), emailButton(link, "Open the thread")] }) };
}

/**
 * The scheduled nudge (the 15-minute cron): for each thread whose newest player message is at least 15 minutes old and has no team reply after it, one email to the support
 * address, at most one an hour per thread and one per message. The thread is claimed first by a conditional update, so two runs at once send once; a failed send is logged and not
 * retried (a missed nudge is preferred to a duplicate, as for the players' email). Nothing runs with the setting off or without a mailer.
 */
export async function runSupportNudges(deps: MessageMailDeps): Promise<{ supportNudges: number }> {
  if (!deps.mailer) return { supportNudges: 0 };
  const database = deps.database;
  if (!await supportMessagingEnabled(database)) return { supportNudges: 0 };
  const nowMs = (deps.now ?? Date.now)(), at = iso(nowMs), due = iso(nowMs - EMAIL_AFTER_MS), hourAgo = iso(nowMs - EMAIL_EVERY_MS);
  const { results } = await database.prepare(`SELECT t.player_account_id AS id, a.name, t.last_player_message_at AS last,
      (SELECT m.context FROM messages m WHERE m.player_account_id = t.player_account_id AND m.sender_side = 'player' AND m.context IS NOT NULL
        AND m.created_at > COALESCE(t.last_staff_message_at, '') ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS context
    FROM message_threads t JOIN account a ON a.id = t.player_account_id AND a.role = 'player' AND a.status = 'active'
    WHERE t.last_player_message_at IS NOT NULL AND t.last_player_message_at <= ?1 AND t.last_player_message_at > COALESCE(t.last_staff_message_at, '')
      AND t.last_player_message_at > COALESCE(t.staff_nudged_at, '') AND (t.staff_nudged_at IS NULL OR t.staff_nudged_at <= ?2) LIMIT 100`)
    .bind(due, hourAgo).all<{ id: string; name: string | null; last: string; context: string | null }>();
  let sent = 0;
  for (const row of results) {
    const claimed = await database.prepare(`UPDATE message_threads SET staff_nudged_at = ?1 WHERE player_account_id = ?2 AND last_player_message_at > COALESCE(last_staff_message_at, '')
      AND (staff_nudged_at IS NULL OR staff_nudged_at <= ?3)`).bind(at, row.id, hourAgo).run();
    if (claimed.meta.changes !== 1) continue;
    try {
      await deps.mailer(supportNudgeMail({ to: EMAIL_SUPPORT_ADDRESS, playerName: row.name ?? "", accountId: row.id, context: row.context, baseUrl: deps.baseUrl }));
      sent++;
    } catch { log("support_nudge_failed"); }
  }
  return { supportNudges: sent };
}
