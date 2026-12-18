import type { ReactNode } from "react";
import { AuthLayout } from "@fxp/design-system";
import type { AuthFeature, AuthMedia } from "@fxp/design-system";

/** The owner's hero photo (798 px wide, so the widths stop there): AVIF first, WebP behind it. Generated into `public/` (see the commit that added them); the shell preloads the AVIF set and loads the `<img>` first. */
const widths = [400, 600, 798] as const;
const set = (extension: "avif" | "webp") => widths.map(width => `/auth-hero-${width}.${extension} ${width}w`).join(", ");
export const AUTH_HERO: AuthMedia = {
  sources: [{ type: "image/avif", srcSet: set("avif") }, { type: "image/webp", srcSet: set("webp") }],
  src: "/auth-hero-798.webp", width: 798, height: 813,
  // The photo is 7/12 of the window from 1000px (the shell's own breakpoint) and the whole width under it.
  sizes: "(min-width: 1000px) 59vw, 100vw",
  alt: "Two football players competing on the pitch",
};
export const AUTH_STATEMENT = { title: "Your pathway starts here.", description: "Onboarding, match video, and verified club trials in one place." };
export const AUTH_FEATURES: readonly AuthFeature[] = [
  { icon: "video-camera", title: "Match Reels", description: "Edited for scouts" },
  { icon: "shield", title: "Verified Trials", description: "Direct club intros" },
  { icon: "chat-dots", title: "Team Support", description: "1-on-1 guidance" },
];

/**
 * The portal's signed-out screen: sign in, password reset, set password, the invitation and /launch. Issue #310: always in the player theme, for staff and players alike (a route can't tell them
 * apart before sign-in); staff get their own theme back after sign-in. `page` is the name of the page for screen readers; the card's own title is the page's heading.
 */
export function PortalAuthLayout({ page, children }: { page: string; children: ReactNode }) {
  return (
    <AuthLayout brand="FUTXPERFORM" brandHref="/login" media={AUTH_HERO} statement={AUTH_STATEMENT} features={AUTH_FEATURES} label={page}
      // Issue #279: the Privacy Policy, readable before signing in.
      footer={<><a href="/privacy">Privacy Policy</a><span>© {new Date().getFullYear()} FUTXPERFORM. All rights reserved.</span></>}>
      {children}
    </AuthLayout>
  );
}
