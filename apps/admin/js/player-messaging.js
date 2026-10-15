import { requireRole, wireShell } from "./common.js?v=5";
import { RealtimeChat } from "./realtime-chat.js";

await requireRole("player");
wireShell();

const chat = new RealtimeChat({
  roomsEndpoint: "/api/chat/rooms",
  roomList: document.querySelector("#chatRoomList"),
  thread: document.querySelector("#playerMessageThread"),
  form: document.querySelector("#playerMessageForm"),
  textarea: document.querySelector("#playerMessageText"),
  title: document.querySelector("#chatRoomTitle"),
  meta: document.querySelector("#chatRoomMeta"),
  typing: document.querySelector("#chatTyping")
});

try { await chat.start(); }
catch (error) {
  const thread = document.querySelector("#playerMessageThread");
  if (thread) thread.textContent = error?.message || "Could not start messaging.";
}
