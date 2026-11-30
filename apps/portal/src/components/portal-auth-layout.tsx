import type { ReactNode } from "react";
import { AuthLayout } from "@fxp/design-system";

/** Issue #172 (brief 4.1): the player-facing tagline under the headline. No staff feature chips. */
export const AUTH_TAGLINE = "Your pathway starts here.";
export const AUTH_TITLE = "Welcome back";

/** The portal's signed-out screen (showcase panel and form). Used by sign-in, password reset, set-password and invitation pages.
 * Issue #310: always in the player theme, for staff and players alike (a route can't tell them apart before sign-in); staff get their own theme back after sign-in. */
/** `page` is the small sub-text under the brand above the form (the page name). `title` replaces "Welcome back" (the invite greeting). */
export function PortalAuthLayout({ page, title = AUTH_TITLE, children }: { page: string; title?: string; children: ReactNode }) {
  return (
    <>
      <link rel="preload" as="image" href="/login-player.webp" fetchPriority="high" />
      <AuthLayout brand="FUTXPERFORM Portal" brandLabel={page} brandHref="/login" image="/login-player.webp" playerTheme
        title={title}
        description={AUTH_TAGLINE}>
        {children}
      </AuthLayout>
    </>
  );
}
