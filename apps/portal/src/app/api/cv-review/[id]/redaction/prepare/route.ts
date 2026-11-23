import { preparePartnerCopy } from "@/server/cv-redact";
import { cvAnswer, partnerRoute, readPrepareForm } from "@/server/cv-redact-routes";

/** Plan 0113: Prepare partner copy. The page's JPEGs of the redacted copy, assembled by the Worker into an image-only PDF; answers `{key, sha256}`. */
export const POST = partnerRoute("POST", "cv_partner_prepare_failed", "The partner copy could not be prepared. Try again.", async (request, { env, row, version, adminId }) =>
  cvAnswer(await preparePartnerCopy(env, row, version, adminId, await readPrepareForm(request))));
