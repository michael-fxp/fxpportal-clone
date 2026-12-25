import type { ReactNode } from "react";
import { AuthLayout } from "@fxp/design-system";
import type { AuthFeature, AuthMedia } from "@fxp/design-system";

/**
 * The owner's hero photo (798 px wide, so the widths stop there): AVIF first, WebP behind it. The shell preloads the AVIF set and loads the `<img>` first.
 * Issue #660 (slice 3): each name carries the first 8 hex of the file's SHA-256, so public/_headers can cache `/auth-hero-*` for a year as immutable. A new photo
 * gets new names (tests/static-headers.test.ts fails on a name that does not match its bytes and prints the right one).
 */
export const AUTH_HERO_FILES = {
  avif: { 400: "auth-hero-400.fc107922.avif", 600: "auth-hero-600.514ed36d.avif", 798: "auth-hero-798.276362cd.avif" },
  webp: { 400: "auth-hero-400.53cf4be4.webp", 600: "auth-hero-600.20745467.webp", 798: "auth-hero-798.043db13b.webp" },
} as const;
const widths = [400, 600, 798] as const;
const set = (extension: keyof typeof AUTH_HERO_FILES) => widths.map(width => `/${AUTH_HERO_FILES[extension][width]} ${width}w`).join(", ");
export const AUTH_HERO: AuthMedia = {
  sources: [{ type: "image/avif", srcSet: set("avif") }, { type: "image/webp", srcSet: set("webp") }],
  src: `/${AUTH_HERO_FILES.webp[798]}`, width: 798, height: 813,
  // The photo is 7/12 of the window from 1000px (the shell's own breakpoint) and the whole width under it.
  sizes: "(min-width: 1000px) 59vw, 100vw",
  alt: "Two football players competing on the pitch",
};
export const AUTH_STATEMENT = { title: "Your pathway starts here.", description: "Onboarding, your CV, highlight videos and club opportunities, all in one place." };
export const AUTH_FEATURES: readonly AuthFeature[] = [
  { icon: "video-camera", title: "Match Reels", description: "Edited for scouts" },
  { icon: "shield", title: "Club Opportunities", description: "Researched openings" },
  { icon: "chat-dots", title: "Team Support", description: "1-on-1 guidance" },
];

/**
 * The portal's signed-out screen: sign in, password reset, set password, the invitation and /launch. Issue #310: always in the player theme, for staff and players alike (a route can't tell them
 * apart before sign-in); staff get their own theme back after sign-in. `page` is the name of the page for screen readers; the card's own title is the page's heading.
 * `signedIn`: the page needs a session (only /change-password).
 */
export function PortalAuthLayout({ page, signedIn, children }: { page: string; signedIn?: boolean; children: ReactNode }) {
  return (
    <AuthLayout brand="FUTXPERFORM" brandHref="/login" media={AUTH_HERO} statement={AUTH_STATEMENT} features={AUTH_FEATURES} label={page} signedIn={signedIn}
      // Issue #279: the Privacy Policy, readable before signing in.
      footer={<><a href="/privacy">Privacy Policy</a><span>© {new Date().getFullYear()} FUTXPERFORM. All rights reserved.</span></>}>
      {children}
    </AuthLayout>
  );
}
