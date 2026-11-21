import { confirmPartnerCopy } from "@/server/cv-redact";
import { cvAnswer, partnerRoute, readSmallJson } from "@/server/cv-redact-routes";

/** Plan 0113: Confirm it is clean. Publishes this admin's reviewed copy for partners; a 409 when anything changed since the page loaded. */
export const POST = partnerRoute("POST", "cv_partner_confirm_failed", "The partner copy could not be confirmed. Try again.", async (request, { env, row, version, adminId }) =>
  cvAnswer(await confirmPartnerCopy(env, row, version, adminId, await readSmallJson(request))));
