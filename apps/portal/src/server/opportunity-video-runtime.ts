import { getCloudflareContext } from "@opennextjs/cloudflare";
import { appEnvironment } from "./environment";
import { envValueSync } from "./runtime-env";

const VIDEO_TYPE = /^video\/(mp4|webm)\b/i;

/**
 * Issue #825: whether a path on the portal is a static video file. The `ASSETS` binding answers from the deployed files only, so a route (such as `/r/<code>`, which redirects to an
 * outside address) is never a match, and a static file is answered before any route. `next dev` has no such files, so a LOCAL run asks its own server and takes no redirect. A failure is no.
 */
export async function staticVideoFile(path: string, origin: string): Promise<boolean> {
  try {
    const url = new URL(path, origin), request = { method: "HEAD", redirect: "manual" } as const;
    let response;
    if (await appEnvironment() === "local") response = await fetch(url, { ...request, signal: AbortSignal.timeout(5000) });
    else response = await (await getCloudflareContext({ async: true })).env.ASSETS?.fetch(url.href, request);
    return response?.status === 200 && VIDEO_TYPE.test(response.headers.get("content-type") ?? "");
  } catch {
    console.error(JSON.stringify({ event: "opportunity_video_file_check_failed" }));
    return false;
  }
}

/** The portal's public address (APP_URL), which differs from the request's host behind the production proxy. */
export const portalAddress = () => envValueSync("APP_URL");
