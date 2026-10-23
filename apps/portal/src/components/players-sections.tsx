"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Tabs } from "@fxp/design-system";
import { OnboardingForm } from "./onboarding-form";
import { PlayersPage } from "./players-page";

export type PlayersSection = "management" | "onboarding";
const SECTIONS = [{ value: "management", label: "Player Management" }, { value: "onboarding", label: "Onboarding Player" }];

/**
 * Players → Player Management (default) and Onboarding Player (admins only). The section is kept in the URL (`?section=onboarding`), so it can be
 * linked and survives a reload. Each section stays mounted once opened, so filters and a half-filled form are not lost when switching.
 * Showing or hiding the tab is only layout: the onboarding API checks the admin session on every request.
 */
export function PlayersSections({ admin, section }: { admin: boolean; section: PlayersSection }) {
  const router = useRouter();
  const [opened, setOpened] = useState<Record<PlayersSection, boolean>>({ management: section === "management", onboarding: section === "onboarding" });
  const current = admin ? section : "management";
  function choose(value: string) {
    const next = value === "onboarding" ? "onboarding" : "management";
    setOpened(state => ({ ...state, [next]: true }));
    router.push(next === "onboarding" ? "/players?section=onboarding" : "/players", { scroll: false });
  }
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Manage player profiles, statuses, and partner visibility.</p><h1>Player Management</h1></div>
      {admin && <Tabs tabs={SECTIONS} active={current} onChange={choose} label="Players sections" id="players-sections" panelId="players-section-panel" />}
      <div id="players-section-panel" role={admin ? "tabpanel" : undefined} aria-labelledby={admin ? `players-sections-tab-${current}` : undefined}>
        {(opened.management || current === "management") && <div hidden={current !== "management"}><PlayersPage /></div>}
        {admin && (opened.onboarding || current === "onboarding") && (
          <div hidden={current !== "onboarding"}>
            <div className="admin-grid">
              <p className="muted">Enter the player&apos;s details and payment receipt. The submission goes to Player Approvals; the player is not added to Player Management until it is approved.</p>
              <OnboardingForm />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
