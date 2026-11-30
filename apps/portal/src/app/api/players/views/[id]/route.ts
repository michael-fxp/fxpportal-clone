import { z } from "zod";
import { deleteView, invalid, updateBody, updateView, viewsActor, viewsFailure } from "@/server/player-views";

const viewId = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);

/** Rename a saved view or save the current query into it: `{ name?, query? }`. Only the admin's own view; any other id answers 404. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { accountId, database } = await viewsActor(request, { mutating: true });
    const id = viewId.safeParse((await params).id);
    if (!id.success) return Response.json({ error: "This view was not found." }, { status: 404 });
    const input = updateBody.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return invalid(input.error);
    return Response.json({ view: await updateView(database, accountId, id.data, input.data) });
  } catch (error) { return viewsFailure(error, "player_view_update_failed", "The view could not be changed. Try again."); }
}

/** Delete a saved view. Only the admin's own view; any other id answers 404. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { accountId, database } = await viewsActor(request, { mutating: true });
    const id = viewId.safeParse((await params).id);
    if (!id.success) return Response.json({ error: "This view was not found." }, { status: 404 });
    await deleteView(database, accountId, id.data);
    return new Response(null, { status: 204 });
  } catch (error) { return viewsFailure(error, "player_view_delete_failed", "The view could not be deleted. Try again."); }
}
