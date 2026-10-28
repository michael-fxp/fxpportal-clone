import { parseEnvironment } from "@/lib/version";
import type { AppEnvironment } from "@/lib/version";
import { envValue } from "./runtime-env";

/** The environment this Worker runs in (plan 0055): `staging` or `production` from the Worker variable APP_ENV, `local` when it is not set. Never throws. */
export async function appEnvironment(): Promise<AppEnvironment> {
  try { return parseEnvironment(await envValue("APP_ENV")); } catch { return "local"; }
}
