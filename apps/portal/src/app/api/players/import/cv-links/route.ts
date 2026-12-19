import { z } from "zod";
import { CvError } from "@/server/cv";
import { cvLinkOrigin, previewCvLinkSwitch, switchCvLinks } from "@/server/cv-link-switch";
import { redactEnv } from "@/server/cv-routes";
import { ghlConfig } from "@/server/ghl";
import { importAdmin, importFailure } from "@/server/player-import";
import { appBaseUrl } from "@/server/approval-notice-runtime";

const body = z.object({ dryRun: z.boolean() }).strict();
const noStore = { "cache-control": "no-store" };

/**
 * Switch CV links to the portal (issue #652): `{ dryRun: true }` (Preview) only reads and reports who would change and who is skipped, with the reason; `{ dryRun: false }` (Update)
 * writes the hosted link `<APP_URL>/cv/<id>` to the GHL CV Link of up to 25 players, then their D1 copy, with one audit row each that keeps the old link. Admins only and same origin,
 * as the Edit player save. Update answers 409 and writes nothing when GHL is read-only (GHL_READ_ONLY) or on staging. Sends no email or notice. Running it again changes nothing more.
 */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const [env, config, origin] = [await redactEnv(), await ghlConfig(), cvLinkOrigin(await appBaseUrl())];
    return Response.json(input.data.dryRun ? await previewCvLinkSwitch(env, config, origin) : await switchCvLinks(env, config, admin, origin), { headers: noStore });
  } catch (error) {
    if (error instanceof CvError) return Response.json({ error: error.message }, { status: error.status, headers: noStore });
    return importFailure(error, "cv_link_switch_unhandled", "The CV links could not be switched. Try again.");
  }
}
