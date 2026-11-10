import { AuthCard, AuthSwitch } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { refusePasswordInUrl } from "@/server/password-url";

/** Forgot password (no token: asks for the email) and the reset link's target (token: sets the new password), on the same signed-out layout as /login. */
export default async function Reset({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/reset-password", searchParams);
  const { token } = await searchParams;
  const linkToken = typeof token === "string" ? token : null;
  return (
    <PortalAuthLayout>
      <AuthCard title={linkToken ? "Set a new password" : "Forgot password?"}
        description={linkToken ? "Choose a new password of at least 8 characters." : "Enter your login email and we will send you a link to reset your password."}>
        <ResetPasswordForm linkToken={linkToken} />
        <AuthSwitch>Remembered it? <a href="/login">Back to sign in</a></AuthSwitch>
      </AuthCard>
    </PortalAuthLayout>
  );
}
