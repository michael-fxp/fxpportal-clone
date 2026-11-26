import { PLAYER_STATUS_TEXT, isPlanStatus } from "@/lib/payment-plan";
import { applicantName } from "@/lib/player-approvals";
import { can } from "@/lib/permissions";

/**
 * Plan 0109, Gap 5 (Jaden, J7: "parents get their own invite to their own email, never a shared login"). A guardian who filled in the registration gets their own `parent` account,
 * linked to the player through `parent_links`. The rules here are the minimum to make that work:
 * - no account for the guardian email: an `invited` parent account is made and linked (the caller sends the parent letter with its own link);
 * - an `invited` parent (another child): linked (the caller sends a fresh link through `sendLoginLink`);
 * - an `active` parent: linked, no login email;
 * - a `disabled` parent: not linked, flagged to the admin;
 * - an email used by a staff, closer, admin or player account, or equal to the player's email: refused, nothing linked, flagged to the admin.
 * Nothing here sends email or logs an address.
 */
export type Guardian = { email: string; name: string };
export type ParentRefusal = "same_as_player" | "other_role" | "disabled" | "invalid_email";
export type ParentOutcome = { kind: "created" | "invited" | "active"; account: { id: string; email: string; name: string } } | { kind: "refused"; reason: ParentRefusal };

/** What the admin reads for a refused parent setup (shown on /approvals/[id]). */
export const PARENT_FLAG_TEXT: Record<ParentRefusal | "flag_off", string> = {
  same_as_player: "The parent's email is the player's email. A parent needs their own email: nothing was linked.",
  other_role: "The parent's email belongs to a staff, closer, admin or player login. Nothing was linked.",
  disabled: "The parent's login for this email is disabled. Enable it in Users, then select Invite parent.",
  invalid_email: "The parent's email is not a valid address. Nothing was linked.",
  flag_off: "The new payment flow was off when this registration was set up, so no parent login was made.",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The guardian of a registration: the "Parent Email Address" answer (`guardianEmail`) and the parent's name, or null when there is none. */
export function guardianOf(answersJson: string): Guardian | null {
  try {
    const answers = JSON.parse(answersJson) as { guardianEmail?: unknown; parentName?: unknown };
    const email = typeof answers.guardianEmail === "string" ? answers.guardianEmail.trim().toLowerCase() : "";
    return email ? { email, name: typeof answers.parentName === "string" ? answers.parentName.trim() : "" } : null;
  } catch { return null; }
}

/** Finds, makes or refuses the parent account for one registration and links it. Idempotent: a retry for a plan already linked to this parent answers "created" again. */
export async function ensureParentAccount(database: D1Database, input: { submissionId: string; playerAccountId: string; playerEmail: string; guardian: Guardian; newId?: () => string }): Promise<ParentOutcome> {
  const email = input.guardian.email.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return { kind: "refused", reason: "invalid_email" };
  if (email === input.playerEmail.trim().toLowerCase()) return { kind: "refused", reason: "same_as_player" };
  const find = () => database.prepare("SELECT id, role, status, name, email FROM account WHERE email = ? COLLATE NOCASE").bind(email).first<{ id: string; role: string; status: string; name: string; email: string }>();
  let account = await find(), created = false;
  if (!account) {
    await database.prepare("INSERT OR IGNORE INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (?,?,?,0,'parent','invited',1,0)")
      .bind((input.newId ?? (() => crypto.randomUUID()))(), input.guardian.name || email.split("@")[0], email).run();
    account = await find();
    created = true;
  }
  if (!account || !can(account, "parent.self")) return { kind: "refused", reason: "other_role" };
  if (account.status === "disabled") return { kind: "refused", reason: "disabled" };
  const linked = await database.prepare("SELECT parent_account_id FROM payment_plans WHERE submission_id = ?").bind(input.submissionId).first<{ parent_account_id: string | null }>();
  await database.batch([
    database.prepare("INSERT OR IGNORE INTO parent_links(parent_account_id, player_account_id) VALUES (?, ?)").bind(account.id, input.playerAccountId),
    database.prepare("UPDATE payment_plans SET parent_account_id = ? WHERE submission_id = ? AND (parent_account_id IS NULL OR parent_account_id = ?)").bind(account.id, input.submissionId, account.id),
  ]);
  const resumed = linked?.parent_account_id === account.id && account.status === "invited";
  const kind = account.status === "active" ? "active" : created || resumed ? "created" : "invited";
  return { kind, account: { id: account.id, email: account.email, name: account.name } };
}

/** What a parent sees at /parent: each linked child's step-1 status line (the line the player sees). Only linked children are ever read. */
export type ParentChild = { name: string; statusText: string };
export async function parentChildren(database: D1Database, parentId: string): Promise<ParentChild[]> {
  const { results } = await database.prepare(`SELECT a.name AS account_name, s.answers_json, s.status FROM parent_links l JOIN account a ON a.id = l.player_account_id
    LEFT JOIN onboarding_submissions s ON s.id = (SELECT id FROM onboarding_submissions WHERE player_account_id = l.player_account_id ORDER BY submitted_at DESC, rowid DESC LIMIT 1)
    WHERE l.parent_account_id = ? ORDER BY a.name`).bind(parentId).all<{ account_name: string; answers_json: string | null; status: string | null }>();
  return results.map(row => {
    let name = row.account_name;
    try { if (row.answers_json) name = applicantName(JSON.parse(row.answers_json) as { firstName: string; lastName: string }) || name; } catch { /* the account name stays */ }
    const statusText = row.status && isPlanStatus(row.status) ? PLAYER_STATUS_TEXT[row.status] : row.status === "rejected" ? "On hold" : "Being set up";
    return { name, statusText };
  });
}
