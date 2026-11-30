import { upgradePackage } from "@/server/payment-flow";
import { flowDeps, sessionUser } from "@/server/payment-flow-runtime";

/** Issue #226: the player adds window 2 before paying (One Window to Two Window). */
export async function POST(request: Request) {
  return upgradePackage(request, await flowDeps(request.url), await sessionUser(request));
}
