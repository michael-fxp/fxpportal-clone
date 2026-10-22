import { getCloudflareContext } from "@opennextjs/cloudflare";
import { parseApprovers } from "@/lib/player-approvals";
import { getAuth } from "./auth";
import { ghlConfig } from "./ghl";
import type { ApprovalDeps } from "./player-approvals";
import { envValue } from "./runtime-env";

/** The Worker's bindings, session and settings for the Player Approvals handlers. */
export async function approvalDeps(): Promise<ApprovalDeps> {
  const { env } = await getCloudflareContext({ async: true });
  return {
    database: env.DB as D1Database,
    files: env.PORTAL_FILES as R2Bucket | undefined,
    session: async request => {
      const current = await (await getAuth()).api.getSession({ headers: request.headers });
      return current?.user ?? null;
    },
    approvers: async () => {
      // A setting that cannot be read means nobody can decide, which is the safe answer.
      try { return parseApprovers(await envValue("PLAYER_APPROVER_EMAILS")); }
      catch { console.error(JSON.stringify({ event: "env_decrypt_failed" })); return []; }
    },
    ghl: ghlConfig,
  };
}
