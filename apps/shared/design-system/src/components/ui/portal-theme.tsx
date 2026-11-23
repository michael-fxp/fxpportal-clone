"use client";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";

/**
 * Portaled layers (dialogs, select lists, popovers, tooltips) render at the end of the body, out of the frame that themes them.
 * A frame with its own palette (the player shell, issue #171) sets this; each portaled layer then carries the class and the theme itself.
 */
export type PortalTheme = { className: string; theme: "dark" | "light" };
const PortalThemeContext = createContext<PortalTheme | null>(null);

export function PortalThemeProvider({ value, children }: { value: PortalTheme; children: ReactNode }) {
  return <PortalThemeContext.Provider value={value}>{children}</PortalThemeContext.Provider>;
}

/** The class and `data-theme` for a portaled layer's root element; empty outside a themed frame. */
export function usePortalTheme(): { className?: string; "data-theme"?: string } {
  const portal = useContext(PortalThemeContext);
  return portal ? { className: portal.className, "data-theme": portal.theme } : {};
}
