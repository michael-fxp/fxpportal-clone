"use client";
import { forwardRef } from "react";
import type { ComponentProps } from "react";
import Link from "next/link";

/**
 * Issue #533: Next's Link without prefetch, for the sidebar, the player's tabs and the conversation lists. Their prefetches sent about 15 RSC requests per page load, each a
 * full Worker request, and a failed one (a Cloudflare 503) made Next.js reload the page. The page still loads on click.
 */
export const NavLink = forwardRef<HTMLAnchorElement, ComponentProps<typeof Link>>(function NavLink(props, ref) {
  return <Link prefetch={false} {...props} ref={ref} />;
});
