import { PARTNER_TOTAL_MAX_BYTES } from "@/lib/cv-redact";
import { CvError, readStaffCv } from "./cv";
import type { CvRow } from "./cv";
import { approvedFor } from "./cv-redact";
import type { RedactEnv } from "./cv-redact";
import { cvAnswer, cvFailure, cvUser, redactEnv } from "./cv-routes";
import { readCapped } from "./onboarding";
import { CONTACT_ID } from "./own-contact";
import { requireSameOrigin } from "./security";

/**
 * The CV Review partner copy routes (plan 0113): admins only (401 signed out, 403 other roles), held players 404, an approved CV at its current version (else 409).
 * GETs have no origin check (as GET /api/cv-review/<id>/file); POSTs need the same origin.
 */
type Context = { env: RedactEnv; row: CvRow; version: number; adminId: string };
export function partnerRoute(method: "GET" | "POST", event: string, message: string, run: (request: Request, context: Context) => Promise<Response>) {
  return async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    try {
      if (method === "POST") requireSameOrigin(request);
      const user = await cvUser(request, "cv.review"), { id } = await params;
      if (!CONTACT_ID.test(id)) throw new CvError("CV not found.", 404);
      const env = await redactEnv(), { row, version } = await approvedFor(env, await readStaffCv(env.DB, id));
      return await run(request, { env, row, version, adminId: user.id });
    } catch (error) { return cvFailure(error, event, message); }
  };
}

/** A JSON body, capped at 4 KB. */
export async function readSmallJson(request: Request): Promise<unknown> {
  const bytes = await readCapped(request, 4096);
  if (!bytes) throw new CvError("The request is too large.", 413);
  try { return JSON.parse(new TextDecoder().decode(bytes)) as unknown; } catch { throw new CvError("The request could not be read.", 400); }
}

/** The Prepare upload: multipart, with a length, at most the pages' 10 MB plus framing. */
export async function readPrepareForm(request: Request): Promise<FormData> {
  const contentType = request.headers.get("content-type") ?? "", length = Number(request.headers.get("content-length"));
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) throw new CvError("The request could not be read.", 400);
  const limit = PARTNER_TOTAL_MAX_BYTES + 64 * 1024;
  if (!Number.isFinite(length) || length <= 0) throw new CvError("The request needs a length.", 411);
  if (length > limit) throw new CvError("The pages are too large.", 413);
  const bytes = await readCapped(request, limit);
  if (!bytes) throw new CvError("The pages are too large.", 413);
  try { return await new Response(bytes, { headers: { "content-type": contentType } }).formData(); } catch { throw new CvError("The request could not be read.", 400); }
}

export { cvAnswer };
