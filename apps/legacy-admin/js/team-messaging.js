import { requireRole, wireShell } from "./common.js?v=4";
import { RealtimeChat } from "./realtime-chat.js?v=3";

await requireRole("team");
wireShell();

const playerInput = document.querySelector("#groupPlayer");
const playerOptions = document.querySelector("#groupPlayerOptions");
const partnerSelect = document.querySelector("#groupPartner");
const groupForm = document.querySelector("#createGroupForm");
const groupStatus = document.querySelector("#groupStatus");
const markUnreadButton = document.querySelector("#markChatUnread");
const prioritySelect = document.querySelector("#chatPriority");
const viewPlayerProfileButton = document.querySelector("#viewChatPlayerProfile");
const unreadTotalBadge = document.querySelector("#unreadTotalBadge");
const conversationSearch = document.querySelector("#conversationSearch");
const broadcastPanel = document.querySelector("#broadcastPanel");
const broadcastForm = document.querySelector("#broadcastForm");
const broadcastPlayers = document.querySelector("#broadcastPlayers");
const broadcastSearch = document.querySelector("#broadcastSearch");
const broadcastText = document.querySelector("#broadcastText");
const broadcastStatus = document.querySelector("#broadcastStatus");
const broadcastSelectedCount = document.querySelector("#broadcastSelectedCount");
let playerDirectory = [];
const selectedPlayerIds = new Set();
let inboxFilter = "all";
let pendingBatchId = "";

function updatePlayerProfileButton(room) {
  if (!viewPlayerProfileButton || !room?.playerId) {
    if (viewPlayerProfileButton) {
      viewPlayerProfileButton.hidden = true;
      viewPlayerProfileButton.href = "#";
    }
    return;
  }

  const destination = new URL("player-profile.html", window.location.href);
  destination.searchParams.set("id", String(room.playerId));
  destination.searchParams.set("from", "messages");
  if (room.id) destination.searchParams.set("room", String(room.id));

  viewPlayerProfileButton.href = destination.toString();
  viewPlayerProfileButton.hidden = false;
}

async function loadDirectory() {
  const response = await fetch("/team/api/chat/rooms", { credentials: "same-origin", headers: { Accept: "application/json" } });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.error || "Could not load messaging.");
  playerDirectory = Array.isArray(result.players) ? result.players : [];
  renderBroadcastPlayers();
  playerOptions.innerHTML = playerDirectory.map((player) =>
    `<option value="${escapeAttribute(player.name)}">${escapeText(player.email || "")}</option>`
  ).join("");
  partnerSelect.innerHTML = '<option value="">Select partner</option>' + (result.partners || []).map((partner) =>
    `<option value="${escapeAttribute(partner.name)}">${escapeText(partner.name)}${partner.country ? ` — ${escapeText(partner.country)}` : ""}</option>`
  ).join("");
}

function renderBroadcastPlayers() {
  const query = String(broadcastSearch?.value || "").trim().toLowerCase();
  const matches = playerDirectory.filter((player) => `${player.name || ""} ${player.email || ""}`.toLowerCase().includes(query));
  broadcastPlayers.innerHTML = matches.length ? matches.map((player) => `
    <label class="message-broadcast-player"><input type="checkbox" value="${escapeAttribute(player.id)}" ${selectedPlayerIds.has(String(player.id)) ? "checked" : ""}>
      <span><strong>${escapeText(player.name || "Player")}</strong><small>${escapeText(player.email || "")}</small></span></label>
  `).join("") : '<p class="muted">No matching players.</p>';
  broadcastSelectedCount.textContent = `${selectedPlayerIds.size} selected`;
}

const chat = new RealtimeChat({
  roomsEndpoint: "/team/api/chat/rooms",
  roomList: document.querySelector("#chatRoomList"),
  thread: document.querySelector("#teamMessageThread"),
  form: document.querySelector("#teamMessageForm"),
  textarea: document.querySelector("#teamMessageText"),
  title: document.querySelector("#chatRoomTitle"),
  meta: document.querySelector("#chatRoomMeta"),
  typing: document.querySelector("#chatTyping"),
  onRoomSelected: (room) => {
    updatePlayerProfileButton(room);
    if (prioritySelect) {
      prioritySelect.disabled = false;
      prioritySelect.value = room.priority || "";
    }
    setReadState(room.id, false);
  },
  onMessage: (message, room) => {
    if (message?.senderRole !== "team" && document.visibilityState === "visible") setReadState(room.id, false);
  }
});

async function setReadState(roomId, unread) {
  if (!roomId) return;
  await fetch("/team/api/chat/read-state", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ roomId, unread, playerName: chat.selected?.playerName || "Player", partnerName: chat.selected?.partnerName || "" })
  });
  const room = chat.rooms.find((item) => item.id === roomId);
  if (room) room.unreadCount = unread ? Math.max(1, Number(room.unreadCount || 0)) : 0;
  chat.renderRooms();
  await refreshUnread();
}

async function refreshUnread() {
  const response = await fetch("/team/api/chat/unread", { credentials: "same-origin", headers: { Accept: "application/json" } });
  const result = await response.json();
  if (!response.ok || !result.success) return;
  const counts = new Map((result.rooms || []).map((room) => [room.roomId, Number(room.unreadCount || 0)]));
  for (const room of chat.rooms) room.unreadCount = counts.get(room.id) || 0;
  const priorities = new Map((result.priorityRooms || []).map((room) => [room.roomId, room.priority]));
  for (const room of chat.rooms) room.priority = priorities.get(room.id) || "";
  if (prioritySelect && chat.selected) prioritySelect.value = chat.selected.priority || "";
  chat.renderRooms();
  unreadTotalBadge.textContent = `${result.total} unread`;
  unreadTotalBadge.hidden = !Number(result.total || 0);
}

