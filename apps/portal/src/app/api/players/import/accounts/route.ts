import { z } from "zod";
import { db } from "@/server/db";
import { backfillAccounts } from "@/server/player-accounts";
import { importAdmin, importFailure } from "@/server/player-import";
import { playerAccountDeps } from "@/server/player-invite-runtime";

const body = z.object({ dryRun: z.boolean() }).strict();

/**
 * Create accounts (plan 0097, issue #486): `{ dryRun: true }` only counts (Check counts); `{ dryRun: false }` creates the password-less invited accounts for every qualifying
 * player contact and sends no email. Send invites (`/api/players/import/invites`) emails the links. Admins only, same origin. Running it again is safe.
 */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const database = await db();
    return Response.json(await backfillAccounts(await playerAccountDeps(database), admin, input.data.dryRun), { headers: { "cache-control": "no-store" } });
  } catch (error) { return importFailure(error, "player_accounts_backfill_unhandled", "The player accounts could not be created. Try again."); }
}
