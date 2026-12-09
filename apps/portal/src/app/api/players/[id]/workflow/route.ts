import { z } from "zod";
import { WORKFLOW_ACTIONS } from "@/lib/players";
import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { runPlayerWorkflow, WorkflowError, workflowDenied } from "@/server/player-workflow";
import { requireSameOrigin } from "@/server/security";

const body = z.object({ action: z.enum(WORKFLOW_ACTIONS), reason: z.string().max(5000).optional() }).strict();
const contactId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);

/** Activate, complete, pause, unpause or renew a player, on D1 only (plan 0083 decision 7; no GHL write). Admins only. Since issue #502 the contact sync also copies a status that changed in GHL; a status set here stands until GHL changes again. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const current = await (await getAuth()).api.getSession({ headers: request.headers });
    const denied = workflowDenied(current?.user);
    if (denied) return denied;
    if (!current) throw new Error("unreachable");
    const id = contactId.safeParse((await params).id), input = body.safeParse(await request.json().catch(() => undefined));
    if (!id.success || !input.success) return Response.json({ error: "Invalid request." }, { status: 400 });
    const result = await runPlayerWorkflow(await db(), current.user, id.data, input.data.action, input.data.reason);
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    console.error(JSON.stringify({ event: "player_workflow_failed" }));
    return Response.json({ error: "The player could not be updated. Try again." }, { status: 500 });
  }
}
