import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { listGhlUserChoices } from "@/server/editor-ghl-user";

/** Issue #724: the location's GHL users for the GHL user setting of a Highlight Editor. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return listGhlUserChoices({ database: await db(), auth: await getAuth() }, request, (await params).id);
}
