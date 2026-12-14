"use client";
import { forwardRef, useContext, useRef } from "react";
import type { ComponentProps, FocusEvent, MouseEvent } from "react";
import Link from "next/link";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { prefetchTarget } from "@/lib/prefetch";

/**
 * Issue #533: Next's Link without its own prefetch, for the sidebar, the player's tabs and the conversation lists. Their viewport prefetches sent about 15 RSC requests per
 * page load, each a full Worker request, and a failed one (a Cloudflare 503) made Next.js reload the page. The page still loads on click.
 * Issue #537 (PRD #535, decision 9): the link prefetches when the pointer rests on it or it gets keyboard focus, once per link, never when the page loads or it scrolls into view.
 */
export const NavLink = forwardRef<HTMLAnchorElement, ComponentProps<typeof Link>>(function NavLink({ onMouseEnter, onFocus, ...props }, ref) {
  // The router Link itself reads: null outside the app router (a static render in a test), where nothing prefetches.
  const router = useContext(AppRouterContext), done = useRef<string | null>(null);
  const prefetch = () => {
    const target = prefetchTarget(props.href, typeof location === "undefined" ? undefined : location.href);
    if (!router || !target || done.current === target) return;
    done.current = target;
    try { router.prefetch(target); } catch { /* a prefetch is only a head start */ }
  };
  return <Link prefetch={false} {...props} ref={ref}
    onMouseEnter={(event: MouseEvent<HTMLAnchorElement>) => { prefetch(); onMouseEnter?.(event); }}
    onFocus={(event: FocusEvent<HTMLAnchorElement>) => { prefetch(); onFocus?.(event); }} />;
});
