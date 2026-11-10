import type { ReactNode } from "react";
import { AuthLayout } from "@fxp/design-system";

const features = [
  { title: "One login", description: "Use the account created for you by Futxperform." },
  { title: "Workspace access", description: "Open the tools assigned to your role." },
  { title: "Team availability", description: "Keep your current working status visible." },
  { title: "Secure access", description: "Your permissions remain role-based and protected." },
];

/** The portal's signed-out screen (showcase panel and form). Used by sign-in, password reset, set-password and invitation pages. */
export function PortalAuthLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <link rel="preload" as="image" href="/login-player.webp" fetchPriority="high" />
      <AuthLayout brand="FUTXPERFORM" brandLabel="Operations hub" brandHref="/login" image="/login-player.webp"
        title="Welcome back to the FUTXPERFORM Operations hub"
        description="One secure login for the tools assigned to your role: onboarding, players, payments and approvals."
        features={features} footnote={<>Secure password access <span aria-hidden="true">•</span> Role-based permissions</>}>
        {children}
      </AuthLayout>
    </>
  );
}
