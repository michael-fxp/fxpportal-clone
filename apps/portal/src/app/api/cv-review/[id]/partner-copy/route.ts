import { cvNotFound, serveRedactedCv } from "@/server/cv-files";
import { partnerCopyFor } from "@/server/cv-redact";
import { partnerRoute } from "@/server/cv-redact-routes";

/**
 * Plan 0113: a prepared partner copy (`?key=&stem=`, this admin's) or the published one (`?key=`), with `X-Copy-Sha256`. Fetching a prepared copy with its stem marks this admin's row as fetched;
 * the published copy marks nothing. A key that is neither is a 404.
 */
export const GET = partnerRoute("GET", "cv_partner_copy_failed", "The copy could not be opened. Try again.", async (request, { env, row, version, adminId }) => {
  const query = new URL(request.url).searchParams, object = await partnerCopyFor(env, row, version, adminId, query.get("key"), query.get("stem"));
  return await serveRedactedCv(object, { extra: object?.customMetadata?.sha256 ? { "x-copy-sha256": object.customMetadata.sha256 } : {} }) ?? cvNotFound();
});
