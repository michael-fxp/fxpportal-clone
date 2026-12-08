import { setPasswordRoute } from "@/server/launch";
import { launchDeps, launchUnavailable } from "@/server/launch-runtime";

/** POST /api/launch/set-password (issue #478). Same origin; refused while the launch switch is off. See server/launch.ts. */
export async function POST(request: Request) {
  let deps;
  try { deps = await launchDeps(request.url); } catch { return launchUnavailable(); }
  try { return await setPasswordRoute(request, deps); } catch { return launchUnavailable(); }
}
