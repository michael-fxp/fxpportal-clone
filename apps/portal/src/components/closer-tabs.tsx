"use client";

import { useRouter } from "next/navigation";
import { Tabs } from "@fxp/design-system";

export const CLOSER_PAGES = [{ value: "dashboard", label: "Dashboard", href: "/closers" }, { value: "players", label: "My Players", href: "/closers/players" }] as const;
export type CloserPage = typeof CLOSER_PAGES[number]["value"];

/**
 * The two tabs of the Closers area (plans 0033, 0050): the dashboard and My Players. Each tab is its own route, so refresh and the back button keep the tab.
 * They are shown on those two pages only; the onboarding form and a player's page have no tab strip.
 */
export function CloserTabs({ active }: { active: CloserPage }) {
  const router = useRouter();
  return <Tabs id="closer-pages" label="Closers sections" tabs={CLOSER_PAGES.map(({ value, label }) => ({ value, label }))} active={active} onChange={value => { const next = CLOSER_PAGES.find(page => page.value === value); if (next && value !== active) router.push(next.href); }} />;
}
