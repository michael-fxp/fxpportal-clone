import { NEW_FLOW_INVITE_HOURS } from "@/lib/player-invite-mail";
import { SETUP_INVITE_INTRO } from "@/lib/payment-flow-mail";
import { issueInvitation, mintInvitation } from "./player-invite";
import { offerDeadlineMs } from "./invite-landing";
import type { InviteDeps, InviteResult } from "./player-invite";
import { currentInviteLink, requestSetPasswordWhatsapp, storeInviteLink, withInviteLock } from "./set-password-link";
import type { LinkHolder } from "./set-password-link";
import { can } from "@/lib/permissions";

/**
 * Plan 0109, "One invitation policy": every way a new-flow player or parent gets a set-password link, through shared primitives, under the account's invitation lock (`withInviteLock`).
 *
 * - `isLoginEligible`: an `invited` player or parent of a new-flow registration that is not on hold (`rejected`). A legacy (flow 1) player, staff and the rest answer "legacy": their
 *   callers keep today's behaviour. Offer expiry never blocks a login.
 * - `getOrMintInvitation`: setup delivery (the letter email, Gap 1) and its retries. Re-uses the plan's stored link while its invitation is open and unexpired, else mints a new one.
 *   Not a "send": no cooldown.
 * - `sendLoginLink`: every deliberate resend ("Send me a new link", Forgot password for an invited account, Users > Resend invite, the approvals resend). Always a new link (older revoked),
 *   then the standard set-password email. One per account per 10 minutes, checked and recorded in one statement inside the lock (concurrent requests send once); staff skip the check.
 * Links last 30 days, or to the latest offer deadline when later (issue #172). A link is never logged (outside a local run) and never written to the evidence log.
 */
export const LOGIN_LINK_COOLDOWN_MS = 10 * 60_000;
export type LoginReason = "new_link" | "forgot_password" | "users_resend" | "approvals_resend" | "parent_setup";
export type SendLoginLinkResult = InviteResult | "legacy" | "ineligible" | "cooldown" | "in_progress" | "not_found" | "active";

type Account = { id: string; role: string; status: string; name: string; email: string };
export type Eligibility = { kind: "eligible"; holder: LinkHolder; submissionIds: string[] } | { kind: "legacy" } | { kind: "ineligible" };
const iso = (ms: number) => new Date(ms).toISOString();
const log = (event: string) => console.error(JSON.stringify({ event }));

/** Who may get a new-flow login link, and on which plans it is stored. */
export async function isLoginEligible(database: D1Database, account: Pick<Account, "id" | "role" | "status">): Promise<Eligibility> {
  if (can(account, "player.self")) {
    const newest = await database.prepare("SELECT id, flow_version, status FROM onboarding_submissions WHERE player_account_id = ? ORDER BY submitted_at DESC, rowid DESC LIMIT 1")
      .bind(account.id).first<{ id: string; flow_version: number; status: string }>();
    if (!newest || newest.flow_version !== 2) return { kind: "legacy" };
    return account.status === "invited" && newest.status !== "rejected" ? { kind: "eligible", holder: "player", submissionIds: [newest.id] } : { kind: "ineligible" };
  }
  if (can(account, "parent.self")) {
    if (account.status !== "invited") return { kind: "ineligible" };
    const { results } = await database.prepare(`SELECT p.submission_id FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id
      JOIN parent_links l ON l.parent_account_id = p.parent_account_id AND l.player_account_id = s.player_account_id
      WHERE p.parent_account_id = ? AND s.flow_version = 2 AND s.status <> 'rejected' ORDER BY s.submitted_at`).bind(account.id).all<{ submission_id: string }>();
    return results.length ? { kind: "eligible", holder: "parent", submissionIds: results.map(row => row.submission_id) } : { kind: "ineligible" };
  }
  return { kind: "legacy" };
}

/** Issue #589: the player's name on a registration, for the parent's set-password email ("" when it is not readable). */
const playerNameOf = async (database: D1Database, submissionId: string) =>
  (await database.prepare("SELECT a.name FROM onboarding_submissions s JOIN account a ON a.id = s.player_account_id WHERE s.id = ?").bind(submissionId).first<{ name: string }>().catch(() => null))?.name ?? "";

/** The cooldown, checked and recorded in one statement (key `login_link:<account>`). `check` false (staff) records without checking. True when this call may send. */
export async function claimCooldown(database: D1Database, accountId: string, nowMs: number, check = true): Promise<boolean> {
  const key = `login_link:${accountId}`, at = iso(nowMs);
  if (!check) { await database.prepare("INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET sent_at = excluded.sent_at").bind(key, at).run(); return true; }
  return (await database.prepare("INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET sent_at = excluded.sent_at WHERE scheduled_sends.sent_at <= ?")
    .bind(key, at, iso(nowMs - LOGIN_LINK_COOLDOWN_MS)).run()).meta.changes === 1;
}