prioritySelect?.addEventListener("change", async () => {
  if (!chat.selected) return;
  const previous = chat.selected.priority || "";
  const priority = prioritySelect.value;
  try {
    const response = await fetch("/team/api/chat/priority", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ roomId: chat.selected.id, priority,
        playerName: chat.selected.playerName, partnerName: chat.selected.partnerName })
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || "Could not update conversation priority.");
    chat.selected.priority = priority;
    chat.renderRooms();
  } catch (error) {
    prioritySelect.value = previous;
    window.alert(error.message || "Could not update conversation priority.");
  }
});

markUnreadButton?.addEventListener("click", async () => {
  if (!chat.selected) return;
  await setReadState(chat.selected.id, true);
});

conversationSearch?.addEventListener("input", () => chat.setRoomFilter(conversationSearch.value));

document.querySelectorAll("[data-message-filter]").forEach((button) => button.addEventListener("click", () => {
  inboxFilter = button.dataset.messageFilter;
  document.querySelectorAll("[data-message-filter]").forEach((item) => item.classList.toggle("active", item === button));
  chat.roomPredicate = (room) => inboxFilter === "all" || (inboxFilter === "unread" ? Number(room.unreadCount || 0) > 0 : room.priority === "technical");
  chat.renderRooms();
}));

document.querySelector("#openBroadcast")?.addEventListener("click", () => {
  broadcastPanel.hidden = false;
  renderBroadcastPlayers();
  broadcastSearch.focus();
});
document.querySelector("#closeBroadcast")?.addEventListener("click", () => { broadcastPanel.hidden = true; });
broadcastSearch?.addEventListener("input", renderBroadcastPlayers);
broadcastPlayers?.addEventListener("change", (event) => {
  const box = event.target.closest('input[type="checkbox"]');
  if (!box) return;
  if (box.checked) selectedPlayerIds.add(box.value);
  else selectedPlayerIds.delete(box.value);
  pendingBatchId = "";
  broadcastSelectedCount.textContent = `${selectedPlayerIds.size} selected`;
});
broadcastText?.addEventListener("input", () => { pendingBatchId = ""; });
broadcastForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = String(broadcastText.value || "").trim();
  const playerIds = [...selectedPlayerIds];
  if (!playerIds.length || playerIds.length > 50) {
    broadcastStatus.textContent = "Choose 1–50 players.";
    return;
  }
  if (!text) return;
  const submit = broadcastForm.querySelector('[type="submit"]');
  submit.disabled = true;
  if (!pendingBatchId) pendingBatchId = crypto.randomUUID();
  broadcastStatus.textContent = `Sending to ${playerIds.length} player${playerIds.length === 1 ? "" : "s"}…`;
  try {
    const response = await fetch("/team/api/chat/broadcast", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ text, playerIds, batchId: pendingBatchId })
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || "Message could not be sent.");
    broadcastStatus.textContent = `Sent to ${result.sent} player${result.sent === 1 ? "" : "s"}.`;
    broadcastText.value = "";
    pendingBatchId = "";
    selectedPlayerIds.clear();
    renderBroadcastPlayers();
    await chat.loadRooms();
  } catch (error) {
    broadcastStatus.textContent = error.message || "Message could not be sent.";
  } finally {
    submit.disabled = false;
  }
});

groupForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    groupStatus.textContent = "Creating group chat…";
    const typedPlayer = String(playerInput.value || "").trim().toLowerCase();
    const selectedPlayer = playerDirectory.find((player) =>
      String(player.name || "").trim().toLowerCase() === typedPlayer
      || String(player.email || "").trim().toLowerCase() === typedPlayer
    );
    if (!selectedPlayer) throw new Error("Select a player name from the suggestions.");
    const response = await fetch("/team/api/chat/groups", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ playerId: selectedPlayer.id, partnerName: partnerSelect.value })
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || "Could not create the group chat.");
    groupStatus.textContent = result.message;
    await chat.loadRooms();
  } catch (error) {
    groupStatus.textContent = error?.message || "Could not create the group chat.";
  }
});

try {
  await loadDirectory();
  await chat.start();
  const requestedParams = new URLSearchParams(window.location.search);
  const requestedPlayerId = requestedParams.get("player") || "";
  const requestedRoomId = requestedParams.get("room") || "";
  const requestedRoom = chat.rooms.find((room) => String(room.id) === String(requestedRoomId))
    || chat.rooms.find((room) => String(room.playerId) === String(requestedPlayerId) && room.kind === "team")
    || chat.rooms.find((room) => String(room.playerId) === String(requestedPlayerId));
  if (requestedRoom) {
    conversationSearch.value = requestedRoom.playerName || "";
    chat.setRoomFilter(conversationSearch.value);
    chat.selectRoom(requestedRoom);
  }
  await refreshUnread();
  window.setInterval(refreshUnread, 10000);
} catch (error) {
  if (groupStatus) groupStatus.textContent = error?.message || "Could not start messaging.";
}

function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function escapeAttribute(value) { return escapeText(value); }
