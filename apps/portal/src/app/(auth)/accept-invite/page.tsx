import { AuthCard } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";

/** The page behind the one-time activation link in the player's email: the same signed-out layout as /login (photo panel, then the card). */
export default async function AcceptInvite({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return (
    <PortalAuthLayout>
      <AuthCard title="Accept your invitation" description="Set a password from the administrator-issued, single-use link.">
        <ResetPasswordForm acceptInvite linkToken={typeof token === "string" ? token : null} />
        <p className="auth-return"><a className="link" href="/login">Return to sign in</a></p>
      </AuthCard>
    </PortalAuthLayout>
  );
}
