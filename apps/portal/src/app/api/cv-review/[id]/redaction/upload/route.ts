import { uploadPartnerCopy } from "@/server/cv-redact";
import { cvAnswer, partnerRoute } from "@/server/cv-redact-routes";
import { readCvUpload } from "@/server/cv-routes";

/** Issue #742: an admin's own blacked-out copy of an approved CV becomes the copy to review. Partners see it only after Prepare, Review and Confirm, like a redacted copy. */
export const POST = partnerRoute("POST", "cv_partner_upload_failed", "The partner copy could not be uploaded. Try again.", async (request, { env, row, version, adminId }) =>
  cvAnswer(await uploadPartnerCopy(env, row, version, adminId, await readCvUpload(request))));
