import { redirect } from "next/navigation";
import { AuthCard } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { inviteLanding } from "@/server/invite-landing";
import { envValue } from "@/server/runtime-env";
import { tickOfLink } from "@/server/set-password-consent";
import { inviteGreeting } from "@/lib/invite-greeting";
import { refusePasswordInUrl } from "@/server/password-url";

export const dynamic = "force-dynamic";

/**
 * The page behind the set-password link in the player's email: the set-password form only, greeting the player by first name (issue #172). Once the password is set the same
 * link opens sign-in, or the portal when signed in, until the link expires.
 * The token is checked read-only before the form renders: an unknown, expired, revoked or replaced link shows "Invalid or expired link" with no password form.
 */
export default async function AcceptInvite({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/accept-invite", searchParams);
  const { token } = await searchParams;
  const linkToken = typeof token === "string" ? token : null;
  const database = await db(), landing = await inviteLanding(database, linkToken, Date.now()).catch(() => ({ state: "none" as const }));
  if (landing.state === "used") redirect((await session().catch(() => null))?.user ? "/" : "/login");
  const greeting = inviteGreeting(landing.state === "open" ? landing.firstName : "");
  const invalid = landing.state === "none";
  // Issue #791: a new player or parent ticks the Privacy Policy here. A failed read shows no tick; the server then refuses the submit and asks to reload.
  const privacyTick = invalid ? null : await tickOfLink(database, linkToken, Date.now(), await envValue("BUSINESS_TIME_ZONE")).catch(() => null);
  return (
    <PortalAuthLayout page="Set your password">
      <AuthCard title={invalid ? "Link expired" : greeting} description={invalid || privacyTick === "not_connected" ? undefined : "Choose a password to open your portal."}>
        <ResetPasswordForm acceptInvite linkToken={linkToken} invalidLink={invalid} privacyTick={privacyTick} />
      </AuthCard>
    </PortalAuthLayout>
  );
}
