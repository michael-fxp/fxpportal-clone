import type { ReactNode } from "react";
import { AuthLayout } from "@fxp/design-system";

const features = [
  { title: "Role-based workspaces", description: "Admin, Staff, Closer, Player: each sees own workspaces." },
  { title: "Player pipeline", description: "Onboarding to completion, GHL-backed." },
  { title: "Approvals", description: "Review, approve, request changes." },
  { title: "Payment links", description: "Send links, verify receipts." },
  { title: "Closer dashboard", description: "Own registrations, balances, status." },
];

/** The portal's signed-out screen (showcase panel and form). Used by sign-in, password reset, set-password and invitation pages. */
/** `page` is the small sub-text under the brand above the form (the page name). */
export function PortalAuthLayout({ page, children }: { page: string; children: ReactNode }) {
  return (
    <>
      <link rel="preload" as="image" href="/login-player.webp" fetchPriority="high" />
      <AuthLayout brand="FutXPerform Portal" brandLabel={page} brandHref="/login" image="/login-player.webp"
        title="Welcome back"
        description="One portal, every role: players, approvals, payments."
        features={features}>
        {children}
      </AuthLayout>
    </>
  );
}
