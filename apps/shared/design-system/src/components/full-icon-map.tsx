"use client";
import type { ReactNode } from "react";
import { IconMapContext } from "./icon-context";
import { icons } from "./icon-map";

/** Issue #660: gives every client `<Icon>` below it the full icon map. The signed-in shells' layouts render it; the sign-in pages do not, so they never load the map. */
export function FullIconMap({ children }: { children: ReactNode }) {
  return <IconMapContext.Provider value={icons}>{children}</IconMapContext.Provider>;
}
