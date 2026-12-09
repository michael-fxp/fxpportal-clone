import { guardianProblem, guardianSchema } from "@/lib/guardian";
import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { GhlError, ghlConfig } from "@/server/ghl";
import { GuardianError, saveGuardian } from "@/server/guardian";
import { requireSameOrigin } from "@/server/security";
import { can } from "@/lib/permissions";
import { readOnlyRefusal } from "@/server/migrated-access";

/** The tick, taken out of a JSON object body so the strict guardian schema sees only its four fields. Anything that is not an object is passed on unchanged. */
const splitConsent = (value: unknown): { privacyConsent?: unknown; value: unknown } => {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("privacyConsent" in value)) return { value };
  const { privacyConsent, ...rest } = value as Record<string, unknown>;
  return { privacyConsent, value: rest };
};
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Add or edit the signed-in player's own guardian (plan 0073). Contact and age are resolved on the server; nothing in the body can name another player. No GHL write, no email. */
export async function PUT(request: Request) {
  try {
    requireSameOrigin(request);
    const user = (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;
    if (!user || user.status !== "active") return answer({ error: "Sign in required." }, 401);
    if (user.mustChangePassword || !can(user, "player.self")) return answer({ error: "Not allowed." }, 403);
    // Issue #502: a Paused or Completed migrated player's profile is read-only (409).
    const refused = await readOnlyRefusal(await db(), user.id);
    if (refused) return refused;
    // Issue #279: `privacyConsent: true` is the card's "my parent or guardian agreed to the Privacy Policy" tick, recorded with the save. Any other value is refused.
    const { privacyConsent, value } = splitConsent(await request.json().catch(() => undefined));
    if (privacyConsent !== undefined && privacyConsent !== true) return answer({ error: "Invalid request." }, 400);
    const input = guardianSchema.safeParse(value);
    if (!input.success) return answer({ error: guardianProblem(input.error) }, 400);
    return answer({ guardian: await saveGuardian(await ghlConfig(), await db(), user, input.data, { guardianConsent: privacyConsent === true }) });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof GuardianError || error instanceof GhlError) return answer({ error: error.message }, error.status);
    console.error(JSON.stringify({ event: "player_guardian_save_failed" }));
    return answer({ error: "The guardian could not be saved. Try again." }, 500);
  }
}
