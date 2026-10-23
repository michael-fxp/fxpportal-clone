/**
 * The one-time move from PLAYER_APPROVER_EMAILS to the Player Approver flag (plan 0023). Pure, so the script only reads the setting and the
 * accounts and writes what this plan says. Only an active admin can take the flag; every other listed email is reported with the reason.
 */
export type MigrationAccount = { id: string; email: string; role: string; status: string; isPlayerApprover: boolean };
export type MigrationPlan = {
  /** Accounts that get the flag now. */
  flag: { id: string; email: string }[];
  /** Listed accounts that already hold the flag. */
  alreadyApprover: { id: string; email: string }[];
  /** Listed emails that do not qualify. Nothing changes for them. */
  skipped: { email: string; reason: string }[];
};

/** The emails in PLAYER_APPROVER_EMAILS: comma-separated, trimmed, lower-cased, blanks and repeats dropped. */
export function legacyApproverEmails(raw: string | undefined): string[] {
  return [...new Set((raw ?? "").split(",").map(item => item.trim().toLowerCase()).filter(Boolean))];
}

export function planApproverMigration(emails: readonly string[], accounts: readonly MigrationAccount[]): MigrationPlan {
  const plan: MigrationPlan = { flag: [], alreadyApprover: [], skipped: [] };
  const byEmail = new Map(accounts.map(account => [account.email.trim().toLowerCase(), account]));
  for (const email of emails) {
    const account = byEmail.get(email);
    if (!account) plan.skipped.push({ email, reason: "no account has this login email" });
    else if (account.role !== "admin") plan.skipped.push({ email, reason: `not an admin (role ${account.role})` });
    else if (account.status !== "active") plan.skipped.push({ email, reason: `not an active admin (status ${account.status})` });
    else if (account.isPlayerApprover) plan.alreadyApprover.push({ id: account.id, email });
    else plan.flag.push({ id: account.id, email });
  }
  return plan;
}
