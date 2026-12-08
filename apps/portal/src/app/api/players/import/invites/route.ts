import { z } from "zod";
import { db } from "@/server/db";
import { pendingInvites, sendPendingInvites } from "@/server/player-accounts";
import { importAdmin, importFailure } from "@/server/player-import";
import { playerInviteDeps } from "@/server/player-invite-runtime";

const body = z.object({}).strict();
const noStore = { headers: { "cache-control": "no-store" } };

/** How many imported player accounts still wait for their first invite (issue #486), for the Send invites confirm. Admins only. */
export async function GET(request: Request) {
  try {
    await importAdmin(request, false);
    return Response.json({ pending: await pendingInvites(await db()) }, noStore);
  } catch (error) { return importFailure(error, "player_invites_count_unhandled", "The pending invites could not be counted. Try again."); }
}

/**
 * Send invites (issue #486): emails the plan 0067 invite link to at most 25 imported player accounts that never had an invitation, and reports sent, failed and remaining.
 * Never a second invitation to the same account. The only import-side path that emails a player. Admins only, same origin.
 */
export async function POST(request: Request) {
  try {
    await importAdmin(request);
    if (!body.safeParse(await request.json().catch(() => undefined)).success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const database = await db();
    return Response.json(await sendPendingInvites(await playerInviteDeps(database, request.url)), noStore);
  } catch (error) { return importFailure(error, "player_invites_send_unhandled", "The invites could not be sent. Try again."); }
}
