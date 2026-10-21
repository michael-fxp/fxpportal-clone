import { AuthCard } from "@fxp/design-system";
import { LoginForm } from "@/components/login-form";
import { PortalAuthLayout } from "@/components/portal-auth-layout";

export default function Login() {
  return (
    <PortalAuthLayout>
      <AuthCard title="Sign in" description="Use your Futxperform Hub email and password.">
        <LoginForm />
      </AuthCard>
    </PortalAuthLayout>
  );
}
