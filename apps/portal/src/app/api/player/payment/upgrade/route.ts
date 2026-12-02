import { refusePlayerUpgrade } from "@/server/payment-flow";

/**
 * Issue #226 opened this for the player to add window 2 before paying. Issue #359 (R2 §1): the player cannot change their own plan, so this answers 403 and changes nothing; the
 * player uses "Request a change to my plan" and staff change the plan (Change plan on the registration).
 */
export async function POST(request: Request) {
  return refusePlayerUpgrade(request);
}
