import { escapeHtml } from "./common.js?v=4";

export class RealtimeChat {
  constructor({ roomsEndpoint, roomList, thread, form, textarea, title, meta, typing, onRoomSelected, onMessage }) {
    this.roomsEndpoint = roomsEndpoint;
    this.roomList = roomList;
    this.thread = thread;
    this.form = form;
    this.textarea = textarea;
    this.title = title;
    this.meta = meta;
    this.typing = typing;
    this.onRoomSelected = onRoomSelected;
    this.onMessage = onMessage;
    this.rooms = [];
    this.selected = null;
    this.socket = null;
    this.messages = [];
    this.reconnectTimer = null;
    this.typingTimer = null;
    this.roomFilter = "";
    this.roomPredicate = null;
  }

  async start() {
    this.form?.addEventListener("submit", (event) => this.sendMessage(event));
    this.textarea?.addEventListener("input", () => this.sendTyping());
    this.roomList?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-chat-room]");
      if (!button) return;
      const room = this.rooms.find((item) => item.id === button.dataset.chatRoom);
      if (room) this.selectRoom(room);
    });
    await this.loadRooms();
  }

  async loadRooms() {
    const response = await fetch(this.roomsEndpoint, { credentials: "same-origin", headers: { Accept: "application/json" } });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || "Could not load chat rooms.");
    this.rooms = Array.isArray(result.rooms) ? result.rooms : [];
    this.renderRooms();
    if (this.rooms.length) this.selectRoom(this.rooms[0]);
    else this.renderEmpty("No partner group chats are available yet. A room appears automatically when a partner is assigned to the player.");
  }

  renderRooms() {
    if (!this.roomList) return;
    const visibleRooms = this.rooms.filter((room) => {
      const haystack = `${room.playerName || ""} ${room.partnerName || ""} ${room.title || ""}`.toLowerCase();
      return (!this.roomFilter || haystack.includes(this.roomFilter)) && (!this.roomPredicate || this.roomPredicate(room));
    });
    this.roomList.innerHTML = visibleRooms.length ? visibleRooms.map((room) => {
      const primary = this.isPlayerView()
        ? (room.title || room.partnerName || room.partnerCountry || "Conversation")
        : (this.isTeamView()
          ? (room.kind === "team" ? (room.playerName || "Player") : `${room.playerName || "Player"} & ${room.partnerName || "Partner"}`)
          : (room.playerName || "Player"));
      const secondary = this.isPlayerView()
        ? (room.kind === "team" ? "Official support" : (room.partnerCountry || "International"))
        : (this.isTeamView() && room.kind === "team" ? "" : (room.partnerName || "Partner"));
      return `
      <button class="message-player-button ${this.selected?.id === room.id ? "active" : ""}" type="button" data-chat-room="${escapeHtml(room.id)}">
        <span class="message-player-name-row"><strong>${escapeHtml(primary)}</strong>${this.isTeamView() && room.priority ? `<span class="message-priority-tag ${escapeHtml(room.priority)}">${escapeHtml(room.priority)}</span>` : ""}${Number(room.unreadCount || 0) ? `<span class="message-unread-badge">${Number(room.unreadCount)}</span>` : ""}</span>
        ${secondary ? `<small class="muted">${escapeHtml(secondary)}</small>` : ""}
      </button>
    `; }).join("") : '<div class="message-empty-state">No matching conversations.</div>';
  }

  setRoomFilter(value) {
    this.roomFilter = String(value || "").trim().toLowerCase();
    this.renderRooms();
  }

  selectRoom(room) {
    if (this.selected?.id === room.id && this.socket?.readyState === WebSocket.OPEN) return;
    this.selected = room;
    this.messages = [];
    this.renderRooms();
    if (this.title) this.title.textContent = room.title || "Group chat";
    if (this.meta) this.meta.textContent = this.isPlayerView()
      ? (room.kind === "team" ? "Official Futxperform support" : `${room.partnerCountry || "International"} representative`)
      : `${room.playerName || "Player"} • ${room.partnerName || "Partner"}`;
    this.onRoomSelected?.(room);
    this.connect(room);
  }

  connect(room) {
    clearTimeout(this.reconnectTimer);
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.close(1000, "Switching room");
    }
    const url = new URL(room.wsPath, window.location.origin);
    url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    this.socket = socket;
    this.setConnectionState("Connecting…");

    socket.addEventListener("open", () => this.setConnectionState("Connected • real-time"));
    socket.addEventListener("message", (event) => this.handleEvent(event));
    socket.addEventListener("close", () => {
      if (this.socket !== socket || this.selected?.id !== room.id) return;
      this.setConnectionState("Reconnecting…");
      this.reconnectTimer = setTimeout(() => this.connect(room), 1500);
    });
    socket.addEventListener("error", () => this.setConnectionState("Connection issue"));
  }

  handleEvent(event) {
    let payload;
    try { payload = JSON.parse(event.data); } catch { return; }
    if (payload.type === "snapshot") {
      this.messages = Array.isArray(payload.messages) ? payload.messages : [];
      this.renderMessages();
      this.renderPresence(payload.presence);
      return;
    }
    if (payload.type === "message" && payload.message) {
      this.messages.push(payload.message);
      this.renderMessages();
      this.onMessage?.(payload.message, this.selected);
      return;
    }
    if (payload.type === "presence") {
      this.renderPresence(payload.presence);
      return;
    }
    if (payload.type === "typing") {
      if (!this.typing) return;
      this.typing.textContent = payload.typing ? `${this.isPlayerView() && payload.actor?.role === "partner" ? (this.selected?.partnerCountry || "Partner") : (payload.actor?.name || "Someone")} is typing…` : "";
      if (payload.typing) {
        clearTimeout(this.typingTimer);
        this.typingTimer = setTimeout(() => { if (this.typing) this.typing.textContent = ""; }, 2200);
      }
    }
  }

  renderMessages() {
    if (!this.thread) return;
    this.thread.innerHTML = this.messages.length ? this.messages.map((message) => {
      const own = this.isOwn(message);
      const system = message.senderRole === "system" || message.kind === "automation";
      return `
        <div class="message-bubble ${system ? "from-system" : (own ? "from-player" : "from-team")}">
          <div class="message-bubble-meta">
            <strong>${escapeHtml(this.displaySender(message))}</strong>
            <span>${escapeHtml(formatTimestamp(message.sentAt))}</span>
          </div>
          <p>${escapeHtml(message.text || "")}</p>
        </div>`;
    }).join("") : '<div class="message-empty-state">No messages yet. Start the conversation.</div>';
    this.thread.scrollTop = this.thread.scrollHeight;
  }

  isOwn(message) {
    if (this.isPlayerView()) return message.senderRole === "player";
    if (this.isTeamView()) return message.senderRole === "team";
    return message.senderRole === "partner";
  }

  isPlayerView() {
    return window.location.pathname.startsWith("/player/");
  }

  isTeamView() {
    return window.location.pathname.startsWith("/team/");
  }

  displaySender(message) {
    if (message.senderRole === "system" || message.kind === "automation") return "Futxperform";
    if (this.isOwn(message)) return "You";
    if (this.isPlayerView() && message.senderRole === "partner") return `${this.selected?.partnerCountry || "International"} representative`;
    return message.senderName || "Partner";
  }

  sendMessage(event) {
    event?.preventDefault();
    const text = String(this.textarea?.value || "").trim();
    if (!text || !this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type: "message", text }));
    if (this.textarea) this.textarea.value = "";
    this.socket.send(JSON.stringify({ type: "typing", typing: false }));
  }

  sendTyping() {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type: "typing", typing: Boolean(String(this.textarea?.value || "").trim()) }));
  }

  renderPresence(presence = {}) {
    if (!this.meta || !this.selected) return;
    const counterpartOnline = this.isPlayerView()
      ? Number(presence.partners || 0) + Number(presence.team || 0) > 0
      : (this.selected.kind === "team" ? Number(presence.team || 0) > 0 : Number(presence.players || 0) > 0);
    this.meta.textContent = this.isPlayerView()
      ? `${this.selected.kind === "team" ? "Futxperform Team" : `${this.selected.partnerCountry || "International"} representative`} • ${counterpartOnline ? "Online" : "Offline"}`
      : `${this.selected.playerName || "Player"} • ${this.selected.partnerName || "Partner"} • ${counterpartOnline ? "Online" : "Offline"}`;
  }

  setConnectionState(value) {
    const target = document.querySelector("#chatConnectionState");
    if (target) target.textContent = value;
  }

  renderEmpty(text) {
    if (this.thread) this.thread.innerHTML = `<div class="message-empty-state">${escapeHtml(text)}</div>`;
    if (this.form) this.form.hidden = true;
  }
}

function formatTimestamp(value) {
  const date = new Date(value || "");
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}
