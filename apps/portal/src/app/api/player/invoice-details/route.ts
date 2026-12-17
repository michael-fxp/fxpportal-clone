import { submitInvoiceDetails } from "@/server/invoice-details";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** The player sends the invoice details of the compulsory "Generate your Confirmed Payment Invoice" screen (issue #176). */
export async function POST(request: Request) {
  return playerApi(request, async user => submitInvoiceDetails(request, await flowDeps(request.url), user));
}
