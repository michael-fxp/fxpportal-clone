import { DurableObject } from "cloudflare:workers";
import { deliver } from "./delivery";
import { chatSigningKey } from "./env";
import { TICKET_HEADER, verifyTicket } from "./signing";
import type { Envelope, SocketTag } from "./protocol";
import type { Env } from "./types";

const log = (event: string) => console.error(JSON.stringify({ event }));

/**
 * Issue #375: one room per conversation (`dm:<player>`, `group:<id>`, `inbox:staff`, `inbox:<player>`). WebSocket Hibernation: the runtime holds the sockets, the object
 * may be evicted while idle and is built again on the next event. It stores nothing: no message, no storage call. Each socket's attachment is its account id and side.
 * - `/connect` (from the Worker): checks the signed ticket again (an unsigned or expired upgrade is refused here too), then accepts the socket.
 * - `/publish` (from the Worker): sends each envelope to the sockets it reaches.
 * Clients only listen: a text "ping" gets "pong" from the runtime without waking the room, anything else is ignored.
 */
export class ChatRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/connect") {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket upgrade.", { status: 426 });
      const ticket = await verifyTicket(chatSigningKey(this.env), request.headers.get(TICKET_HEADER));
      if (!ticket) { log("chat_room_upgrade_refused"); return new Response("Not allowed.", { status: 401 }); }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ accountId: ticket.accountId, side: ticket.side } satisfies SocketTag);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (path === "/publish" && request.method === "POST") {
      const { events } = await request.json() as { events: Envelope[] };
      return Response.json({ delivered: deliver(this.ctx.getWebSockets(), events) });
    }
    return new Response("Not found.", { status: 404 });
  }

  async webSocketMessage() { /* clients only listen; "ping" is answered by the auto-response */ }

  async webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, "closed"); } catch { /* already closed */ }
  }

  async webSocketError(ws: WebSocket) {
    try { ws.close(1011, "error"); } catch { /* already closed */ }
  }
}
