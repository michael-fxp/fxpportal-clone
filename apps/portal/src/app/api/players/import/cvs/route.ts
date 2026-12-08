import { z } from "zod";
import { importApprovedCvs } from "@/server/cv-ghl-import";
import { cvLocalFetch } from "@/server/cv-ghl-import-runtime";
import { CvError } from "@/server/cv";
import { cvFiles } from "@/server/cv-routes";
import { db } from "@/server/db";
import { importAdmin, importFailure } from "@/server/player-import";

const body = z.object({ dryRun: z.boolean() }).strict();
const noStore = { "cache-control": "no-store" };

/**
 * Import approved CVs (issue #488): `{ dryRun: true }` only counts (Check counts); `{ dryRun: false }` imports up to 25 approved CVs from the GHL "Approved CV Link" and reports
 * imported, failed, skipped and remaining, with the contacts that failed. Sends no email or notice. Admins only, same origin. Running it again is safe.
 */
export async function POST(request: Request) {
  try {
    const admin = await importAdmin(request);
    const input = body.safeParse(await request.json().catch(() => undefined));
    if (!input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    return Response.json(await importApprovedCvs(await db(), await cvFiles(), admin, input.data.dryRun, { fetchImpl: await cvLocalFetch() }), { headers: noStore });
  } catch (error) {
    if (error instanceof CvError) return Response.json({ error: error.message }, { status: error.status, headers: noStore });
    return importFailure(error, "cv_ghl_import_unhandled", "The CVs could not be imported. Try again.");
  }
}
