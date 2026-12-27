import { recordPlayerApprovalRoute } from "@/server/cv-player-approval";
import { db } from "@/server/db";
import { sessionUser } from "@/server/session-user";

/** Issue #819: an admin records that the player approved a CV staff attached, imported or approved. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return recordPlayerApprovalRoute(request, { database: db }, await sessionUser(request), (await params).id);
}
