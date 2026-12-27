import { getCloudflareContext } from "@opennextjs/cloudflare";
import { CV_MESSAGES } from "@/lib/cv";
import { can } from "@/lib/permissions";
import { MAX_UPLOAD_BYTES } from "@/lib/receipt";
import { appBaseUrl, approvalMailer, mailContext } from "./approval-notice-runtime";
import { getAuth } from "./auth";
import { playerApiGate, portalForRequest } from "./portal-context";
import { CvError } from "./cv";
import type { CvMailDeps } from "./cv";
import { getRedactedCv } from "./cv-redact";
import { cvLinkOrigin, switchCvLinkAfter } from "./cv-link-switch";
import type { CvLinkTrigger } from "@/lib/cv-link-switch";
import type { RedactEnv } from "./cv-redact";
import { GhlError, ghlConfig } from "./ghl";
import type { GhlConfig } from "./ghl";
import { readCapped } from "./onboarding";
import { db } from "./db";
import { readOnlyRefusal } from "./migrated-access";

/** What the CV routes share (plan 0075): the session and role check, which always runs before a body is read, the multipart read, and how a failure is answered. */
export const cvAnswer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * The signed-in user allowed this action, or a thrown 401 or 403. Only a player uses the player routes (`player.self`); the review routes need `cv.review` (admins and Creatives staff, issue #274).
 * Issue #502: a player's write (any method but GET) also passes the read-only guard, so a Paused or Completed migrated player gets a thrown 409.
 */
export async function cvUser(request: Request, action: "player.self" | "cv.review") {
  // Issue #605: a player route serves the player the request is for (the child, for a guardian: a refused guardian is thrown as the 403); a review route is staff only, as before.
  const gated = action === "player.self" ? playerApiGate(await portalForRequest(request), new URL(request.url).pathname) : undefined;
  if (gated instanceof Response) throw gated;
  const user = action === "player.self" ? gated ?? undefined : (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;
  if (!user || user.status !== "active") throw cvAnswer({ error: "Sign in required." }, 401);
  if (user.mustChangePassword || !can(user, action)) throw cvAnswer({ error: "Not allowed." }, 403);
  if (action === "player.self" && request.method !== "GET") {
    const refused = await readOnlyRefusal(await db(), user.id);
    if (refused) throw refused;
  }
  return user;
}

/** The bindings the partner copy needs (plan 0113): D1, the private bucket and the CV_REDACT Worker. */
export async function redactEnv() { return (await getCloudflareContext({ async: true })).env as unknown as RedactEnv; }

export async function cvFiles() { return ((await getCloudflareContext({ async: true })).env as { PORTAL_FILES?: R2Bucket }).PORTAL_FILES; }

/** A multipart upload of the CV routes, capped at `limit` bytes while reading. */
async function readUploadForm(request: Request, limit: number): Promise<FormData> {
  const contentType = request.headers.get("content-type") ?? "", length = request.headers.get("content-length");
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) throw new CvError(CV_MESSAGES.missing, 400);
  if (!length || !Number.isFinite(Number(length))) throw new CvError("The request needs a length.", 411);
  if (Number(length) > limit) throw new CvError(CV_MESSAGES.tooLarge, 413);
  const bytes = await readCapped(request, limit);
  if (!bytes) throw new CvError(CV_MESSAGES.tooLarge, 413);
  try { return await new Response(bytes, { headers: { "content-type": contentType } }).formData(); } catch { throw new CvError(CV_MESSAGES.missing, 400); }
}

/** The one file of a multipart upload. Its type, name and first bytes are checked by `checkCvFile`. */
export async function readCvUpload(request: Request): Promise<File> {
  const form = await readUploadForm(request, MAX_UPLOAD_BYTES), entry = form.get("file");
  if ([...form.keys()].length !== 1 || entry === null || typeof entry === "string") throw new CvError(CV_MESSAGES.missing, 400);
  return entry;
}

/** Issue #742: the Attach approved CV upload: the CV (`file`) and, when the admin chose one, its blacked-out partner copy (`partner`). */
export async function readAttachUpload(request: Request): Promise<{ file: File; partner?: File }> {
  const form = await readUploadForm(request, MAX_UPLOAD_BYTES * 2), file = form.get("file"), partner = form.get("partner");
  if ([...form.keys()].length !== (partner === null ? 1 : 2) || file === null || typeof file === "string" || typeof partner === "string") throw new CvError(CV_MESSAGES.missing, 400);
  return { file, ...(partner ? { partner } : {}) };
}

/** A thrown Response is the answer; a `CvError` or `GhlError` shows its message and moved nothing; anything else is logged by event name only. */
export function cvFailure(error: unknown, event: string, message: string) {
  if (error instanceof Response) return error;
  if (error instanceof CvError || error instanceof GhlError) return cvAnswer({ error: error.message }, error.status);
  console.error(JSON.stringify({ event }));
  return cvAnswer({ error: message }, 500);
}

/** The Worker's mail settings for an admin's move, read only when an email is about to go. Links use APP_URL, else this request's origin. */
export async function cvMailDeps(request: Request): Promise<CvMailDeps> {
  const [mailer, context, base] = await Promise.all([approvalMailer().catch(() => undefined), mailContext(), appBaseUrl()]);
  return { config: ghlConfig, mailer, ...context, baseUrl: base || new URL(request.url).origin };
}

/** Issue #667: GHL's settings and the origin of APP_URL for the CV Link switch, each null when it cannot be read (recorded as such, never thrown). Read during the request. */
export function cvLinkSettings(): Promise<CvLinkSettings> {
  return Promise.all([ghlConfig().catch(() => null), appBaseUrl().then(cvLinkOrigin).catch(() => null)]).then(([config, origin]) => ({ config, origin }));
}
type CvLinkSettings = { config: GhlConfig | null; origin: string | null };

/** Issue #667: the player's GHL CV Link becomes the hosted link (`switchCvLinkAfter`). Never throws: the approval or confirmation that called it stands. */
export async function switchCvLinkNow(env: RedactEnv, settings: Promise<CvLinkSettings>, actorId: string, contactId: string, trigger: CvLinkTrigger) {
  const { config, origin } = await settings;
  return switchCvLinkAfter(env, config, origin, { id: actorId }, contactId, trigger);
}

/**
 * Plan 0113: starts the partner copy of a just-approved CV after the response (`ctx.waitUntil`); never fails the approval. Issue #667: and switches the CV Link, by `actorId` (the
 * account that approved), beside it. `afterCopy` (a staff attach): the switch waits for the partner copy's first answer instead, because a staff-attached image-only CV is shown by the
 * hosted link only once the Worker refused it; other CVs do not wait, so the switch stays well inside the `waitUntil` time.
 */
export async function afterApproveHook(actorId: string, afterCopy = false): Promise<(contactId: string, version: number) => void> {
  const { env, ctx } = await getCloudflareContext({ async: true }), bindings = env as unknown as RedactEnv;
  return (contactId, version) => {
    // After a staff attach the partner copy gets 8 s (an image-only PDF is refused quickly; a copy cut short is started again when staff open CV Review), so the switch after it
    // (single-try GHL requests of 10 s at most, usually well under 1 s) fits in the `waitUntil` time.
    const settings = cvLinkSettings(), copy = getRedactedCv(bindings, contactId, version, { timeoutMs: afterCopy ? 8000 : 25000 });
    const link = () => switchCvLinkNow(bindings, settings, actorId, contactId, "approval");
    ctx.waitUntil(afterCopy ? copy.then(link) : Promise.all([copy, link()]));
  };
}

/** Issue #667: switches the CV Link after the response (`ctx.waitUntil`) once an admin confirmed the partner copy, which is when a legacy CV's hosted link starts to show it. */
export async function afterConfirmHook(actorId: string): Promise<(contactId: string) => void> {
  const { env, ctx } = await getCloudflareContext({ async: true });
  return contactId => ctx.waitUntil(switchCvLinkNow(env as unknown as RedactEnv, cvLinkSettings(), actorId, contactId, "partner_copy"));
}
