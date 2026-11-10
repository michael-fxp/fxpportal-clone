import { AuthCard, AuthSwitch } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { refusePasswordInUrl } from "@/server/password-url";

/** The page behind the one-time activation link in the player's email: the same signed-out layout as /login (photo panel, then the card). */
export default async function AcceptInvite({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/accept-invite", searchParams);
  const { token } = await searchParams;
  return (
    <PortalAuthLayout>
      <AuthCard title="Accept your invitation" description="Set a password from the administrator-issued, single-use link.">
        <ResetPasswordForm acceptInvite linkToken={typeof token === "string" ? token : null} />
        <AuthSwitch>Already set up? <a href="/login">Return to sign in</a></AuthSwitch>
      </AuthCard>
    </PortalAuthLayout>
  );
}
