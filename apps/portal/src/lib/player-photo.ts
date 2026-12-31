import { CV_PHOTO_ID } from "./cv-answers";

/*
 * Issue #906: the player's own profile photo, for the portal only: clubs and partners keep seeing the CV photo. `account.image` holds its address, which names the account and
 * a random file, so a new photo is a new address. Pure: the browser and the Worker both use it.
 */
/** Add or change (POST, the raw image) and remove (DELETE) the photo of the player on screen. */
export const PLAYER_PHOTO_API = "/api/player/photo";
/** The R2 folder of every account's photo, and of one account's. */
export const PLAYER_PHOTOS = "player-photos/";
export const playerPhotoPrefix = (accountId: string) => `${PLAYER_PHOTOS}${accountId}/`;
export const playerPhotoUrl = (accountId: string, file: string) => `/api/player-photos/${encodeURIComponent(accountId)}/${file}`;

/** The file behind a stored address, or null: none, or not this account's own photo address (`account.image` may hold any text). */
export function playerPhotoFile(accountId: string, image: string | null | undefined): string | null {
  const file = image?.split("/").pop() ?? "";
  return CV_PHOTO_ID.test(file) && image === playerPhotoUrl(accountId, file) ? file : null;
}

export const PLAYER_PHOTO_COPY = {
  title: "Profile photo",
  who: "For the portal only: the player, their guardian and the FUTXPERFORM team see it. Clubs see the CV photo.",
  help: "JPG, PNG or WebP, up to 10 MB.",
  saved: "Photo saved.", removed: "Photo removed.",
  removeTitle: "Remove your profile photo?", removeBody: "The photo is deleted. Your initials show instead.", removeConfirm: "Remove photo",
  fileLeft: "The photo no longer shows, but its file could not be deleted. Try again.",
  saveFailed: "The photo could not be saved. Try again.", removeFailed: "The photo could not be removed. Try again.",
  changed: "The photo was changed in another tab or device. Reload to see the latest.",
} as const;
