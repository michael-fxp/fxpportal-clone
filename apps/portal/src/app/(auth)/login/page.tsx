import { AuthCard } from "@fxp/design-system";
import { LoginForm } from "@/components/login-form";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { refusePasswordInUrl } from "@/server/password-url";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/login", searchParams);
  return (
    <PortalAuthLayout page="Sign in">
      <AuthCard hideTitle title="Sign in">
        <LoginForm />
      </AuthCard>
    </PortalAuthLayout>
  );
}
