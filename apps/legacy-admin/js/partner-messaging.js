import { requireRole, wireShell } from "./common.js?v=4";
import { RealtimeChat } from "./realtime-chat.js";

await requireRole("partner");
wireShell();

const chat = new RealtimeChat({
  roomsEndpoint: "/partner/api/chat/rooms",
  roomList: document.querySelector("#chatRoomList"),
  thread: document.querySelector("#partnerMessageThread"),
  form: document.querySelector("#partnerMessageForm"),
  textarea: document.querySelector("#partnerMessageText"),
  title: document.querySelector("#chatRoomTitle"),
  meta: document.querySelector("#chatRoomMeta"),
  typing: document.querySelector("#chatTyping")
});

try { await chat.start(); }
catch (error) {
  const thread = document.querySelector("#partnerMessageThread");
  if (thread) thread.textContent = error?.message || "Could not start messaging.";
}
