import { AuthCard } from "@fxp/design-system";
import { LaunchFlow } from "@/components/launch-flow";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { db } from "@/server/db";
import { launchEnabled } from "@/server/launch";
import { LAUNCH_SUPPORT, OPENS_SOON_ANSWER } from "@/lib/launch";

export const dynamic = "force-dynamic";
export const metadata = { title: "Activate your account" };

/**
 * /launch (issue #478): an existing player imported from GHL activates their account with a 6-digit email code, then sets a password on the same page. While the admin switch
 * (Players › Import from GHL) is off it shows "Opens soon" with a link to sign-in, and its APIs refuse every request.
 */
export default async function Launch() {
  const open = await launchEnabled(await db()).catch(() => false);
  const title = "Activate your account";
  return (
    <PortalAuthLayout page={title} title={title}>
      {open ? <LaunchFlow /> : (
        <AuthCard title="Opens soon" description={OPENS_SOON_ANSWER}>
          <p className="muted">We will tell you when you can activate your account here. Already have a password? <a className="link" href="/login">Sign in</a>.</p>
          <p className="muted">Questions? Email <a className="link" href={`mailto:${LAUNCH_SUPPORT}`}>{LAUNCH_SUPPORT}</a>.</p>
        </AuthCard>
      )}
    </PortalAuthLayout>
  );
}
