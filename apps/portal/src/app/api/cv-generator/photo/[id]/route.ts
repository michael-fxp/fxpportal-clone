import { cvPhotoNotFound, serveCvPhoto, submittedPhotoKey } from "@/server/cv-answers";
import { cvFiles } from "@/server/cv-routes";
import { generatorHeaders, photoContact, photoSignatureValid } from "@/server/cv-generator";
import { db } from "@/server/db";
import { envValue } from "@/server/runtime-env";

const HEADERS = generatorHeaders("GET");

/** The submitted photo for the CV Generator (issue #164): no cookie, a 5-minute signature instead, same CORS origin so the page can `fetch` the bytes. Any failure is a 404. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params, key = await envValue("CV_PHOTO_SIGNING_KEY").catch(() => undefined);
    if (!key || !(await photoSignatureValid(key, id, new URL(request.url).searchParams.get("sig")))) return cvPhotoNotFound();
    const database = await db(), contactId = await photoContact(database, id);
    if (!contactId) return cvPhotoNotFound();
    return await serveCvPhoto(await cvFiles(), await submittedPhotoKey(database, contactId), { extra: HEADERS });
  } catch {
    console.error(JSON.stringify({ event: "cv_generator_photo_failed" }));
    return cvPhotoNotFound();
  }
}
