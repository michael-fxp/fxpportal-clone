import { AuthCard } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { refusePasswordInUrl } from "@/server/password-url";

export const dynamic = "force-dynamic";

/**
 * The reset link's target (`/reset-password?token=…`, rewritten here by next.config.ts, so the address stays `/reset-password`): with a token it sets the new password;
 * with none (or an empty one) it is the forgot-password form, as the prerendered /reset-password. Rendered per request, never cached (issue #660, slice 6).
 */
export default async function ResetLink({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/reset-password", searchParams);
  const { token } = await searchParams;
  const linkToken = typeof token === "string" ? token : null;
  return (
    <PortalAuthLayout page={linkToken ? "Set new password" : "Forgot password"}>
      <AuthCard title={linkToken ? "Set a new password" : "Forgot password?"}>
        <ResetPasswordForm linkToken={linkToken} />
      </AuthCard>
    </PortalAuthLayout>
  );
}
