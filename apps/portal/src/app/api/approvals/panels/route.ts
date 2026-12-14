import { approvalsPanel } from "@/server/approvals-panels";
import { db } from "@/server/db";
import { sessionUser } from "@/server/session-user";

/** Issue #540: one Approvals tab's data (`?view=cards|vat|report`, `&month=YYYY-MM` for the report), read when the tab opens. Never cached. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const answer = await approvalsPanel(await db(), await sessionUser(request), query.get("view"), query.get("month"))
    .catch(() => { console.error(JSON.stringify({ event: "approvals_panel_failed", view: query.get("view") })); return { status: 500, body: { error: "This list could not be loaded. Try again." } }; });
  return Response.json(answer.body, { status: answer.status, headers: { "cache-control": "no-store" } });
}
