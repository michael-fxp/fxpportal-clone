import { chatSigningKey } from "./env";
import { parsePublish } from "./protocol";
import { PUBLISH_HEADER, TICKET_HEADER, verifyPublish, verifyTicket } from "./signing";
import type { Env } from "./types";

export { ChatRoom } from "./room";

/**
 * Issue #375: the portal-chat Worker. Private (no public route); the portal reaches it only through its service binding CHAT.
 * - `GET /connect` with `Upgrade: websocket` and a signed `x-chat-ticket` (the portal checked the session and the access first): forwarded to the conversation's room.
 * - `POST /publish` with `x-chat-signature` over the raw body: each delivery goes to its room, in parallel. Answers `{ ok: true, delivered }`.
 * Without a signing key (staging or production with no CHAT_SIGNING_KEY) everything is refused. Logs carry event names only.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));
const refuse = (event: string, status: number, text: string) => { log(event); return new Response(text, { status }); };

export async function handle(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === "/connect" && request.method === "GET") {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return refuse("chat_upgrade_refused", 426, "Expected a WebSocket upgrade.");
    const ticket = await verifyTicket(chatSigningKey(env), request.headers.get(TICKET_HEADER));
    if (!ticket) return refuse("chat_upgrade_refused", 401, "Not allowed.");
    return env.ROOMS.get(env.ROOMS.idFromName(ticket.conversation)).fetch(new Request("https://room/connect", { headers: request.headers }));
  }
  if (path === "/publish" && request.method === "POST") {
    const body = await request.text();
    if (!await verifyPublish(chatSigningKey(env), request.headers.get(PUBLISH_HEADER), body)) return refuse("chat_publish_refused", 401, "Not allowed.");
    let parsed: unknown;
    try { parsed = JSON.parse(body); } catch { parsed = null; }
    const publish = parsePublish(parsed);
    if (!publish) return refuse("chat_publish_invalid", 400, "Bad publish.");
    const results = await Promise.allSettled(publish.deliveries.map(async delivery => {
      const room = env.ROOMS.get(env.ROOMS.idFromName(delivery.conversation));
      const answer = await room.fetch("https://room/publish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events: delivery.events }) });
      return answer.ok ? (await answer.json() as { delivered: number }).delivered : 0;
    }));
    if (results.some(result => result.status === "rejected")) log("chat_room_publish_failed");
    const delivered = results.reduce((sum, result) => sum + (result.status === "fulfilled" ? result.value : 0), 0);
    return Response.json({ ok: true, delivered });
  }
  return new Response("Not found.", { status: 404 });
}

export default { fetch: handle } satisfies ExportedHandler<Env>;
