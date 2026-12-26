import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { referralForm, referralSecret } from "@/server/referral-runtime";
import { referralApplicationWebhook } from "@/server/referral-webhook";

/** Issue #795: a GHL workflow tells the portal that an application arrived. The shared secret is the only gate; see src/server/referral-webhook.ts. */
export async function POST(request: Request) {
  return referralApplicationWebhook(request, { secret: await referralSecret(), form: await referralForm(), config: ghlConfig, database: db });
}
