import { cvCan, cvFlow } from "@/lib/cv";
import type { CvReview } from "@/lib/cv";
import { publicPhotoUrl } from "@/lib/cv-answers";
import { buildGeneratorLink } from "@/lib/cv-generator-link";
import type { GeneratorLink } from "@/lib/cv-generator-link";
import { ghlPhotoUrl } from "@/lib/intake-fields";
import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { appBaseUrl } from "./approval-notice-runtime";
import { readPublicPhotoKey } from "./cv-public-photo";
import { storedContact } from "./ghl-copy";

/**
 * Issue #675, changed by issue #695: the `?cv=` CV Generator link CV Review shows. Built on the server each time the page loads, from the submitted answers and the photo, never stored and never a live GHL read
 * or write, so a resubmission is a new link with no step in between. The photo is the public copy of the form photo (`/cv-photos/<uuid>.<ext>` on this portal) first; the photo on the player's GHL contact (as the
 * D1 copy holds it) only when the form has none, which older submissions do not.
 * Null, so nothing reaches the browser, unless the user is an admin (`cv.generatorLink`, narrower than `cv.review`: the link holds personal data in a URL) and the lifecycle table gives the admin
 * `generator_link` for this CV (a portal CV in For Review or For Revision, with submitted answers).
 */
export async function readGeneratorLink(database: D1Database, user: PermissionUser, review: CvReview): Promise<GeneratorLink | null> {
  if (!can(user, "cv.generatorLink") || !review.answers || !cvCan("admin", review.status, cvFlow(review.portalFlow), "generator_link")) return null;
  const form = await formPhoto(database, review.contactId);
  // The GHL photo is read only when the form has none: a player with a form photo never costs a second read.
  return buildGeneratorLink(review.answers, { form, ghl: form ? null : await ghlPhoto(database, review.contactId) });
}

/** The public URL of the form photo, or null with none (no copy, or this portal's address is not set). A failed read only means no photo; it logs an event name, never a value. */
async function formPhoto(database: D1Database, contactId: string): Promise<string | null> {
  try {
    const [key, origin] = await Promise.all([readPublicPhotoKey(database, contactId), appBaseUrl()]);
    return key && origin ? publicPhotoUrl(origin, key) : null;
  } catch { console.error(JSON.stringify({ event: "cv_generator_link_form_photo_failed" })); return null; }
}

/** The photo on the player's GHL contact copy, or null. A failed read only means no photo (the page then says so); it logs an event name, never a value. */
async function ghlPhoto(database: D1Database, contactId: string): Promise<string | null> {
  try {
    const stored = await storedContact(database, contactId);
    return stored ? ghlPhotoUrl(stored.contact, stored.fields) : null;
  } catch { console.error(JSON.stringify({ event: "cv_generator_link_photo_failed" })); return null; }
}
