import { AuthCard } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { db } from "@/server/db";
import { refusePasswordInUrl } from "@/server/password-url";
import { envValue } from "@/server/runtime-env";
import { tickOfLink } from "@/server/set-password-consent";

export const dynamic = "force-dynamic";

/**
 * The reset link's target (`/reset-password?token=…`, rewritten here by next.config.ts, so the address stays `/reset-password`): with a token it sets the new password;
 * with none (or an empty one) it is the forgot-password form, as the prerendered /reset-password. Rendered per request, never cached (issue #660, slice 6).
 */
export default async function ResetLink({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/reset-password", searchParams);
  const { token } = await searchParams;
  const linkToken = typeof token === "string" ? token : null;
  // Issue #791: an invite link opened here needs the same Privacy Policy tick as on /accept-invite. A reset link has none.
  const privacyTick = linkToken ? await db().then(async database => tickOfLink(database, linkToken, Date.now(), await envValue("BUSINESS_TIME_ZONE"))).catch(() => null) : null;
  return (
    <PortalAuthLayout page={linkToken ? "Set new password" : "Forgot password"}>
      <AuthCard title={linkToken ? "Set a new password" : "Forgot password?"}>
        <ResetPasswordForm linkToken={linkToken} privacyTick={privacyTick} />
      </AuthCard>
    </PortalAuthLayout>
  );
}
