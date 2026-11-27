import { createBody, createView, invalid, listViews, viewsActor, viewsFailure } from "@/server/player-views";

/** The signed-in admin's saved views of the Players list (issue #153, plan 0115 PR C), by name. Another admin's views are never listed. */
export async function GET(request: Request) {
  try {
    const { accountId, database } = await viewsActor(request, { mutating: false });
    return Response.json({ views: await listViews(database, accountId) }, { headers: { "cache-control": "no-store" } });
  } catch (error) { return viewsFailure(error, "player_views_list_failed", "Saved views could not be loaded."); }
}

/** Save this view: `{ name, query }`. 409 for a name already used (ignoring case) or the 21st view. */
export async function POST(request: Request) {
  try {
    const { accountId, database } = await viewsActor(request, { mutating: true });
    const input = createBody.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return invalid(input.error);
    return Response.json({ view: await createView(database, accountId, input.data) }, { status: 201 });
  } catch (error) { return viewsFailure(error, "player_view_create_failed", "The view could not be saved. Try again."); }
}
