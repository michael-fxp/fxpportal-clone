"use client";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useRouter } from "@/lib/router";
import { WizardLayout, WizardPanel } from "@fxp/design-system";
import { PAYMENT_STEP_TITLE } from "@/lib/player-wizard";
import { useCrumbTitle } from "./crumb-title";

/**
 * Step 1 of a player who has not paid (UI refresh): the terms and the payment inside the portal, in place of any page they open. Any other address is replaced with Home,
 * since every other page is locked until the payment is sent.
 */
export function PlayerPaymentStep({ children }: { children: ReactNode }) {
  const pathname = usePathname(), router = useRouter();
  useCrumbTitle(`1. ${PAYMENT_STEP_TITLE}`);
  useEffect(() => { if (pathname !== "/player/home") router.replace("/player/home"); }, [pathname, router]);
  return (
    <WizardLayout embedded className="player-wizard">
      <WizardPanel title={PAYMENT_STEP_TITLE} headerHidden wide>{children}</WizardPanel>
    </WizardLayout>
  );
}
