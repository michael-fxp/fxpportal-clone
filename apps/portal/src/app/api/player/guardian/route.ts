import { guardianProblem, guardianSchema } from "@/lib/guardian";
import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { GuardianError, saveGuardian } from "@/server/guardian";
import { requireSameOrigin } from "@/server/security";

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Add or edit the signed-in player's own guardian (plan 0073). Contact and age are resolved on the server; nothing in the body can name another player. No GHL write, no email. */
export async function PUT(request: Request) {
  try {
    requireSameOrigin(request);
    const user = (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;
    if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
    if (user.mustChangePassword || user.role !== "player") return answer({ error: "Not allowed." }, 403);
    const input = guardianSchema.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return answer({ error: guardianProblem(input.error) }, 400);
    return answer({ guardian: await saveGuardian(await ghlConfig(), await db(), user, input.data) });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof GuardianError || error instanceof GhlError) return answer({ error: error.message }, error.status);
    console.error(JSON.stringify({ event: "player_guardian_save_failed" }));
    return answer({ error: "The guardian could not be saved. Try again." }, 500);
  }
}
