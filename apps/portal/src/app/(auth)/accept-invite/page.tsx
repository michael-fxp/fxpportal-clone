import { redirect } from "next/navigation";
import { AuthCard } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { inviteLanding } from "@/server/invite-landing";
import { inviteGreeting } from "@/lib/invite-greeting";
import { refusePasswordInUrl } from "@/server/password-url";

export const dynamic = "force-dynamic";

/**
 * The page behind the set-password link in the player's email: the set-password form only, greeting the player by first name (issue #172). Once the password is set the same
 * link opens sign-in, or the portal when signed in, until the link expires.
 */
export default async function AcceptInvite({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/accept-invite", searchParams);
  const { token } = await searchParams;
  const linkToken = typeof token === "string" ? token : null;
  const landing = await inviteLanding(await db(), linkToken, Date.now()).catch(() => ({ state: "none" as const }));
  if (landing.state === "used") redirect((await session().catch(() => null))?.user ? "/" : "/login");
  const greeting = inviteGreeting(landing.state === "open" ? landing.firstName : "");
  return (
    <PortalAuthLayout page="Set your password" title={greeting}>
      <AuthCard title={greeting} description="Choose a password to open your portal.">
        <ResetPasswordForm acceptInvite linkToken={linkToken} />
      </AuthCard>
    </PortalAuthLayout>
  );
}
