/**
 * The portal Worker's entry (issue #375). Everything goes to the OpenNext handler as before, except the live-messages socket upgrade (GET /api/chat/socket with
 * Upgrade: websocket), which src/server/chat-gate.ts checks through the portal's own route and forwards to the portal-chat Worker (service binding CHAT).
 * A Next.js route cannot answer a 101 with a socket, so this sits in front of it (the OpenNext "custom Worker" pattern: wrangler.jsonc `main` points here).
 * Not type-checked or linted with the app: `.open-next/worker.js` only exists after `opennextjs-cloudflare build`. Keep the logic in chat-gate.ts, which is tested.
 */
// @ts-ignore `.open-next/worker.js` is generated at build time
import { default as handler } from "./.open-next/worker.js";
import { chatGate } from "./src/server/chat-gate";

export default {
  async fetch(request: Request, env: { CHAT?: Fetcher }, ctx: ExecutionContext): Promise<Response> {
    return (await chatGate(request, env.CHAT, next => handler.fetch(next, env, ctx))) ?? handler.fetch(request, env, ctx);
  },
};

// @ts-ignore The Durable Object classes OpenNext builds; re-exported as its custom Worker guide says (the portal binds none of them today).
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
