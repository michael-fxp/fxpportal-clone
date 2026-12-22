import { confirmPartnerCopy } from "@/server/cv-redact";
import { cvAnswer, partnerRoute, readSmallJson } from "@/server/cv-redact-routes";
import { afterConfirmHook } from "@/server/cv-routes";

/**
 * Plan 0113: Confirm it is clean. Publishes this admin's reviewed copy for partners; a 409 when anything changed since the page loaded. Issue #667: then, after the response, the
 * player's GHL CV Link becomes the hosted link, which shows a legacy CV from now on.
 */
export const POST = partnerRoute("POST", "cv_partner_confirm_failed", "The partner copy could not be confirmed. Try again.", async (request, { env, row, version, adminId }) => {
  const confirmed = await confirmPartnerCopy(env, row, version, adminId, await readSmallJson(request));
  (await afterConfirmHook(adminId).catch(() => undefined))?.(row.contact_id);
  return cvAnswer(confirmed);
});
