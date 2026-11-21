import { cvNotFound, serveRedactedCv } from "@/server/cv-files";
import { redactedCopy } from "@/server/cv-redact";
import { partnerRoute } from "@/server/cv-redact-routes";

/** Plan 0113: the candidate's redacted copy (`?stem=`), admins only, for Prepare partner copy. Another stem is a 409. */
export const GET = partnerRoute("GET", "cv_redacted_file_failed", "The copy could not be opened. Try again.", async (request, { env, row, version }) =>
  await serveRedactedCv(await redactedCopy(env, row, version, new URL(request.url).searchParams.get("stem"))) ?? cvNotFound());
