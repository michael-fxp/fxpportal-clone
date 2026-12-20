import { AuthCard } from "@fxp/design-system";
import { LoginForm } from "@/components/login-form";
import { PortalAuthLayout } from "@/components/portal-auth-layout";

/**
 * Issue #660 (slice 6): prerendered at build and kept in Cloudflare's cache in front of the Worker (src/server/edge-cache.ts), so it reads nothing per request.
 * A password in the query is stripped by worker.ts before this page (src/server/password-redirect.ts). A signed-in visitor gets the same form, as before.
 */
export default function Login() {
  return (
    <PortalAuthLayout page="Sign in">
      <AuthCard title="Sign in">
        <LoginForm />
      </AuthCard>
    </PortalAuthLayout>
  );
}
