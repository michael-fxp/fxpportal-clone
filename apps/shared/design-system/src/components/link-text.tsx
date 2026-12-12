import type { ReactNode } from "react";
import { Icon } from "./icons";

// Issue #545: the pure helpers live in links.ts (no React), re-exported here for the package barrel.
export { KNOWN_TLDS, LINK_SCAN_LIMIT, findLinks, linkHost } from "./links";
export type { FoundLink, LinkHost } from "./links";
import { findLinks, linkHost } from "./links";

/**
 * A text value with each link found by `findLinks` replaced in place by an icon, its host label and an external-link mark. Each link opens in a new tab with
 * `rel="noopener noreferrer"`, and its full address is the tooltip. A value with no link renders as the plain text.
 */
export function LinkText({ text, className }: { text: string; className?: string }) {
  const links = findLinks(text);
  if (!links.length) return <>{text}</>;
  const parts: ReactNode[] = [];
  let at = 0;
  for (const link of links) {
    if (link.start > at) parts.push(text.slice(at, link.start));
    const host = linkHost(link.host);
    parts.push(
      <a key={link.start} className="ds-link-text__link" href={link.href} target="_blank" rel="noopener noreferrer" title={link.href}>
        <Icon name={host.icon} size={16} /><span className="ds-link-text__label">{host.label}</span><Icon name="external-link" size={14} />
      </a>,
    );
    at = link.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return <span className={className ? `ds-link-text ${className}` : "ds-link-text"}>{parts}</span>;
}
