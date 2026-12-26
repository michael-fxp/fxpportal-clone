import { cvFormAddress } from "@/lib/cv";
import { todayIn } from "@/lib/payment-plan";
import { referralFormId } from "@/lib/referral";
import { appBaseUrl } from "./approval-notice-runtime";
import { db } from "./db";
import { appEnvironment } from "./environment";
import { ownReferralProgress } from "./referral-progress";
import type { ReferralProgress } from "@/lib/referral-rewards";
import { referralLink } from "./referrals";
import type { ReferralLink } from "./referrals";
import { envValue } from "./runtime-env";

/** Issue #795: the settings of the referral link. Both are unset until the team has changed the GHL form, and the feature does nothing without them. */
const setting = (name: string) => envValue(name).catch(() => undefined);

/** REFERRAL_FORM_URL: the GHL application form's own address (https; http only on a local run). "" when unset or not usable, also when it holds no GHL form ID. */
export const referralForm = async () => [cvFormAddress(await setting("REFERRAL_FORM_URL"), await appEnvironment())].find(referralFormId) ?? "";
/** REFERRAL_WEBHOOK_SECRET: the secret the GHL workflow sends. */
export const referralSecret = () => setting("REFERRAL_WEBHOOK_SECRET");

export type OwnReferral = { link: ReferralLink; /** Issue #796. Null when it could not be read: the link still shows. */ progress: ReferralProgress | null };
/** The card for this page's viewer. None until both settings are there, so nobody shares a link whose applications could not be recorded. Only who may see the link gets the rewards. */
export async function ownReferral(viewer: { id: string; actorId?: string }): Promise<OwnReferral | null> {
  const [form, secret, baseUrl, zone] = await Promise.all([referralForm(), referralSecret(), appBaseUrl(), setting("BUSINESS_TIME_ZONE")]);
  if (!form || !secret || !baseUrl) return null;
  const now = Date.now(), database = await db(), timeZone = zone || "Asia/Manila";
  const link = await referralLink({ database, baseUrl, today: todayIn(timeZone, now), now: new Date(now).toISOString() }, viewer);
  return link && { link, progress: await ownReferralProgress(database, viewer.id, now, timeZone).catch(() => { console.error(JSON.stringify({ event: "referral_progress_failed" })); return null; }) };
}
/** The next-window price with the referral credit, for the message of #794: only for who sees the referral card, so a child under 18 learns nothing from it. Undefined when there is none or it could not be read. */
export const ownReferralPrice = (viewer: { id: string; actorId?: string }) =>
  ownReferral(viewer).then(own => own?.progress?.price).catch(() => { console.error(JSON.stringify({ event: "referral_price_failed" })); return undefined; });
