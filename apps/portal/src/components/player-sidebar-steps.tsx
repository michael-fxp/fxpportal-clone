"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { StepList } from "@fxp/design-system";
import { stepFromQuery, stepSearch } from "@/lib/player-wizard";
import type { WizardStep, WizardStepId } from "@/lib/player-wizard";

export const PLAYER_HOME = "/player/home";

/** Where pressing a step goes: on Home the address only changes `?step=` (no page load); from another page it opens Home on that step. */
export function sidebarStepTarget(pathname: string, search: string, id: WizardStepId): { push: "history" | "router"; url: string } {
  return pathname === PLAYER_HOME ? { push: "history", url: stepSearch(search, id) } : { push: "router", url: `${PLAYER_HOME}?step=${id}` };
}

/**
 * The player's wizard steps at the top of the sidebar (issue #143): the step on screen is marked only on Home. Pressing a step on Home changes `?step=`,
 * which the wizard reads; on another page (My profile, Settings) it opens Home on that step. Below 900px it is in the sidebar drawer, which closes on a press.
 */
export function PlayerSidebarSteps({ steps }: { steps: readonly WizardStep[] }) {
  const pathname = usePathname(), params = useSearchParams(), router = useRouter();
  const home = pathname === PLAYER_HOME, selected = home ? stepFromQuery({ step: params.get("step"), tab: params.get("tab") }, steps) : "";
  function select(id: string) {
    const target = sidebarStepTarget(pathname, window.location.search, id as WizardStepId);
    if (target.push === "router") router.push(target.url);
    else if (id !== selected) window.history.pushState(null, "", target.url);
    // The step already on screen: the wizard does not change, so focus goes to its heading here (the drawer that held the button closes on a phone).
    else document.querySelector<HTMLElement>(".player-wizard .ds-wizard-panel__title")?.focus({ preventScroll: true });
  }
  return <StepList variant="sidebar" label="Setup steps" steps={steps} selected={selected} onSelect={select} className="player-sidebar-steps" />;
}
