import { acceptTerms } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Removed by issue #180: the Terms of Service are accepted in the final tick of the proof upload. Answers 410 and writes nothing. */
export async function POST(request: Request) {
  return acceptTerms(request, await flowDeps(request.url), await sessionUser(request));
}
