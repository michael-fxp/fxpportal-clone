"use client";
import { createContext } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { StepList } from "@fxp/design-system";
import { stepFromQuery, stepSearch } from "@/lib/player-wizard";
import type { WizardStep, WizardStepId } from "@/lib/player-wizard";

export const PLAYER_HOME = "/player/home";

/** Issue #537: the layout's steps are still streaming (Home waits before it compares). */
export const STEPS_PENDING = "pending" as const;
/** The sidebar's steps (from the layout), so Home can see that they are out of date. */
export const SidebarStepsContext = createContext<readonly WizardStep[] | undefined | typeof STEPS_PENDING>(undefined);

/** Set to the step id before a step opens Home from another page: the wizard focuses that step's heading once on mount, only if it is the step on screen. */
export const FOCUS_STEP_KEY = "fxp-wizard-focus";

/**
 * Home's steps differ from the sidebar's: the layout computed them before a change and was not re-rendered, or it could not read them (no list), so a refresh brings
 * the list back once Home has read the record.
 */
export const stepsDiffer = (a: readonly WizardStep[] | undefined, b: readonly WizardStep[]) => !a || a.length !== b.length || a.some((step, index) => step.state !== b[index].state || step.phase !== b[index].phase);

export const focusHeading = () => {
  document.querySelector(".player-wizard")?.scrollIntoView({ block: "start" });
  document.querySelector<HTMLElement>(".player-wizard .ds-wizard-panel__title")?.focus({ preventScroll: true });
};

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
    if (target.push === "router") {
      try { sessionStorage.setItem(FOCUS_STEP_KEY, id); } catch { /* storage blocked: focus stays where it was */ }
      router.push(target.url);
    }
    else if (id !== selected) window.history.pushState(null, "", target.url);
    // The step already on screen: the wizard does not change, so focus goes to its heading here (the drawer that held the button closes on a phone).
    else focusHeading();
  }
  return <StepList variant="sidebar" numbered label="Setup steps" steps={steps} selected={selected} onSelect={select} className="player-sidebar-steps" />;
}
