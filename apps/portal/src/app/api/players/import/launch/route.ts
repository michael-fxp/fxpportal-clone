import { z } from "zod";
import { LAUNCH_MODES } from "@/lib/launch";
import { db } from "@/server/db";
import { launchCounts, launchMode, setLaunchMode } from "@/server/launch";
import { importAdmin, importFailure } from "@/server/player-import";

const body = z.object({ mode: z.enum(LAUNCH_MODES) }).strict();
const noStore = { headers: { "cache-control": "no-store" } };
const state = async (database: D1Database) => ({ mode: await launchMode(database), ...(await launchCounts(database)) });

/** The /launch mode and its counts (issues #478, #503): `mode` (off / pilot / everyone), `finished` of `total` imported player logins, `pilots` ticked. Admins only. */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    return Response.json(await state(await db()), noStore);
  } catch (error) { return importFailure(error, "launch_state_unhandled", "The launch mode could not be loaded. Try again."); }
}

/** Sets the /launch mode `{ mode }` (issue #503), with a `launch.mode` audit row naming the admin and the from/to values. Admins only, same origin. Answers the new state. */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const parsed = body.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const database = await db();
    const { changed } = await setLaunchMode(database, parsed.data.mode, admin.id);
    if (changed) console.error(JSON.stringify({ event: "launch_mode_set", mode: parsed.data.mode }));
    return Response.json(await state(database), noStore);
  } catch (error) { return importFailure(error, "launch_mode_unhandled", "The launch mode could not be changed. Try again."); }
}
