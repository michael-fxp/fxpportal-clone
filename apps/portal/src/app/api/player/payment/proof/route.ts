import { uploadProof } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { playerApi } from "@/server/portal-context";

/** The player's proof of payment (plan 0108). Multipart with one `proof` file. */
export async function POST(request: Request) {
  return playerApi(request, async user => uploadProof(request, await flowDeps(request.url), user));
}
