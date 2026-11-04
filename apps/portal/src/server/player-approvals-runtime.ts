import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuth } from "./auth";
import { ghlConfig } from "./ghl";
import { appBaseUrl } from "./approval-notice-runtime";
import type { ApprovalDeps } from "./player-approvals";
import { inviteApprovedPlayer } from "./player-invite";
import { playerInviteDeps } from "./player-invite-runtime";

/** The Worker's bindings, session and settings for the Approvals handlers. */
export async function approvalDeps(): Promise<ApprovalDeps> {
  const { env, ctx } = await getCloudflareContext({ async: true });
  return {
    database: env.DB as D1Database,
    files: env.PORTAL_FILES as R2Bucket | undefined,
    session: async request => {
      const current = await (await getAuth()).api.getSession({ headers: request.headers });
      return current?.user ?? null;
    },
    ghl: ghlConfig,
    // The account and the approval email run in the Worker's background, after the decision is saved, so they can never slow or fail the approval (plan 0067).
    afterApproval: approval => ctx.waitUntil((async () => {
      try { await inviteApprovedPlayer(await playerInviteDeps(env.DB as D1Database, (await appBaseUrl()) || "http://localhost:3000"), { id: approval.submissionId, email: approval.email, answers: approval.answers }); }
      catch { console.error(JSON.stringify({ event: "player_invite_failed" })); }
    })()),
  };
}
