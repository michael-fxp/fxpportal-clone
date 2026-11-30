import { airwallexWebhook } from "@/server/airwallex-deposits";
import { flowDeps } from "@/server/payment-flow-runtime";
import { envValue } from "@/server/runtime-env";

/**
 * Issue #344, PR B: Airwallex webhook events (`deposit.settled`, `conversion.settled`). No session and no Origin: the signature (AIRWALLEX_WEBHOOK_SECRET, dotenvx-encrypted) is
 * the only gate, checked on the raw body before it is read. The answer is 200 at once; the deposit is handled after it (waitUntil), and the 15-minute cron picks up the rest.
 */
export async function POST(request: Request) {
  const secret = await envValue("AIRWALLEX_WEBHOOK_SECRET").catch(() => undefined);
  return airwallexWebhook(request, await flowDeps(request.url), secret);
}
