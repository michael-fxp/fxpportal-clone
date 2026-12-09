import { z } from "zod";
import { db } from "@/server/db";
import { PilotError, setLaunchPilot } from "@/server/launch";
import { importAdmin } from "@/server/player-import";

const NO_STORE = { "cache-control": "no-store" };
const body = z.object({ picked: z.boolean() }).strict();

/**
 * Issue #503: tick or untick a player for the Pilot launch mode, `{ picked: boolean }`. Admins only (staff 403, no session 401), same origin; 404 for no such player.
 * Answers `{ picked }`. Each change writes one `launch.pilot_on` / `launch.pilot_off` audit row naming the admin and the from/to values. Used by Player Detail and the import page.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Send picked: true or false." }, { status: 400, headers: NO_STORE });
    const { picked } = await setLaunchPilot(await db(), (await params).id, input.data.picked, admin.id);
    return Response.json({ picked }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof PilotError) return Response.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error(JSON.stringify({ event: "launch_pilot_set_failed" }));
    return Response.json({ error: "The pilot tick could not be saved. Try again." }, { status: 500, headers: NO_STORE });
  }
}