/**
 * The plan's current link for this account, or a new one (older revoked, stored on the plan). Call it holding the account's invitation lock. A local run prints a new link, because
 * nothing is emailed there and the developer has to open it.
 */
export async function getOrMintInvitation(deps: Pick<InviteDeps, "database" | "baseUrl" | "now" | "newId" | "environment">, accountId: string, submissionId: string, holder: LinkHolder = "player"): Promise<{ href: string; id: string; reused: boolean }> {
  const nowMs = (deps.now ?? Date.now)();
  const current = await currentInviteLink(deps.database, submissionId, accountId, nowMs, holder);
  if (current.state === "live") return { href: current.link, id: current.id, reused: true };
  const minted = await mintInvitation(deps, accountId, NEW_FLOW_INVITE_HOURS, await offerDeadlineMs(deps.database, accountId));
  if (!(await storeInviteLink(deps.database, submissionId, minted.href, minted.id, holder))) log("login_link_store_failed");
  if (deps.environment === "local") console.log(JSON.stringify({ event: "player_invite_local_link", link: minted.href }));
  return { href: minted.href, id: minted.id, reused: false };
}

/**
 * A deliberate resend (see above). Answers what happened, for staff; the public routes answer the same thing whatever it is. "legacy": not a new-flow player or parent (the caller keeps
 * today's behaviour); "active": the password is already set (the public routes send the normal reset email instead); "ineligible": on hold, or a parent with no open registration.
 * `skipCooldown`: a staff resend (Users, approvals) or a parent setup. `actorId`: the staff member, for the evidence log (`invite_resent`, never the link).
 */
/** Issue #307: `attachments` go on the set-password email only: the parent setup after Funds received passes the Welcome Pack. Every other caller passes none. */
export async function sendLoginLink(deps: InviteDeps, accountId: string, reason: LoginReason, options: { skipCooldown?: boolean; actorId?: string | null; attachments?: { filename: string; content: string }[]; /** The registration the parent invite is about: its player is named in the email. Without it (or when the parent has no such registration): the oldest. */ submissionId?: string } = {}): Promise<SendLoginLinkResult> {
  const { database } = deps;
  const account = await database.prepare("SELECT id, role, status, name, email FROM account WHERE id = ?").bind(accountId).first<Account>();
  if (!account) return "not_found";
  const eligibility = await isLoginEligible(database, account);
  if (eligibility.kind === "legacy") return "legacy";
  if (account.status === "active") return "active";
  if (eligibility.kind === "ineligible") return "ineligible";
  const nowMs = (deps.now ?? Date.now)(), parent = eligibility.holder === "parent";
  const outcome = await withInviteLock(database, account.id, nowMs, async (): Promise<SendLoginLinkResult> => {
    if (!(await claimCooldown(database, account.id, nowMs, !options.skipCooldown))) return "cooldown";
    const result = await issueInvitation(deps, account, {
      withPdf: false, hours: NEW_FLOW_INVITE_HOURS, newFlow: true, intro: SETUP_INVITE_INTRO, parentOf: parent ? await playerNameOf(database, options.submissionId && eligibility.submissionIds.includes(options.submissionId) ? options.submissionId : eligibility.submissionIds[0]!) : undefined,
      onLink: async (href, id) => { for (const submissionId of eligibility.submissionIds) await storeInviteLink(database, submissionId, href, id, eligibility.holder); },
      ...(options.attachments?.length ? { attachments: options.attachments } : {}),
    });
    // Plan 0108, round 13 (unchanged): a player's new link also goes by WhatsApp, the same link (best effort, recorded as usual). Parents have no WhatsApp message.
    let whatsapp: string | undefined;
    if (!parent && result === "sent") {
      whatsapp = await requestSetPasswordWhatsapp({ database, ghl: deps.ghl, now: deps.now, environment: deps.environment }, eligibility.submissionIds[0]!, account.id,
        { name: account.name, portalUrl: new URL("/login", deps.baseUrl).href }).catch(() => { log("player_invite_whatsapp_failed"); return "failed"; });
    }
    const at = iso(nowMs), detail = JSON.stringify({ reason, recipient: eligibility.holder, email: result, ...(whatsapp ? { whatsapp } : {}) });
    await database.batch(eligibility.submissionIds.map(submissionId => database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,?,?,?)")
      .bind(crypto.randomUUID(), submissionId, at, "invite_resent", options.actorId ?? null, detail))).catch(() => log("login_link_event_failed"));
    if (result === "sent" && parent) await database.prepare("UPDATE payment_plans SET parent_invite_sent_at = ? WHERE parent_account_id = ?").bind(at, account.id).run().catch(() => undefined);
    return result;
  });
  return outcome === "held" ? "in_progress" : outcome;
}
