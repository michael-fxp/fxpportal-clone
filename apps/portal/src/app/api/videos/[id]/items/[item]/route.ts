import { deliverableItemOf, itemSchema } from "@/lib/video";
import { cvFiles } from "@/server/cv-routes";
import { removeItem, saveItem, VideoError } from "@/server/videos";
import { parsedBody, videoAnswer, withVideoAccess } from "@/server/videos-route";

/** The `<item>` of the route: `final`, `capcut`, `ig_reel`, `ig_thumbnail` or `yt_cover`; anything else is a 404. */
const itemOf = (value: string) => {
  const item = deliverableItemOf(value);
  if (!item) throw new VideoError("Not found.", 404);
  return item;
};

/**
 * Saves one item of the editor's 5 (issue #699): `{ url }` is the portal link of a file uploaded for it (`/api/videos/<id>/files`), or, for the final video and CapCut only, a share link.
 * It replaces the item's old one and moves nothing. Only the assigned editor or an admin, and only in Editing and Revision.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string; item: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const { id, item: name } = await params, item = itemOf(name), input = await parsedBody(request, itemSchema(item));
    await saveItem(database, id, actor, item, input.url, undefined, await cvFiles());
    return videoAnswer({ ok: true });
  });
}

/** Removes one item (issue #699): the row goes back to Pending and an uploaded file is deleted from R2. Editing and Revision only. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string; item: string }> }) {
  return withVideoAccess(request, "editing", async (actor, database) => {
    const { id, item: name } = await params;
    await removeItem(database, id, actor, itemOf(name), undefined, await cvFiles());
    return videoAnswer({ ok: true });
  });
}
