import type { ReactNode } from "react";
import { AuthLayout } from "@fxp/design-system";
import type { AuthBackdrop, AuthFeature, AuthMedia } from "@fxp/design-system";

/**
 * The owner's hero image (1024 px square, so the widths stop there): AVIF first, WebP behind it. The shell preloads the AVIF set and loads the `<img>` first.
 * Issue #660 (slice 3): each name carries the first 8 hex of the file's SHA-256, so public/_headers can cache `/auth-hero-*` for a year as immutable. A new image
 * gets new names (tests/static-headers.test.ts fails on a name that does not match its bytes and prints the right one).
 */
export const AUTH_HERO_FILES = {
  avif: { 480: "auth-hero-480.83cb2116.avif", 768: "auth-hero-768.7d4d058c.avif", 1024: "auth-hero-1024.304b7f0f.avif" },
  webp: { 480: "auth-hero-480.79353aec.webp", 768: "auth-hero-768.702e95eb.webp", 1024: "auth-hero-1024.62d8d388.webp" },
} as const;
const widths = [480, 768, 1024] as const;
const set = (extension: keyof typeof AUTH_HERO_FILES) => widths.map(width => `/${AUTH_HERO_FILES[extension][width]} ${width}w`).join(", ");
export const AUTH_HERO: AuthMedia = {
  sources: [{ type: "image/avif", srcSet: set("avif") }, { type: "image/webp", srcSet: set("webp") }],
  src: `/${AUTH_HERO_FILES.webp[1024]}`, width: 1024, height: 1024,
  // The image is 7/12 of the window from 1000px (the shell's own breakpoint) and the whole width under it.
  sizes: "(min-width: 1000px) 59vw, 100vw",
  alt: "A football player running with the ball beside the FUTXPERFORM pathway: player positioning, direct introductions, trials and opportunities, review and recalibrate",
};
/** The wall of signed-player posts behind the shell (the owner's "On the call" deck): 1800 x 896, cropped to its posts so it repeats without a seam, and darkened to 40% in the file, which halves its size. Named like the hero. */
export const AUTH_WALL_FILES = { avif: "auth-hero-wall-1800.670a0d8a.avif", webp: "auth-hero-wall-1800.4eaef25e.webp" } as const;
export const AUTH_WALL: AuthBackdrop = { avif: `/${AUTH_WALL_FILES.avif}`, webp: `/${AUTH_WALL_FILES.webp}` };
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
    <AuthLayout brand="FUTXPERFORM" brandHref="/login" media={AUTH_HERO} backdrop={AUTH_WALL} statement={AUTH_STATEMENT} features={AUTH_FEATURES} label={page} signedIn={signedIn}
      // Issue #279: the Privacy Policy, readable before signing in.
      footer={<><a href="/privacy">Privacy Policy</a><span>© {new Date().getFullYear()} FUTXPERFORM. All rights reserved.</span></>}>
      {children}
    </AuthLayout>
  );
}
