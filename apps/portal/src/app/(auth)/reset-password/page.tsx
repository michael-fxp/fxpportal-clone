import { AuthCard } from "@fxp/design-system";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { ResetPasswordForm } from "@/components/reset-password-form";

/**
 * Forgot password: asks for the email, on the same signed-out layout as /login. Issue #660 (slice 6): prerendered and kept in Cloudflare's cache in front of the
 * Worker (src/server/edge-cache.ts). The reset link's `/reset-password?token=…` is rewritten to `/reset-password/link` (next.config.ts), which reads the token per
 * request. A password in the query is stripped by worker.ts before either page (src/server/password-redirect.ts).
 */
export default function Reset() {
  return (
    <PortalAuthLayout page="Forgot password">
      <AuthCard title="Forgot password?">
        <ResetPasswordForm linkToken={null} />
      </AuthCard>
    </PortalAuthLayout>
  );
}
