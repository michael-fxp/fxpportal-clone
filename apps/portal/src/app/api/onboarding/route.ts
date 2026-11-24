import { getCloudflareContext } from "@opennextjs/cloudflare";
import { handleOnboarding } from "@/server/onboarding";
import { getAuth } from "@/server/auth";
import { appEnvironment } from "@/server/environment";
import { notifyApprovers } from "@/server/approval-notice";
import { appBaseUrl, approvalMailer } from "@/server/approval-notice-runtime";
import { flowDeps, flowEnabled, fxSource } from "@/server/payment-flow-runtime";
import { envValue } from "@/server/runtime-env";

/**
 * Player onboarding submission (multipart: answers, and `from` for a correction) for admins and closers. Needs an active session; no GHL call and no file. See src/server/onboarding.ts for the checks.
 * The registration is saved as Awaiting payment; the Player Approvers are emailed later, when the player uploads their receipt from the payment link (plan 0067).
 * One paid in full on the form is saved as Pending Approval and the approvers are emailed now (issue #84).
 */
export async function POST(request: Request) {
  try {
    const { env, ctx } = await getCloudflareContext({ async: true });
    const database = env.DB as D1Database;
    return await handleOnboarding(request, {
      database,
      environment: await appEnvironment(),
      session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
      notifier: async notice => {
        try { await notifyApprovers(database, await approvalMailer().catch(() => undefined), { ...notice, baseUrl: (await appBaseUrl()) || new URL(request.url).origin }); }
        catch { console.error(JSON.stringify({ event: "approval_email_failed" })); }
      },
      defer: work => ctx.waitUntil(work),
      // Plan 0108: with the switch on, a new registration is a new-flow setup.
      newFlow: await flowEnabled(database),
      flowDeps: () => flowDeps(request.url),
      // Issue #175: the offer's exchange rates (Airwallex).
      fx: await fxSource(),
      zone: (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila",
    });
  } catch {
    console.error(JSON.stringify({ event: "onboarding_unhandled" }));
    return Response.json({ error: "The application could not be sent. Try again later." }, { status: 500, headers: { "cache-control": "no-store" } });
  }
}
