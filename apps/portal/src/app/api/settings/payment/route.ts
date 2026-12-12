import { paymentSettingsRoute } from "@/server/payment-flow";
import { flowDeps } from "@/server/payment-flow-runtime";
import { sessionUser } from "@/server/session-user";

/** Bank details per currency, FX rates and the new-flow switch, for a funds reviewer (plan 0108, items 12, 13 and 17). */
export async function GET(request: Request) {
  return paymentSettingsRoute(request, await flowDeps(request.url), await sessionUser(request));
}
export async function PUT(request: Request) {
  return paymentSettingsRoute(request, await flowDeps(request.url), await sessionUser(request));
}
