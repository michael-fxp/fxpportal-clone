"use client";
import { useEffect, useRef, useState } from "react";
import type { ChatEvent } from "@fxp/portal-chat/protocol";
import { runSocketLoop } from "@/lib/chat-socket-loop";
import { useAfterIdle } from "@/hooks/use-after-idle";
import type { SocketLike, SocketState } from "@/lib/chat-socket-loop";

/**
 * Issue #375: one live socket per open conversation (`dm:<player>`, `group:<id>`, or `inbox` for the list and the badge; issue #533: the inbox one is shared per page by
 * `InboxLiveProvider`). The loop (reconnect backoff, ping, stop on 4003, and #533's stop after a 401 or 403 handshake) is `runSocketLoop`. It says whether it is open, so the
 * #266 30-second reload runs only while it is closed. `conversation` null (messages_v2 off): no socket.
 * Issue #537: the socket opens after hydration, once the browser is idle (`useAfterIdle`); until then it is "connecting", so the page's 30-second reload covers the wait.
 */
export type { SocketState };
export function useChatSocket(conversation: string | null, onEvent: (event: ChatEvent) => void): SocketState {
  const [state, setState] = useState<SocketState>(conversation ? "connecting" : "off");
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const ready = useAfterIdle();
  useEffect(() => {
    if (!conversation || typeof WebSocket === "undefined") { setState("off"); return; }
    setState(current => current === "off" ? "connecting" : current);
    if (!ready) return;
    const path = `/api/chat/socket?c=${encodeURIComponent(conversation)}`;
    return runSocketLoop({
      open: () => new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${path}`) as unknown as SocketLike,
      probe: async () => (await fetch(path, { cache: "no-store", credentials: "same-origin" }).catch(() => null))?.status ?? null,
      onEvent: data => { try { handler.current(JSON.parse(data) as ChatEvent); } catch { /* not an event */ } },
      onState: setState,
    });
  }, [conversation, ready]);
  return state;
}
