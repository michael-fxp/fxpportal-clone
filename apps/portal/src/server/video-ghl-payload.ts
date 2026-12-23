import { APPROVAL_TAG, CV_COMPLETE_TAG } from "./onboarding-ghl";

/**
 * Issue #696 (epic #703): what Assign writes to the player's GHL contact, as data (pure, so it is tested with no network). The job is `video-ghl-writes.ts`.
 * First assignment: the tags `pro_pathway` (added again even when the contact has it) and `cv_complete`, the contact type `customer`, and Owner (`assignedTo`). Reassign: Owner only.
 */
export const ASSIGN_TAGS: readonly string[] = [APPROVAL_TAG, CV_COMPLETE_TAG];
export const CUSTOMER_TYPE = "customer";

/** The three writes of the job, in the order they are tried. */
export type VideoGhlStep = "tags" | "type" | "owner";
/** A job row's progress: `with_tags` is 1 for a first assignment (tags and type are owed), and each step has the time it was written. */
export type StepProgress = { with_tags: number; tags_done_at: string | null; type_done_at: string | null; owner_done_at: string | null };
/** The steps still to write: tags and type only when the first assignment owes them, Owner always until it is written. */
export function stepsDue(progress: StepProgress): VideoGhlStep[] {
  const owed = progress.with_tags === 1;
  return [...(owed && !progress.tags_done_at ? ["tags" as const] : []), ...(owed && !progress.type_done_at ? ["type" as const] : []), ...(progress.owner_done_at ? [] : ["owner" as const])];
}

/** GHL replaces the whole tag list when tags go in a contact update, so tags are added through the tags endpoint, never here. */
export const tagsToAdd = (): string[] => [...ASSIGN_TAGS];
/** The body of the contact update for each field step. Each step is its own request, so a refusal of one never blocks the other. */
export const typeUpdate = () => ({ type: CUSTOMER_TYPE });
export const ownerUpdate = (userId: string) => ({ assignedTo: userId });

/** A user of the GHL location, reduced to what the match and the admin's list (issue #724) need. */
export type GhlUser = { id: string; email: string; name: string };
const normal = (email: string | null | undefined) => (email ?? "").trim().toLowerCase();
/** The GHL user whose email is the editor's portal email, ignoring case and surrounding spaces; none for an empty email. */
export function ghlUserFor<T extends { email: string }>(users: readonly T[], editorEmail: string | null | undefined): T | undefined {
  const wanted = normal(editorEmail);
  return wanted ? users.find(user => normal(user.email) === wanted) : undefined;
}

/** The short code a failed owner step stores (`last_error`) and the admin board reads to show the warning. Never an address. */
export const OWNER_UNMATCHED = "owner:no_ghl_user";
/** The admin's warning in the video modal. The editor's portal email is shown to the admin only; it is never logged. */
export const ownerWarning = (editorEmail: string) => `Owner not set in GHL: no GHL user for ${editorEmail}`;
