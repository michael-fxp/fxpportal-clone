import type { Manual } from "./types";
import { onboardingManual } from "./onboarding";
import { userManagementManual } from "./user-management";

/** The manuals of the User Manual page, in table order (plan 0101). Add a manual here and give it screenshots in scripts/manual-screenshots.ts. */
export const MANUALS: readonly Manual[] = [userManagementManual, onboardingManual];

/** The manual with this id, or undefined. */
export const manualById = (id: string | null | undefined): Manual | undefined => (id ? MANUALS.find(manual => manual.id === id) : undefined);
