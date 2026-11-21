import { rejectPartnerCopy } from "@/server/cv-redact";
import { cvAnswer, partnerRoute, readSmallJson } from "@/server/cv-redact-routes";

/** Plan 0113: Not clean, on the candidate (`{target: "candidate", stem}`) or the published copy (`{target: "published", confirmationId}`). */
export const POST = partnerRoute("POST", "cv_partner_reject_failed", "The copy could not be marked. Try again.", async (request, { env, row, version, adminId }) =>
  cvAnswer(await rejectPartnerCopy(env, row, version, adminId, await readSmallJson(request))));
