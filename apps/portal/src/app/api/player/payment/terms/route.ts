import { acceptTerms } from "@/server/payment-flow";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** The player accepts the Terms of Service (plan 0108, item 4). */
export async function POST(request: Request) {
  return acceptTerms(request, await flowDeps(request.url), await sessionUser(request));
}
