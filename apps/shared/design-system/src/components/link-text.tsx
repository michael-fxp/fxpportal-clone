import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";

/**
 * Issue #542: links found inside a text value as it was typed, each shown in place as an icon and a host label that opens in a new tab.
 * Strict rule (decision 6): only `http(s)://` links, `www.` links and bare domains whose top-level domain is on `KNOWN_TLDS` are links. `javascript:`, `data:`,
 * `mailto:`, an email address, `v1.2` and `file.mp4` stay plain text. A bare or `www.` link opens as `https://`; an `http://` link stays http.
 * Pure and offline: no request is made to find or label a link (issue #535).
 */
export type FoundLink = {
  /** Where the link starts and ends in the text (`end` excluded). */
  start: number; end: number;
  /** The link as typed. */
  text: string;
  /** What it opens: `text`, with `https://` added when it was typed without a scheme. */
  href: string;
  /** The host, lower case, without `www.`. */
  host: string;
};

/**
 * Top-level domains a bare link (typed without `http(s)://` or `www.`) may end in, compared in lower case. Short on purpose: words such as "in", "to" and "is" are
 * left out. A `www.` link may end in any TLD of 2 or more letters, since `www.` already shows the intent.
 */
export const KNOWN_TLDS: ReadonlySet<string> = new Set([
  "com", "net", "org", "io", "co", "be", "tv", "me", "app", "dev", "info", "ly", "gl", "gg", "ai", "xyz",
  "uk", "us", "ca", "au", "nz", "ie", "eu", "de", "at", "fr", "es", "it", "nl", "pt", "ch", "se", "no", "dk", "fi", "pl", "gr", "tr", "ru", "br", "ar", "mx", "ph", "sg",
  "jp", "za", "ng", "gh",
]);

/** `findLinks` reads only this many characters of a value; the rest stays plain text, so a huge GHL value cannot stall a page. */
export const LINK_SCAN_LIMIT = 5000;

// A candidate: a scheme link, a www. link, or a bare host with at least one dot (starting only at a token edge, so a long run of letters is tried once), then an
// optional path. Each is checked again below. Every part is linear: no nested repeats.
// A link character; a `,` or `;` right before another `http(s)://` or `www.` ends the link, so "https://a.com,https://b.com" is two links (one fixed-size look-ahead per character).
const LINK_CHAR = String.raw`(?:(?![,;](?:https?:\/\/|www\.))[^\s<>"'\x60])`;
const CANDIDATE = new RegExp(String.raw`https?:\/\/${LINK_CHAR}+|www\.${LINK_CHAR}+|(?<![a-z0-9-])[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#]${LINK_CHAR}*)?`, "gi");
// Just before a link: nothing, a space, punctuation, or `:` and `/` as in "Video:https://…" and "Half1/youtu.be/x". Not a letter, a digit, `@`, `.`, `_`, `-` or `\`,
// so `a@b.com`, `x.y.com` halves and a scheme such as `javascript:` or `mailto:` never start a link.
const BEFORE = /[\p{L}\p{N}@._\-\\]/u;
const UNSAFE_SCHEME = /(?:^|[^a-z])(?:javascript|vbscript|data|blob|file|mailto):$/i;
const TRAILING = new Set([".", ",", ";", ":", "!", "?", "'", '"']);

/** The candidate without the punctuation that ends a sentence: `.`, `,`, `;`, `:`, `!`, `?`, quotes, and a `)` or `]` with no opening pair in the link. Linear. */
function trimEnd(text: string): string {
  let open = 0, close = 0, openSquare = 0, closeSquare = 0;
  for (const char of text) {
    if (char === "(") open++; else if (char === ")") close++; else if (char === "[") openSquare++; else if (char === "]") closeSquare++;
  }
  let end = text.length;
  while (end > 0) {
    const last = text[end - 1];
    if (TRAILING.has(last)) end--;
    else if (last === ")" && open < close) { end--; close--; }
    else if (last === "]" && openSquare < closeSquare) { end--; closeSquare--; }
    else break;
  }
  return text.slice(0, end);
}

/** The link's `href` and host, or null when it is not a link under the strict rule. */
function check(text: string): { href: string; host: string } | null {
  const scheme = /^https?:\/\//i.test(text);
  if (!scheme) {
    const host = text.split(/[/?#]/)[0], labels = host.split("."), tld = (labels.at(-1) ?? "").toLowerCase();
    if (labels.length < 2 || labels.some(label => !label)) return null;
    if (/^www$/i.test(labels[0]) ? !/^[a-z]{2,}$/.test(tld) || labels.length < 3 : !KNOWN_TLDS.has(tld)) return null;
  }
  const href = scheme ? text : `https://${text}`;
  try {
    const url = new URL(href);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".") || url.username || url.password) return null;
    return { href, host: url.hostname.toLowerCase().replace(/^www\./, "") };
  } catch { return null; }
}

/** Every link in the first `LINK_SCAN_LIMIT` characters of `text`, in order, under the strict rule. The text around them is left as it is. */
export function findLinks(text: string): FoundLink[] {
  const found: FoundLink[] = [], scanned = text.slice(0, LINK_SCAN_LIMIT), cut = scanned.length < text.length;
  for (const match of scanned.matchAll(CANDIDATE)) {
    const start = match.index, before = start > 0 ? scanned[start - 1] : "";
    if (before && BEFORE.test(before)) continue;
    // "javascript:https://…" and the like stay text as a whole, though the address after the colon is safe.
    if (before === ":" && UNSAFE_SCHEME.test(scanned.slice(Math.max(0, start - 11), start))) continue;
    // A link cut by the limit would open the wrong address: it stays text.
    if (cut && start + match[0].length === scanned.length) continue;
    const typed = trimEnd(match[0]);
    if (!typed) continue;
    const link = check(typed);
    if (link) found.push({ start, end: start + typed.length, text: typed, ...link });
  }
  return found;
}

export type LinkHost = { label: string; icon: IconName };
const HOSTS: readonly { domains: readonly string[]; label: string; icon: IconName }[] = [
  { domains: ["youtube.com", "youtu.be", "youtube-nocookie.com"], label: "YouTube", icon: "youtube-logo" },
  { domains: ["drive.google.com"], label: "Google Drive", icon: "google-drive-logo" },
  { domains: ["veo.co"], label: "Veo", icon: "link" },
  { domains: ["wyscout.com"], label: "Wyscout", icon: "link" },
];
// Transfermarkt's own country sites only, so `transfermarkt.evil.com` is labelled by its real host.
const TRANSFERMARKT = /(^|\.)transfermarkt\.(com|de|at|ch|co\.uk|com\.tr|es|it|fr|pt|nl|be|us|pl|com\.ar|com\.br|mx|co|co\.in|co\.za|co\.id|com\.au|jp|kr|ru|gr|ro|se|dk|no|my|ph|sg|world)$/;
const onDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** The host map (decision 4): YouTube and Google Drive with their logos; Veo, Wyscout and Transfermarkt (any country) by name; any other host by its name, with the link icon. */
export function linkHost(host: string): LinkHost {
  const name = host.toLowerCase().replace(/^www\./, "");
  const known = HOSTS.find(entry => entry.domains.some(domain => onDomain(name, domain)));
  if (known) return { label: known.label, icon: known.icon };
  if (TRANSFERMARKT.test(name)) return { label: "Transfermarkt", icon: "link" };
  return { label: name, icon: "link" };
}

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
