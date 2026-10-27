import { closerDeps } from "./closers-runtime";
import { envValue } from "./runtime-env";
import type { PaymentsDeps } from "./payments";

/** The Worker's bindings and session for the payments handlers, plus the business time zone that decides what "today" is. */
export async function paymentsDeps(): Promise<PaymentsDeps> {
  return { ...(await closerDeps()), zone: (await envValue("BUSINESS_TIME_ZONE")) || "Asia/Manila" };
}
