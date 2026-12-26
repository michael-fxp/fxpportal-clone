import { referralProgress, referralStanding } from "@/lib/referral-rewards";
import type { ReferralProgress } from "@/lib/referral-rewards";
import { ownNextWindow } from "./next-window";
import { readReferralStanding } from "./referral-rewards";

/** What the referral card shows for this player. The price is only their own (`ownNextWindow`): a completed player on a contact that may be a sibling's gets none. */
export async function ownReferralProgress(database: D1Database, accountId: string, now: number, zone?: string): Promise<ReferralProgress> {
  const [standing, offer] = await Promise.all([readReferralStanding(database, accountId, now), ownNextWindow(database, accountId)]);
  return referralProgress(standing ?? referralStanding({ applications: [], rewards: [], settlements: [] }, now), offer?.priceMinor ?? null, now, zone);
}
