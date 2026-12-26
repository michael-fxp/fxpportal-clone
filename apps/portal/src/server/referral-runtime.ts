import { cvFormAddress } from "@/lib/cv";
import { todayIn } from "@/lib/payment-plan";
import { referralFormId } from "@/lib/referral";
import { appBaseUrl } from "./approval-notice-runtime";
import { db } from "./db";
import { appEnvironment } from "./environment";
import { referralLink } from "./referrals";
import type { ReferralLink } from "./referrals";
import { envValue } from "./runtime-env";

/** Issue #795: the settings of the referral link. Both are unset until the team has changed the GHL form, and the feature does nothing without them. */
const setting = (name: string) => envValue(name).catch(() => undefined);

/** REFERRAL_FORM_URL: the GHL application form's own address (https; http only on a local run). "" when unset or not usable, also when it holds no GHL form ID. */
export const referralForm = async () => [cvFormAddress(await setting("REFERRAL_FORM_URL"), await appEnvironment())].find(referralFormId) ?? "";
/** REFERRAL_WEBHOOK_SECRET: the secret the GHL workflow sends. */
export const referralSecret = () => setting("REFERRAL_WEBHOOK_SECRET");

/** The link for this page's viewer. None until both settings are there, so nobody shares a link whose applications could not be recorded. */
export async function ownReferralLink(viewer: { id: string; actorId?: string }): Promise<ReferralLink | null> {
  const [form, secret, baseUrl, zone] = await Promise.all([referralForm(), referralSecret(), appBaseUrl(), setting("BUSINESS_TIME_ZONE")]);
  if (!form || !secret || !baseUrl) return null;
  const now = Date.now();
  return referralLink({ database: await db(), baseUrl, today: todayIn(zone || "Asia/Manila", now), now: new Date(now).toISOString() }, viewer);
}
