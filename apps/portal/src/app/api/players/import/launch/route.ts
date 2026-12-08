import { z } from "zod";
import { db } from "@/server/db";
import { launchCounts, launchEnabled, setLaunchEnabled } from "@/server/launch";
import { importAdmin, importFailure } from "@/server/player-import";

const body = z.object({ enabled: z.boolean() }).strict();
const noStore = { headers: { "cache-control": "no-store" } };
const state = async (database: D1Database) => ({ enabled: await launchEnabled(database), ...(await launchCounts(database)) });

/** The /launch switch and its completion count (issue #478): `enabled`, `finished` of `total` imported player logins. Admins only. */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    return Response.json(await state(await db()), noStore);
  } catch (error) { return importFailure(error, "launch_state_unhandled", "The launch switch could not be loaded. Try again."); }
}

/** Turns /launch on or off (issue #478), with an audit row. Admins only, same origin. Answers the new state. */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const parsed = body.safeParse(await request.json().catch(() => undefined));
    if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const database = await db();
    await setLaunchEnabled(database, parsed.data.enabled, admin.id);
    console.error(JSON.stringify({ event: parsed.data.enabled ? "launch_switch_on" : "launch_switch_off" }));
    return Response.json(await state(database), noStore);
  } catch (error) { return importFailure(error, "launch_switch_unhandled", "The launch switch could not be changed. Try again."); }
}
