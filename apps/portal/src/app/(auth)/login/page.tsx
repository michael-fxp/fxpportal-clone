import { AuthCard, AuthLayout } from "@fxp/design-system";
import { LoginForm } from "@/components/login-form";

const features = [
  { title: "One login", description: "Use the account created for you by Futxperform." },
  { title: "Workspace access", description: "Open the tools assigned to your role." },
  { title: "Team availability", description: "Keep your current working status visible." },
  { title: "Secure access", description: "Your permissions remain role-based and protected." },
];

export default function Login() {
  return (
    <>
      <link rel="preload" as="image" href="/login-player.webp" fetchPriority="high" />
      <AuthLayout brand="FUTXPERFORM" brandLabel="Operations hub" brandHref="/login" image="/login-player.webp"
        eyebrow="Built by players. For players." title={<>One team.<br />One secure hub.</>}
        description="Access your Futxperform workspaces, update your availability and continue your daily operations from one central place."
        features={features} footnote={<>Secure password access <span aria-hidden="true">•</span> Role-based permissions</>}>
        <AuthCard eyebrow="Futxperform · Hub" title="Sign in" description="Use your Futxperform Hub email and password.">
          <LoginForm />
        </AuthCard>
      </AuthLayout>
    </>
  );
}
