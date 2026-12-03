import { cvPhotoKey, readCvAnswers } from "@/lib/cv-answers";
import { footageKey, footageType, footageUrl } from "@/lib/video-files";
import type { FootageUpload } from "@/lib/video-files";
import { readAnswersRow } from "./cv-answers";
import { deletedKeys } from "./deleted-keys";

/**
 * Issue #365 (R2 §6.3): the CV photo is photo 1 of the footage. The player's CV photo (the submitted answers' photo, else the draft's) is copied once into their own footage
 * folder, so it is an ordinary uploaded photo from then on: it counts toward the 2-photo minimum, and the player can remove or replace it. The copy keeps the CV photo's ID,
 * so opening the form again writes nothing new; a copy that was deleted with a withdrawn submission (`deleted_file_keys`) is copied again under a new ID.
 * Null when the player has no CV photo (or it is not an image). The CV photo itself is never changed. Logs carry an event name only.
 */
export async function cvPhotoAsFootage(files: R2Bucket | undefined, database: D1Database, contactId: string): Promise<FootageUpload | null> {
  if (!files) return null;
  const row = await readAnswersRow(database, contactId);
  if (!row) return null;
  const photoId = (row.submitted_answers ? readCvAnswers(row.submitted_answers).photoFileId : null) ?? readCvAnswers(row.answers).photoFileId;
  if (!photoId) return null;
  let id = photoId, key = footageKey(contactId, id);
  if ((await deletedKeys(database, [key])).size) { id = `${crypto.randomUUID().replaceAll("-", "")}.${photoId.split(".")[1]}`; key = footageKey(contactId, id); }
  if (await files.head(key)) return { id, url: footageUrl(id), kind: "photo" };
  const source = await files.get(cvPhotoKey(contactId, photoId));
  if (!source) return null;
  const type = footageType(source.httpMetadata?.contentType ?? "");
  if (!type || type.kind !== "photo") { await source.body.cancel().catch(() => undefined); return null; }
  const bytes = new Uint8Array(await source.arrayBuffer());
  await files.put(key, bytes, { httpMetadata: { contentType: type.mime } });
  console.error(JSON.stringify({ event: "cv_photo_copied_to_footage" }));
  return { id, url: footageUrl(id), kind: "photo" };
}
