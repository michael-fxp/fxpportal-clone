import type { ReactNode } from "react";

/** Pure helpers. No hooks, so server components can import them. */
export type Option = string | { value: string; label: string; disabled?: boolean; /** Shown left of the label (Dropdown only). Decorative: the label names the option. */ icon?: ReactNode;
  /** A heading the option sits under (SelectionDropdown only), for example a position family. Options of one group should be next to each other. */ group?: string };
export type NormalizedOption = { value: string; label: string; disabled?: boolean; icon?: ReactNode; group?: string };

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
export const normalizeOptions = (options: readonly Option[]): NormalizedOption[] =>
  options.map(option => (typeof option === "string" ? { value: option, label: option } : { ...option, value: String(option.value) }));

/** True when `pathname` is `href` or a child of it. "/" only matches itself. */
export function isActivePath(pathname: string, href: string) {
  const clean = (value: string) => (value.length > 1 ? value.replace(/\/+$/, "") : value);
  const path = clean(pathname.split(/[?#]/)[0]), target = clean(href.split(/[?#]/)[0]);
  return target === "/" ? path === "/" : path === target || path.startsWith(target + "/");
}

/** The href that marks the current page among several: the longest one that matches, so /closers/players lights up its own item and not also /closers. */
export function activeHref(pathname: string, hrefs: readonly string[]) {
  return hrefs.filter(href => isActivePath(pathname, href)).sort((a, b) => b.length - a.length)[0];
}

/** Up to two initials for an avatar. */
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join("").toUpperCase() || "?";
