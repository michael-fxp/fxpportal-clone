import { uploadProof } from "@/server/payment-flow";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** The player's proof of payment (plan 0108). Multipart with one `proof` file. */
export async function POST(request: Request) {
  return uploadProof(request, await flowDeps(request.url), await sessionUser(request));
}
