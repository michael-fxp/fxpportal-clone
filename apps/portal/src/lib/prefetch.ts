/**
 * Issue #537 (PRD #535, decision 9): what a hovered or focused link prefetches. Only an in-app page of this portal: never another origin, an API route, a download,
 * a mailto: or tel: link, or the page already on screen. Answers the path and query, or null.
 */
export function prefetchTarget(href: unknown, current?: string): string | null {
  const raw = typeof href === "string" ? href : href && typeof href === "object" ? hrefOf(href as { pathname?: unknown; query?: unknown; search?: unknown }) : null;
  if (!raw) return null;
  const base = current ?? "http://portal.local/";
  let url: URL, here: URL;
  try { url = new URL(raw, base); here = new URL(base); } catch { return null; }
  if (url.origin !== here.origin || !/^https?:$/.test(url.protocol)) return null;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return null;
  const target = url.pathname + url.search;
  return current && target === here.pathname + here.search ? null : target;
}

function hrefOf(href: { pathname?: unknown; query?: unknown; search?: unknown }): string | null {
  if (typeof href.pathname !== "string") return null;
  if (typeof href.search === "string" && href.search) return href.pathname + (href.search.startsWith("?") ? href.search : `?${href.search}`);
  if (href.query && typeof href.query === "object") {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(href.query as Record<string, unknown>)) if (value !== undefined && value !== null) params.append(key, String(value));
    const search = params.toString();
    return search ? `${href.pathname}?${search}` : href.pathname;
  }
  return href.pathname;
}
