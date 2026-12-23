import { flagBody, flagTitle, staffFlagMail } from "@/lib/payment-flow-mail";
import type { FlagKind, PaymentScreenViewer } from "@/lib/payment-flow-mail";
import { mailAllowed } from "@/lib/mail-guard";
import { sendLogged } from "./payment-flow";
import type { FlowDeps } from "./payment-flow";

const log = (event: string) => console.error(JSON.stringify({ event }));

/** Who a flag goes to: an active account with its email, and the role the evidence log names it under. */
export type FlagAudience = { id: string; email: string; as: "closer" | "admin" };
export type FlagNotice = {
  kind: FlagKind; name: string; href: string;
  /** The registration the flag is about. With it the email is also written to its evidence log; without it (a flag on an account alone) the email is sent and not logged there. */
  submissionId: string | null;
  seq?: number; expiry?: { date: string; today: string; deadline?: string };
  viewer?: PaymentScreenViewer;
  /** The email button's words (default "Open the registration"). */
  open?: string;
};

/**
 * The in-app notice and the staff email of one flag, to each person of `audience` (payment-flow-jobs `raiseFlag` and the admin flags of `admin-flags.ts` both send through here).
 * A notice is one `notifications` row (`payment_flag_<kind>`); an email goes through the mail guard. Never throws on a failed send.
 */
export async function sendFlagNotice(deps: FlowDeps, notice: FlagNotice, audience: readonly FlagAudience[], at: string): Promise<void> {
  const { database } = deps, title = flagTitle(notice.kind, notice.name, { seq: notice.seq, viewer: notice.viewer }), body = flagBody(notice.kind, notice.expiry, { name: notice.name, viewer: notice.viewer }), reviewUrl = new URL(notice.href, deps.baseUrl).href;
  if (!audience.length) { log("payment_flag_no_recipient"); return; }
  await database.batch(audience.map(row => database.prepare("INSERT INTO notifications (id, account_id, kind, title, body, href, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), row.id, `payment_flag_${notice.kind}`, title, body, notice.href, at)));
  for (const row of audience) {
    const mail = staffFlagMail({ to: row.email, kind: notice.kind, playerName: notice.name, reviewUrl, seq: notice.seq, expiry: notice.expiry, viewer: notice.viewer, open: notice.open });
    if (notice.submissionId) { await sendLogged(deps, notice.submissionId, row.as, mail, `flag_${notice.kind}`); continue; }
    if (!deps.mailer || !mailAllowed(deps.environment, deps.testRecipients, mail.to)) continue;
    try { await deps.mailer(mail); } catch { log("payment_flag_mail_failed"); }
  }
}
