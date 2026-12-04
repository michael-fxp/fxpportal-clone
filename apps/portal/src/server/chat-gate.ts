import { TICKET_HEADER } from "@fxp/portal-chat/signing";

/**
 * Issue #375: the WebSocket upgrade of GET /api/chat/socket, in the Worker entry (worker.ts) ahead of Next.js, because a Next.js route cannot answer 101 with a socket.
 * 1. The same URL goes to the portal's own route as a plain GET (no upgrade headers): it checks the session, the active status, the password state and the access
 *    (membership, or messages.inbox) and answers a short-lived signed ticket, or 401, 403, 404 or 503, which is returned as is.
 * 2. The upgrade goes to the chat Worker (service binding CHAT) with the ticket; it refuses an unsigned or expired one. No cookie or other header of the browser goes on.
 * Without the binding, or on any failure, the answer is 503 and the client keeps the 30-second reload. Relative imports only: worker.ts bundles this file outside Next.js.
 */
export const SOCKET_PATH = "/api/chat/socket";
const CONNECT_URL = "https://portal-chat/connect";
const UPGRADE_HEADERS = ["upgrade", "connection", "sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions", "sec-websocket-protocol"];
const unavailable = () => Response.json({ error: "Live updates are not available. Messages reload every 30 seconds." }, { status: 503, headers: { "cache-control": "no-store" } });

/** The answer to a socket upgrade, or null when the request is anything else (it goes to Next.js unchanged). */
export async function chatGate(request: Request, chat: Pick<Fetcher, "fetch"> | undefined, portal: (request: Request) => Promise<Response>): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== SOCKET_PATH || request.method !== "GET" || request.headers.get("upgrade")?.toLowerCase() !== "websocket") return null;
  try {
    const plain = new Headers(request.headers);
    for (const name of UPGRADE_HEADERS) plain.delete(name);
    const check = await portal(new Request(url, { method: "GET", headers: plain }));
    if (!check.ok) return check;
    const ticket = (await check.json() as { ticket?: unknown }).ticket;
    if (!chat || typeof ticket !== "string") return unavailable();
    const forward = new Headers({ [TICKET_HEADER]: ticket });
    for (const name of UPGRADE_HEADERS) { const value = request.headers.get(name); if (value) forward.set(name, value); }
    return await chat.fetch(CONNECT_URL, { method: "GET", headers: forward });
  } catch {
    console.error(JSON.stringify({ event: "chat_socket_forward_failed" }));
    return unavailable();
  }
}
