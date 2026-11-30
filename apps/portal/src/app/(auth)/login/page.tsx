import { AuthCard } from "@fxp/design-system";
import { LoginForm } from "@/components/login-form";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { refusePasswordInUrl } from "@/server/password-url";
import { PRIVACY_PATH, PRIVACY_TITLE } from "@/lib/privacy";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/login", searchParams);
  return (
    <PortalAuthLayout page="Sign in">
      <AuthCard hideTitle title="Sign in">
        <LoginForm />
      </AuthCard>
      {/* Issue #279: the Privacy Policy, readable before signing in. */}
      <p className="auth-legal muted"><a className="link" href={PRIVACY_PATH}>{PRIVACY_TITLE}</a></p>
    </PortalAuthLayout>
  );
}
