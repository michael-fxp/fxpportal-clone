"use client";

import { useRouter } from "next/navigation";
import { Tabs } from "@fxp/design-system";

const PAGES = [{ value: "players", label: "Players", href: "/closers" }, { value: "onboarding", label: "Onboarding", href: "/closers/onboarding" }] as const;

/** The two tabs of the Closers page (plan 0033). Each tab is its own route, so refresh and the back button keep the tab. */
export function CloserTabs({ active }: { active: "players" | "onboarding" }) {
  const router = useRouter();
  return <Tabs id="closer-pages" label="Closers sections" tabs={PAGES.map(({ value, label }) => ({ value, label }))} active={active} onChange={value => { const next = PAGES.find(page => page.value === value); if (next && value !== active) router.push(next.href); }} />;
}
