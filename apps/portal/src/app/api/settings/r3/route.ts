import { flowDeps } from "@/server/payment-flow-runtime";
import { r3SettingsRoute } from "@/server/r3-settings";
import { sessionUser } from "@/server/session-user";

/** The R3 settings (issue #592): tolerance, check-ins, opportunity replies, link life, the footer legal line. For a funds reviewer. */
export async function GET(request: Request) {
  return r3SettingsRoute(request, await flowDeps(request.url), await sessionUser(request));
}
export async function PUT(request: Request) {
  return r3SettingsRoute(request, await flowDeps(request.url), await sessionUser(request));
}
