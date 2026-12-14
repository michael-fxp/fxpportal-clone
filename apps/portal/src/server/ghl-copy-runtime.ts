import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { Defer } from "./ghl-copy";

/**
 * Issue #538: the Worker's `Defer` for the copy-first reads (`copyFirst` in `ghl-copy.ts`): the refresh runs after the response, kept alive by `ctx.waitUntil`. Outside a
 * request context (a script or a test), the work still runs, unawaited; it already catches and logs its own failure.
 */
export const afterResponse: Defer = work => {
  try { getCloudflareContext().ctx.waitUntil(work); }
  catch { void work; }
};
