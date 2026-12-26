/**
 * The portal Worker's entry (issue #375). Everything goes to the OpenNext handler as before, except the live-messages socket upgrade (GET /api/chat/socket with
 * Upgrade: websocket), which src/server/chat-gate.ts checks through the portal's own route and forwards to the portal-chat Worker (service binding CHAT).
 * A Next.js route cannot answer a 101 with a socket, so this sits in front of it (the OpenNext "custom Worker" pattern: wrangler.jsonc `main` points here).
 * Issue #536: every response goes through `withServerTiming` (src/server/server-timing.ts), which adds the Server-Timing header (gate and total time) to pages.
 * Issue #660 (slice 3): `/privacy` answers its 308 here (src/server/edge-redirect.ts), before Next.js and without Server-Timing.
 * Issue #660 (slice 7): `/change-password` with no session cookie answers its 307 to /login here (src/server/signed-out-redirect.ts), before Next.js, with Server-Timing.
 * Issue #660 (slice 6): `/login` and `/reset-password` with a password in the query answer their 307 here, and a form post to them before hydration its 303
 * (src/server/password-redirect.ts); their pages are prerendered and cannot read the query or take a POST. Every response then gets its edge cache directive
 * (src/server/edge-cache.ts): Cloudflare's cache in front of this Worker (`cache` in wrangler.jsonc) keeps only the prerendered `/login`, `/reset-password` and
 * `/terms`, and answers them without running this Worker.
 * Issue #716: a response that states its length (a download such as media.zip) is sent with it (src/server/stated-length.ts); OpenNext's stream loses it.
 * Issue #820: a GET of a video's media.zip is checked by the portal's own route and written here from R2 (src/server/media-zip-gate.ts), because OpenNext would hold it in memory.
 * Not type-checked or linted with the app: `.open-next/worker.js` only exists after `opennextjs-cloudflare build`. Keep the logic in chat-gate.ts, edge-redirect.ts,
 * signed-out-redirect.ts, password-redirect.ts, media-zip-gate.ts, edge-cache.ts, stated-length.ts and server-timing.ts, which are tested.
 */
// @ts-ignore `.open-next/worker.js` is generated at build time
import { default as handler } from "./.open-next/worker.js";
import { chatGate } from "./src/server/chat-gate";
import { withEdgeCachePolicy } from "./src/server/edge-cache";
import { edgeRedirect } from "./src/server/edge-redirect";
import { mediaZipGate, withoutPlanHeader } from "./src/server/media-zip-gate";
import { formPostRedirect, passwordRedirect } from "./src/server/password-redirect";
import { withServerTiming } from "./src/server/server-timing";
import { signedOutRedirect } from "./src/server/signed-out-redirect";
import { withStatedLength } from "./src/server/stated-length";

export default {
  async fetch(incoming: Request, env: { CHAT?: Fetcher; PORTAL_FILES?: R2Bucket }, ctx: ExecutionContext): Promise<Response> {
    const request = withoutPlanHeader(incoming);
    const response = edgeRedirect(request) ?? await withServerTiming(async () =>
      signedOutRedirect(request) ?? passwordRedirect(request) ?? formPostRedirect(request) ?? (await chatGate(request, env.CHAT, next => handler.fetch(next, env, ctx))) ?? (await mediaZipGate(request, env.PORTAL_FILES, next => handler.fetch(next, env, ctx))) ?? handler.fetch(request, env, ctx));
    return withStatedLength(request, withEdgeCachePolicy(request, response));
  },
};

// @ts-ignore The Durable Object classes OpenNext builds; re-exported as its custom Worker guide says (the portal binds none of them today).
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
