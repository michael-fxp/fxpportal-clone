import { submitInvoiceDetails } from "@/server/invoice-details";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** The player sends the invoice details of the compulsory "Generate your Confirmed Payment Invoice" screen (issue #176). */
export async function POST(request: Request) {
  return submitInvoiceDetails(request, await flowDeps(request.url), await sessionUser(request));
}
