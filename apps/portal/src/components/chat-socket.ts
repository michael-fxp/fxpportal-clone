"use client";
import { useEffect, useRef, useState } from "react";
import type { ChatEvent } from "@fxp/portal-chat/protocol";
import { SOCKET_CLOSE_REMOVED, reconnectDelay } from "@/lib/messages";

/**
 * Issue #375: one live socket per open conversation (`dm:<player>`, `group:<id>`, or `inbox` for the list and the badge). It reconnects with backoff (1 s, doubling, up to
 * 30 s) and says whether it is open, so the #266 30-second reload runs only while it is closed. It only listens; a "ping" every 25 s keeps idle proxies from dropping it
 * (the room answers "pong" without waking). A player removed from a group gets close code 4003 and it stops. `conversation` null (messages_v2 off): no socket.
 */
export type SocketState = "off" | "connecting" | "open" | "closed";
export function useChatSocket(conversation: string | null, onEvent: (event: ChatEvent) => void): SocketState {
  const [state, setState] = useState<SocketState>(conversation ? "connecting" : "off");
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    if (!conversation || typeof WebSocket === "undefined") { setState("off"); return; }
    let socket: WebSocket | null = null, retry: ReturnType<typeof setTimeout> | undefined, ping: ReturnType<typeof setInterval> | undefined, delay: number | null = null, stopped = false;
    const connect = () => {
      if (stopped) return;
      setState(current => current === "open" ? "closed" : current === "off" ? "connecting" : current);
      const scheme = location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${scheme}://${location.host}/api/chat/socket?c=${encodeURIComponent(conversation)}`);
      socket.onopen = () => { delay = null; setState("open"); ping = setInterval(() => { try { socket?.send("ping"); } catch { /* closing */ } }, 25_000); };
      socket.onmessage = message => {
        if (typeof message.data !== "string" || message.data === "pong") return;
        try { handler.current(JSON.parse(message.data) as ChatEvent); } catch { /* not an event */ }
      };
      socket.onclose = close => {
        clearInterval(ping);
        setState("closed");
        if (stopped || close.code === SOCKET_CLOSE_REMOVED) return;
        delay = reconnectDelay(delay);
        retry = setTimeout(connect, delay);
      };
    };
    connect();
    return () => { stopped = true; clearTimeout(retry); clearInterval(ping); try { socket?.close(1000, "left"); } catch { /* closed */ } };
  }, [conversation]);
  return state;
}
