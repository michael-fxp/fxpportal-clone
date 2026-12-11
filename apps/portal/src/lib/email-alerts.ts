/**
 * Issue #188: the email alert on the admin player record (/approvals/[id]). Derived from the evidence log (`plan_events`), no stored flag: each player-facing email (player, payer,
 * parent) whose latest `email_skipped` or `email_failed` row has no later `email_sent` row for the same template and recipient role. A later success clears it; there is no dismiss.
 * A skip (no mailer outside production, or the mail guard) is a test-environment item; a failure (no mailer in production, or the send threw) is a real one.
 */
export type EmailAlertRecipient = "player" | "payer" | "parent";
export type EmailAlert = { template: string; templateLabel: string; recipient: EmailAlertRecipient; address: string; reason: string; at: string; test: boolean };

const RECIPIENTS: readonly string[] = ["player", "payer", "parent"];
const TEMPLATE_LABEL: Record<string, string> = {
  acceptance_letter: "Acceptance letter", acceptance_letter_copy: "Acceptance letter (copy)", acceptance_letter_parent: "Acceptance letter (parent)",
  youre_in: "You're in", youre_in_copy: "You're in (copy)", youre_in_parent: "You're in (parent)",
  proof_rejected: "Proof rejected", proof_rejected_copy: "Proof rejected (copy)", proof_rejected_parent: "Proof rejected (parent who sent it)", set_password: "Set-password link", cv_ready: "CV ready", cv_failed: "CV not accepted", invoice: "Invoice",
};
const RECIPIENT_LABEL: Record<EmailAlertRecipient, string> = { player: "Player", payer: "Payer", parent: "Parent" };
export const recipientLabel = (recipient: EmailAlertRecipient) => RECIPIENT_LABEL[recipient];
/** A plain label for a template key: the known ones by name, any other one in words ("reminder_due" is "Reminder due"). */
export function templateLabel(template: string) {
  if (TEMPLATE_LABEL[template]) return TEMPLATE_LABEL[template];
  const copy = template.endsWith("_copy"), base = (copy ? template.slice(0, -5) : template).replaceAll("_", " ");
  return `${base.charAt(0).toUpperCase()}${base.slice(1)}${copy ? " (copy)" : ""}`;
}
export const reasonLabel = (kind: string, reason: unknown) => reason === "mail_guard" ? "Blocked by the mail guard" : reason === "not_configured" ? "Mail is not set up" : kind === "email_failed" ? "Send failed" : "Not sent";

/** The open alerts, oldest first. `events` are in log order (`at`, then insert order); `addresses` are the recipients' addresses on this registration. */
export function emailAlerts(events: readonly { at: string; kind: string; detail: Record<string, unknown> }[], addresses: Partial<Record<EmailAlertRecipient, string>>): EmailAlert[] {
  const open = new Map<string, EmailAlert>();
  for (const event of events) {
    if (event.kind !== "email_sent" && event.kind !== "email_skipped" && event.kind !== "email_failed") continue;
    const { template, recipient } = event.detail;
    if (typeof template !== "string" || typeof recipient !== "string" || !RECIPIENTS.includes(recipient)) continue;
    const key = `${template}\u0000${recipient}`, role = recipient as EmailAlertRecipient;
    if (event.kind === "email_sent") { open.delete(key); continue; }
    open.delete(key);
    open.set(key, { template, templateLabel: templateLabel(template), recipient: role, address: addresses[role] ?? "", reason: reasonLabel(event.kind, event.detail.reason), at: event.at, test: event.kind === "email_skipped" });
  }
  return [...open.values()];
}
