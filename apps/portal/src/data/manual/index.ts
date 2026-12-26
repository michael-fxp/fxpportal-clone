import type { Manual } from "./types";
import { cvReviewManual } from "./cv-review";
import { onboardingManual } from "./onboarding";
import { userManagementManual } from "./user-management";
import { lineLibraryManual } from "./line-library";
import { shortlistManual } from "./shortlist";
import { referralsManual } from "./referrals";

/** The manuals of the User Manual page, in table order (plans 0101, 0102). Add a manual here and give it screenshots in scripts/manual-screenshots.ts. */
export const MANUALS: readonly Manual[] = [userManagementManual, onboardingManual, cvReviewManual, lineLibraryManual, shortlistManual, referralsManual];

/** The manual with this id, or undefined. */
export const manualById = (id: string | null | undefined): Manual | undefined => (id ? MANUALS.find(manual => manual.id === id) : undefined);
