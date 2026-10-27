import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleOnboarding } from "@/server/onboarding";
import { getAuth } from "@/server/auth";
import { notifyApprovers } from "@/server/approval-notice";
import { appBaseUrl, approvalMailer } from "@/server/approval-notice-runtime";

/**
 * Player onboarding submission (multipart: answers, receipt) for admins and closers. Needs an active session; no GHL call. See src/server/onboarding.ts for the checks.
 * After the save the Player Approvers are emailed (plan 0039) from the Worker's background (`waitUntil`), so a slow or failing mail service never delays or fails the save.
 */
export async function POST(request: Request) {
  try {
    const { env, ctx } = await getCloudflareContext({ async: true });
    const database = env.DB as D1Database;
    return await handleOnboarding(request, {
      database, files: env.PORTAL_FILES as R2Bucket | undefined,
      session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
      // The mailer and the portal address are read only now, inside the notifier, so a settings problem can only cost the email.
      notifier: async notice => {
        try { await notifyApprovers(database, await approvalMailer(), { ...notice, baseUrl: (await appBaseUrl()) || new URL(request.url).origin }); }
        catch { console.error(JSON.stringify({ event: "approval_email_failed" })); }
      },
      defer: work => ctx.waitUntil(work),
    });
  } catch {
    console.error(JSON.stringify({ event: "onboarding_unhandled" }));
    return Response.json({ error: "The application could not be sent. Try again later." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
