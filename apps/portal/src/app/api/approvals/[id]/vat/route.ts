import { decideVat } from "@/server/invoices";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** The VAT reviewer ticks VAT or No VAT on a Potential VAT offer (issue #176). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return decideVat(request, await flowDeps(request.url), await sessionUser(request), (await params).id);
}
