import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuth } from "./auth";
import { ghlConfig } from "./ghl";
import type { ApprovalDeps } from "./player-approvals";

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
    ghl: ghlConfig,
  };
}
