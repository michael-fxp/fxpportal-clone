import type { Metadata } from "next";
import { notFoundMetadata } from "@/lib/not-found";
import { NotFoundPanel, PublicLayout, ThemeProvider } from "@fxp/design-system";

export const metadata: Metadata = notFoundMetadata;

/**
 * Every address that matches no page (plan 0087, decision 3): the branded not-found page, outside the signed-in shell.
 * Issue #660 (slice 6): Next.js renders this page into every route's tree, so it reads no cookie, or no page could be prerendered. Its light/dark switch gets the
 * theme context with no server-read preference: it takes the one the head script set from the cookie right after hydration.
 */
export default function NotFound() {
  return <ThemeProvider><PublicLayout brandLabel="Portal" brandHref="/"><NotFoundPanel backHref="/" backLabel="Back to the portal" /></PublicLayout></ThemeProvider>;
}
