import { db } from "@/server/db";
import { referralActionRoute } from "@/server/referral-actions";
import { sessionUser } from "@/server/session-user";

/** Issue #797: one change of an admin on the Referrals page. It only records what a person did. */
export async function POST(request: Request) {
  return referralActionRoute(request, { database: await db() }, await sessionUser(request));
}
