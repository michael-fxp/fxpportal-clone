import { markReviewed } from "@/server/cv-redact";
import { cvAnswer, partnerRoute, readSmallJson } from "@/server/cv-redact-routes";

/** Plan 0113: the admin has seen every page of their stored prepared copy. A 409 unless that copy was fetched first. */
export const POST = partnerRoute("POST", "cv_partner_reviewed_failed", "Try again.", async (request, { env, row, version, adminId }) =>
  cvAnswer(await markReviewed(env, row, version, adminId, await readSmallJson(request))));
