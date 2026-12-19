import { cvCan, cvFlow } from "@/lib/cv";
import type { CvReview } from "@/lib/cv";
import { buildGeneratorLink } from "@/lib/cv-generator-link";
import type { CvGeneratorLinkView } from "@/lib/cv-generator-link";
import { ghlPhotoUrl } from "@/lib/intake-fields";
import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { storedContact } from "./ghl-copy";

/**
 * Issue #675: the `?cv=` CV Generator link CV Review shows next to Open CV Generator. Built on the server each time the page loads, from the submitted answers and the photo URL on the player's
 * GHL contact as the D1 copy holds it (never a live GHL read, never a write), so a resubmission is a new link with no step in between. Nothing is stored.
 * Null, so nothing reaches the browser, unless the user is an admin (`cv.generatorLink`, narrower than `cv.review`: the link holds personal data in a URL) and the lifecycle table gives the admin
 * `open_generator` for this CV (a portal CV in For Review or For Revision, with submitted answers).
 */
export async function readGeneratorLink(database: D1Database, user: PermissionUser, review: CvReview): Promise<CvGeneratorLinkView | null> {
  if (!can(user, "cv.generatorLink") || !review.answers || !cvCan("admin", review.status, cvFlow(review.portalFlow), "open_generator")) return null;
  const { url, tooLong, photoMissing } = buildGeneratorLink(review.answers, await ghlPhoto(database, review.contactId));
  return { url, tooLong, photoMissing };
}

/** The photo on the player's GHL contact copy, or null. A failed read only means no photo (the page then says so); it logs an event name, never a value. */
async function ghlPhoto(database: D1Database, contactId: string): Promise<string | null> {
  try {
    const stored = await storedContact(database, contactId);
    return stored ? ghlPhotoUrl(stored.contact, stored.fields) : null;
  } catch { console.error(JSON.stringify({ event: "cv_generator_link_photo_failed" })); return null; }
}
