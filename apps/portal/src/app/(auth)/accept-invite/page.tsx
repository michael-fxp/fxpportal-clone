import { AuthCard } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { refusePasswordInUrl } from "@/server/password-url";

/** The page behind the one-time activation link in the player's email: the same signed-out layout as /login (photo panel, then the card). */
export default async function AcceptInvite({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/accept-invite", searchParams);
  const { token } = await searchParams;
  return (
    <PortalAuthLayout page="Accept invitation">
      <AuthCard hideTitle title="Accept your invitation">
        <ResetPasswordForm acceptInvite linkToken={typeof token === "string" ? token : null} />
      </AuthCard>
    </PortalAuthLayout>
  );
}
