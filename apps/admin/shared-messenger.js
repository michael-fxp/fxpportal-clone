(() => {
  if (window.__FXP_SHARED_MESSENGER_LOADED__) return;
  window.__FXP_SHARED_MESSENGER_LOADED__ = true;
  const base = window.FXP_SHARED_CHAT_BASE
    || (location.pathname.startsWith("/team/") ? "/team/api/shared-chat" : "/api/shared-chat");
  const MAX_FILE_SIZE = 5 * 1024 * 1024;
  let selected = null;
  let me = null;
  let timer = null;
  let minimized = false;
  const minimizedConversations = new Map();
  let menu = null;
  let trigger = null;
  let launcher = null;
  let notificationTimer = null;
  let unreadTotal = 0;
  let incomingDock = null;
  let latestDirectoryUsers = [];
  let imageLightbox = null;
  let unreadInitialized = false;
  const transferredCircleIds = new Set(
    String(new URLSearchParams(location.search).get("chat_circles") || "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => /^[A-Za-z0-9_-]{1,120}$/.test(id))
  );
  let messagesInitialized = false;
  let knownMessageIds = new Set();
  let lastSoundAt = 0;
  const notificationSound = new Audio("/message-notification.mp3?v=2");
  notificationSound.preload = "auto";
  notificationSound.volume = 0.7;

  function playNotificationSound() {
    const now = Date.now();
    if (now - lastSoundAt < 1500) return;
    lastSoundAt = now;
    notificationSound.currentTime = 0;
    notificationSound.play().catch(() => {});
  }

  const unlockNotificationSound = () => {
    const previousVolume = notificationSound.volume;
    notificationSound.volume = 0;
    notificationSound.play().then(() => {
      notificationSound.pause();
      notificationSound.currentTime = 0;
      notificationSound.volume = previousVolume;
    }).catch(() => { notificationSound.volume = previousVolume; });
  };
  document.addEventListener("pointerdown", unlockNotificationSound, { once: true });
  document.addEventListener("keydown", unlockNotificationSound, { once: true });

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
  const initials = (value) => String(value || "?").trim().split(/\s+/).filter(Boolean)
    .slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
  const avatarContent = (id, name, hasAvatar) => hasAvatar
    ? `<img src="${base}/profile/avatar/${encodeURIComponent(id)}" alt="${esc(name)} profile picture" style="width:100%;height:100%;display:block;object-fit:cover;border-radius:50%">`
    : esc(initials(name));

  async function api(path, options = {}) {
    const isForm = options.body instanceof FormData;
    const response = await fetch(base + path, {
      credentials: "same-origin",
      method: options.method || "GET",
      keepalive: Boolean(options.keepalive),
      headers: isForm ? undefined : { "content-type": "application/json" },
      body: options.body ? (isForm ? options.body : JSON.stringify(options.body)) : undefined
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Messaging is unavailable");
    return data;
  }

  const style = document.createElement("style");
  style.textContent = `
    .topbar .global-attendance-status.fxp-workspace-profile,.topbar .global-profile-avatar.fxp-workspace-profile{width:52px;height:52px;min-width:52px;min-height:52px;box-sizing:border-box;margin-left:auto;padding:0;display:grid;place-items:center;overflow:hidden;border:2px solid #f5d764;border-radius:50%;background:#2d2d2d;color:#f5d764;font-size:16px;font-weight:900}.fxp-workspace-profile img{width:100%;height:100%;display:block;object-fit:cover}
    .fxp-msg-launch{position:relative;display:inline-flex}.fxp-msg-launch.before-status{margin-left:auto;margin-right:10px}.fxp-msg-launch.floating{position:fixed;right:24px;bottom:22px;z-index:10002}.fxp-msg-launch.floating .fxp-msg-menu{top:auto;bottom:calc(100% + 9px)}.topbar:has(.fxp-msg-launch.before-status) .global-attendance-status{margin-left:0}.fxp-msg-top{position:relative;width:38px;height:38px;border:1px solid #424241;border-radius:9px;background:#2a2a2a;color:#f5d764;display:inline-grid;place-items:center;cursor:pointer;flex:0 0 auto}.fxp-msg-launch.floating .fxp-msg-top{width:52px;height:52px;border-radius:50%;box-shadow:0 12px 34px #000a}.fxp-msg-top:hover,.fxp-msg-top[aria-expanded="true"]{border-color:#f5d764}.fxp-msg-top svg{width:20px;fill:currentColor}.fxp-msg-launch.floating .fxp-msg-top svg{width:23px}.fxp-msg-unread{position:absolute;top:-7px;right:-7px;display:grid;place-items:center;min-width:21px;height:21px;padding:0 5px;border:2px solid #181818;border-radius:999px;background:#ff5f62;color:#fff;font-size:11px;font-weight:900}.fxp-msg-unread[hidden]{display:none}
    .fxp-msg-menu{position:absolute;top:calc(100% + 9px);right:0;width:330px;max-height:430px;overflow:auto;z-index:10001;background:#181818;border:1px solid #424241;border-top:3px solid #f5d764;border-radius:12px;box-shadow:0 18px 55px #000b;color:#fff}.fxp-msg-menu[hidden]{display:none}.fxp-msg-menu-head{position:sticky;top:0;z-index:1;padding:13px 14px;background:#242424;border-bottom:1px solid #424241}.fxp-msg-menu-head strong,.fxp-msg-menu-head small{display:block}.fxp-msg-menu-head small{margin-top:3px;color:#aaa}
    .fxp-msg-panel{position:fixed;right:24px;bottom:0;width:360px;height:520px;z-index:10000;background:#181818;border:1px solid #424241;border-top:3px solid #f5d764;border-radius:14px 14px 0 0;box-shadow:0 18px 55px #000b;display:flex;flex-direction:column;overflow:hidden;color:#fff;font:13px Inter,Arial,sans-serif}.fxp-msg-panel[hidden]{display:none}.fxp-msg-panel.min{height:58px}.fxp-msg-panel.min .fxp-msg-body,.fxp-msg-panel.min .fxp-msg-compose{display:none}
    .fxp-msg-incoming-tabs{position:fixed;right:18px;bottom:18px;z-index:10001;display:flex;flex-direction:column-reverse;align-items:flex-end;gap:10px;max-height:65vh}.fxp-msg-incoming-tabs.panel-open{right:396px}.fxp-msg-incoming-tab{position:relative;width:58px;height:58px;min-width:58px;padding:0;border:2px solid #f5d764;border-radius:50%;background:#242424;color:#fff;display:grid;place-items:center;box-shadow:0 10px 30px #000a;cursor:pointer}.fxp-msg-incoming-tab:hover{transform:translateY(-1px);box-shadow:0 13px 34px #000c}.fxp-msg-incoming-avatar{position:relative;width:100%;height:100%;border-radius:50%;display:grid;place-items:center;background:#3a3a3a;color:#f5d764;font-size:17px;font-weight:900}.fxp-msg-incoming-avatar::after{content:"";position:absolute;right:1px;bottom:2px;width:10px;height:10px;border:2px solid #242424;border-radius:50%;background:#777}.fxp-msg-incoming-avatar.online::after{background:#45c987}.fxp-msg-incoming-name{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.fxp-msg-incoming-count{position:absolute;right:-7px;top:-7px;z-index:2;display:grid;place-items:center;min-width:23px;height:23px;padding:0 6px;border:2px solid #181818;border-radius:999px;background:#ff5f62;color:#fff;font-size:11px;font-weight:900}.fxp-msg-incoming-count[hidden]{display:none}.fxp-msg-circle-close{position:absolute;right:-6px;top:-6px;z-index:4;width:22px;height:22px;padding:0;border:2px solid #181818;border-radius:50%;background:#343434;color:#fff;display:grid;place-items:center;font-size:15px;font-weight:900;line-height:1;opacity:0;pointer-events:none;cursor:pointer}.fxp-msg-incoming-tab:hover .fxp-msg-circle-close,.fxp-msg-incoming-tab:focus-within .fxp-msg-circle-close{opacity:1;pointer-events:auto}.fxp-msg-incoming-tab:hover .fxp-msg-incoming-count{opacity:0}
    .fxp-msg-head{height:56px;flex:0 0 56px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;background:#242424;border-bottom:1px solid #424241}.fxp-msg-title{min-width:0;display:flex;align-items:center;gap:8px}.fxp-msg-title strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.fxp-msg-presence{width:9px;height:9px;flex:0 0 9px;border-radius:50%;background:#777}.fxp-msg-presence.online{background:#45c987}.fxp-msg-actions{display:flex;gap:6px}.fxp-msg-icon{width:30px;height:30px;border:0;border-radius:7px;background:transparent;color:#fff;cursor:pointer;font-size:18px;display:inline-grid;place-items:center;line-height:1}.fxp-msg-icon:hover{background:#343434}
    .fxp-msg-body{flex:1;min-height:0;overflow:auto}.fxp-msg-user{width:100%;padding:12px 14px;border:0;border-bottom:1px solid #333;background:transparent;color:#fff;display:flex;align-items:center;gap:10px;text-align:left;cursor:pointer}.fxp-msg-user:hover{background:#2a2a2a}.fxp-msg-avatar{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:#333;color:#f5d764;font-weight:900}.fxp-msg-user-copy{flex:1;min-width:0}.fxp-msg-user-copy strong,.fxp-msg-user-copy small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.fxp-msg-user-copy small{color:#aaa;margin-top:3px}.fxp-msg-dot{width:9px;height:9px;border-radius:50%;background:#777}.fxp-msg-dot.on{background:#45c987}.fxp-msg-user-unread{display:grid;place-items:center;min-width:21px;height:21px;padding:0 6px;border-radius:999px;background:#f5d764;color:#181818;font-size:11px;font-weight:900}
    .fxp-msg-messages{padding:13px;display:flex;flex-direction:column;gap:5px}.fxp-msg-time{padding:9px 0 5px;text-align:center;color:#aebbd0;font-size:11px;font-weight:700}.fxp-msg-row{display:flex;align-items:flex-end;gap:5px}.fxp-msg-row.mine{justify-content:flex-end}.fxp-msg-bubble-wrap{position:relative;max-width:78%}.fxp-msg-bubble{padding:9px 11px;border:1px solid #424241;border-radius:16px;background:#2a2a2a;white-space:pre-wrap;overflow-wrap:anywhere}.fxp-msg-row.mine .fxp-msg-bubble{background:#f5d764;border-color:#f5d764;color:#181818}.fxp-msg-empty{padding:24px;text-align:center;color:#aaa}.fxp-msg-attachment{display:block;margin-bottom:7px;color:inherit;font-weight:800;text-decoration:underline}.fxp-msg-image-open{max-width:100%;padding:0;border:0;background:transparent;text-align:left;cursor:zoom-in}.fxp-msg-image{display:block;width:min(220px,100%);max-height:220px;object-fit:cover;border-radius:9px;margin-bottom:7px;background:#111}.fxp-msg-lightbox{position:fixed;inset:0;z-index:30000;display:grid;place-items:center;padding:54px;background:#000e}.fxp-msg-lightbox[hidden]{display:none}.fxp-msg-lightbox-image{display:block;max-width:100%;max-height:calc(100vh - 108px);object-fit:contain}.fxp-msg-lightbox-close{position:fixed;right:22px;top:18px;width:44px;height:44px;border:1px solid #666;border-radius:50%;background:#242424;color:#fff;font-size:28px;line-height:1;cursor:pointer}.fxp-msg-lightbox-name{position:fixed;left:20px;bottom:16px;max-width:calc(100vw - 40px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#fff;font-weight:700}.fxp-msg-reactions{display:flex;gap:3px;margin-top:3px}.fxp-msg-reaction{border:1px solid #424241;border-radius:999px;background:#242424;color:#fff;padding:2px 6px;cursor:pointer;font-size:12px}.fxp-msg-reaction.mine{border-color:#f5d764}.fxp-msg-react-control{position:relative;opacity:0;transition:opacity .15s}.fxp-msg-row:hover .fxp-msg-react-control,.fxp-msg-row:focus-within .fxp-msg-react-control,.fxp-msg-react-control.open{opacity:1}.fxp-msg-react-toggle,.fxp-msg-react-option{width:27px;height:27px;border:0;border-radius:50%;background:#343434;color:#fff;cursor:pointer;font-size:15px;padding:0}.fxp-msg-react-menu{position:absolute;left:0;bottom:33px;display:none;gap:2px;padding:5px;border:1px solid #424241;border-radius:999px;background:#242424;box-shadow:0 8px 24px #0009;z-index:3}.fxp-msg-react-control.open .fxp-msg-react-menu{display:flex}.fxp-msg-receipt{text-align:right;color:#999;font-size:10px;margin:2px 4px 5px}
    .fxp-msg-compose{display:block;padding:9px 10px 10px;border-top:1px solid #424241;background:#242424}.fxp-msg-form{display:flex;align-items:center;gap:7px}.fxp-msg-form input[type="text"]{flex:1;min-width:0;height:40px;padding:0 10px;border:1px solid #424241;border-radius:9px;background:#181818;color:#fff}.fxp-msg-attach,.fxp-msg-emoji-toggle,.fxp-msg-send{height:40px;border:0;border-radius:9px;cursor:pointer;display:grid;place-items:center}.fxp-msg-attach,.fxp-msg-emoji-toggle{width:40px;flex:0 0 40px;background:#343434;color:#f5d764;font-size:20px}.fxp-msg-send{background:#f5d764;color:#181818;padding:0 14px;font-weight:800}.fxp-msg-emoji-wrap{position:relative}.fxp-msg-emoji-menu{position:absolute;left:0;bottom:47px;display:none;grid-template-columns:repeat(4,34px);gap:3px;padding:7px;border:1px solid #424241;border-radius:12px;background:#242424;box-shadow:0 10px 30px #000b;z-index:4}.fxp-msg-emoji-wrap.open .fxp-msg-emoji-menu{display:grid}.fxp-msg-emoji-option{width:34px;height:34px;border:0;border-radius:8px;background:transparent;cursor:pointer;font-size:20px}.fxp-msg-emoji-option:hover{background:#343434}.fxp-msg-file{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;padding:7px 9px;border:1px solid #424241;border-radius:8px;background:#181818}.fxp-msg-file[hidden]{display:none}.fxp-msg-file-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.fxp-msg-file button{border:0;background:transparent;color:#ff8585;cursor:pointer;font-weight:900}
    @media(max-width:600px){.fxp-msg-launch.before-status{margin-left:auto;margin-right:7px}.fxp-msg-menu{position:fixed;top:70px;right:8px;width:calc(100vw - 16px);max-height:55vh}.fxp-msg-panel{right:8px;width:calc(100vw - 16px);height:min(70vh,520px)}.fxp-msg-incoming-tabs,.fxp-msg-incoming-tabs.panel-open{right:10px;bottom:12px}.fxp-msg-incoming-tab{width:56px;height:56px;min-width:56px}}`;
  document.head.append(style);

  const panel = document.createElement("section");
  panel.className = "fxp-msg-panel";
  panel.hidden = true;
  panel.innerHTML = '<header class="fxp-msg-head"><div class="fxp-msg-title"></div><div class="fxp-msg-actions"><button class="fxp-msg-icon fxp-msg-min" title="Minimize">−</button><button class="fxp-msg-icon fxp-msg-close" title="Close">×</button></div></header><div class="fxp-msg-body"></div><div class="fxp-msg-compose"></div>';
  document.body.append(panel);
  incomingDock = document.createElement("div");
  incomingDock.className = "fxp-msg-incoming-tabs";
  incomingDock.setAttribute("aria-label", "Unread conversations");
  document.body.append(incomingDock);
  imageLightbox = document.createElement("div");
  imageLightbox.className = "fxp-msg-lightbox";
  imageLightbox.hidden = true;
  imageLightbox.innerHTML = '<button class="fxp-msg-lightbox-close" type="button" title="Close image" aria-label="Close image">×</button><img class="fxp-msg-lightbox-image" alt=""><div class="fxp-msg-lightbox-name"></div>';
  document.body.append(imageLightbox);

  const title = panel.querySelector(".fxp-msg-title");
  const body = panel.querySelector(".fxp-msg-body");
  const compose = panel.querySelector(".fxp-msg-compose");
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  const closeMenu = () => { if (!menu) return; menu.hidden = true; trigger?.setAttribute("aria-expanded", "false"); };
  const closeLightbox = () => { imageLightbox.hidden = true; imageLightbox.querySelector("img").removeAttribute("src"); };
  imageLightbox.querySelector(".fxp-msg-lightbox-close").onclick = closeLightbox;
  imageLightbox.onclick = (event) => { if (event.target === imageLightbox) closeLightbox(); };

  panel.querySelector(".fxp-msg-close").onclick = () => {
    if (selected) {
      const id = String(selected.id);
      minimizedConversations.delete(id);
      api(`/circles/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
      const directoryUser = latestDirectoryUsers.find((user) => String(user.id) === id);
      if (directoryUser) directoryUser.pinned_chat = 0;
      selected = null;
      renderConversationDock();
    }
    panel.hidden = true;
    minimized = false;
    incomingDock.classList.remove("panel-open");
    stop();
    if (launcher?.classList.contains("floating")) launcher.hidden = false;
  };
  panel.querySelector(".fxp-msg-min").onclick = () => {
    if (!selected) return;
    minimized = true;
    panel.hidden = true;
    panel.classList.remove("min");
    minimizedConversations.delete(String(selected.id));
    minimizedConversations.set(String(selected.id), { ...selected });
    api(`/circles/${encodeURIComponent(selected.id)}`, { method: "POST", keepalive: true }).catch(() => {});
    incomingDock.classList.remove("panel-open");
    renderConversationDock();
    stop();
  };
  panel.querySelector(".fxp-msg-head").ondblclick = (event) => {
    if (!event.target.closest("button")) panel.querySelector(".fxp-msg-min").click();
  };
  panel.querySelector(".fxp-msg-head").onclick = (event) => {
    if (minimized && !event.target.closest("button")) panel.querySelector(".fxp-msg-min").click();
  };

  async function openMenu() {
    if (!menu) return;
    if (!menu.hidden) { closeMenu(); return; }
    menu.hidden = false;
    trigger?.setAttribute("aria-expanded", "true");
    menu.innerHTML = '<div class="fxp-msg-menu-head"><strong>Messages</strong><small>Select a staff member</small></div><div class="fxp-msg-empty">Loading staff…</div>';
    try {
      const data = await api("/directory");
      me = data.me;
      updateUnreadBadge(data.users || []);
      menu.innerHTML = '<div class="fxp-msg-menu-head"><strong>Messages</strong><small>Select a staff member</small></div>' + ((data.users || []).map((user) => `
        <button class="fxp-msg-user" data-id="${esc(user.id)}" data-name="${esc(user.display_name)}" data-online="${user.availability_status === "available"}">
          <span class="fxp-msg-avatar">${avatarContent(user.id, user.display_name, Number(user.has_avatar))}</span>
          <span class="fxp-msg-user-copy"><strong>${esc(user.display_name)}</strong><small>${esc(user.email)} · ${esc(user.role)}</small></span>
          ${Number(user.unread_count || 0) ? `<span class="fxp-msg-user-unread">${Number(user.unread_count)}</span>` : ""}
          <i class="fxp-msg-dot ${user.availability_status === "available" ? "on" : ""}"></i>
        </button>`).join("") || '<div class="fxp-msg-empty">No other staff members are available.</div>');
      menu.querySelectorAll(".fxp-msg-user").forEach((button) => {
        button.onclick = () => { closeMenu(); showConversation(button.dataset.id, button.dataset.name, button.dataset.online === "true"); };
      });
    } catch (error) {
      menu.innerHTML = `<div class="fxp-msg-empty">${esc(error.message)}</div>`;
    }
  }

  function updateUnreadBadge(users) {
    latestDirectoryUsers = users;
    const nextUnreadTotal = users.reduce((total, user) => total + Number(user.unread_count || 0), 0);
    if (unreadInitialized && nextUnreadTotal > unreadTotal) playNotificationSound();
    unreadTotal = nextUnreadTotal;
    unreadInitialized = true;
    document.dispatchEvent(new CustomEvent("fxp:chat-unread-update", {
      detail: { users: users.map((user) => ({ id: String(user.id), unreadCount: Number(user.unread_count || 0) })) }
    }));
    renderConversationDock();
    const badge = trigger?.querySelector(".fxp-msg-unread");
    if (!badge) return;
    badge.hidden = unreadTotal === 0;
    badge.textContent = unreadTotal > 99 ? "99+" : String(unreadTotal);
    trigger.setAttribute("aria-label", unreadTotal ? `Open staff messages, ${unreadTotal} unread` : "Open staff messages");
  }

  function renderConversationDock() {
    const users = latestDirectoryUsers;
    const minimizedIds = new Set(minimizedConversations.keys());
    const minimizedUsers = Array.from(minimizedConversations.values()).map((conversation) => {
      const directoryUser = users.find((user) => String(user.id) === String(conversation.id));
      return { ...conversation, directoryUser };
    });
    const unreadUsers = users
      .filter((user) => Number(user.unread_count || 0) > 0 && !Number(user.pinned_chat) && !minimizedIds.has(String(user.id)))
      .sort((left, right) => String(left.latest_unread_at || "").localeCompare(String(right.latest_unread_at || "")));
    const pinnedUsers = users
      .filter((user) => Number(user.pinned_chat) && !minimizedIds.has(String(user.id)))
      .sort((left, right) => String(left.pinned_at || "").localeCompare(String(right.pinned_at || "")));
    incomingDock.innerHTML = minimizedUsers.map(({ id, name, online, directoryUser }) => {
      const count = Number(directoryUser?.unread_count || 0);
      const isOnline = directoryUser ? directoryUser.availability_status === "available" : online;
      return `
      <div class="fxp-msg-incoming-tab" role="button" tabindex="0" title="Open ${esc(name)}" aria-label="Open ${esc(name)} conversation" data-user-id="${esc(id)}" data-user-name="${esc(name)}" data-user-online="${isOnline}" data-minimized="true">
        <span class="fxp-msg-incoming-avatar ${isOnline ? "online" : ""}">${avatarContent(id, name, Number(directoryUser?.has_avatar))}</span>
        <span class="fxp-msg-incoming-name">${esc(name)}</span>
        <span class="fxp-msg-incoming-count" ${count ? "" : "hidden"}>${count > 99 ? "99+" : count}</span>
        <button class="fxp-msg-circle-close" type="button" title="Close ${esc(name)}" aria-label="Close ${esc(name)} minimized conversation">×</button>
      </div>`;
    }).join("") + pinnedUsers.map((user) => `
      <div class="fxp-msg-incoming-tab" role="button" tabindex="0" title="Open ${esc(user.display_name)}" aria-label="Open ${esc(user.display_name)} conversation" data-user-id="${esc(user.id)}" data-user-name="${esc(user.display_name)}" data-user-online="${user.availability_status === "available"}" data-minimized="true">
        <span class="fxp-msg-incoming-avatar ${user.availability_status === "available" ? "online" : ""}">${avatarContent(user.id, user.display_name, Number(user.has_avatar))}</span>
        <span class="fxp-msg-incoming-name">${esc(user.display_name)}</span>
        <span class="fxp-msg-incoming-count" ${Number(user.unread_count) ? "" : "hidden"}>${Number(user.unread_count) > 99 ? "99+" : Number(user.unread_count)}</span>
        <button class="fxp-msg-circle-close" type="button" title="Close ${esc(user.display_name)}" aria-label="Close ${esc(user.display_name)} conversation circle">×</button>
      </div>`).join("") + unreadUsers.map((user) => `
      <button class="fxp-msg-incoming-tab" type="button" title="${esc(user.display_name)} · ${Number(user.unread_count)} unread" aria-label="Open ${esc(user.display_name)} conversation, ${Number(user.unread_count)} unread messages" data-user-id="${esc(user.id)}" data-user-name="${esc(user.display_name)}" data-user-online="${user.availability_status === "available"}">
        <span class="fxp-msg-incoming-avatar ${user.availability_status === "available" ? "online" : ""}">${avatarContent(user.id, user.display_name, Number(user.has_avatar))}</span>
        <span class="fxp-msg-incoming-name">${esc(user.display_name)}</span>
        <span class="fxp-msg-incoming-count">${Number(user.unread_count) > 99 ? "99+" : Number(user.unread_count)}</span>
      </button>`).join("");
    incomingDock.querySelectorAll(".fxp-msg-incoming-tab").forEach((button) => {
      const open = () => showConversation(button.dataset.userId, button.dataset.userName, button.dataset.userOnline === "true");
      button.onclick = (event) => { if (!event.target.closest(".fxp-msg-circle-close")) open(); };
      button.onkeydown = (event) => { if ((event.key === "Enter" || event.key === " ") && !event.target.closest(".fxp-msg-circle-close")) { event.preventDefault(); open(); } };
      const close = button.querySelector(".fxp-msg-circle-close");
      if (close) close.onclick = (event) => {
        event.stopPropagation();
        minimizedConversations.delete(String(button.dataset.userId));
        api(`/circles/${encodeURIComponent(button.dataset.userId)}`, { method: "DELETE" }).catch(() => {});
        const directoryUser = latestDirectoryUsers.find((user) => String(user.id) === String(button.dataset.userId));
        if (directoryUser) directoryUser.pinned_chat = 0;
        renderConversationDock();
      };
    });
  }

  async function refreshNotifications() {
    try {
      const data = await api("/directory");
      me = data.me || me;
      (data.users || []).forEach((user) => {
        if (!transferredCircleIds.has(String(user.id))) return;
        user.pinned_chat = 1;
        api(`/circles/${encodeURIComponent(user.id)}`, { method: "POST", keepalive: true }).catch(() => {});
      });
      updateGlobalAttendance(me);
      updateUnreadBadge(data.users || []);
    } catch {}
  }

  function updateGlobalAttendance(user) {
    if (!user) return;
    document.querySelectorAll(".global-attendance-status, .global-profile-avatar").forEach((element) => {
      element.classList.add("fxp-workspace-profile");
      element.title = user.displayName || "Chat profile";
      element.setAttribute("aria-label", `${user.displayName || "User"} profile picture`);
      element.innerHTML = user.hasAvatar
        ? `<img src="${base}/profile/avatar/${encodeURIComponent(user.id)}" alt="${esc(user.displayName || "User")} profile picture">`
        : esc(initials(user.displayName || "User"));
    });
  }

  function attachmentMarkup(message) {
    if (!message.attachment_name) return "";
    const url = `${base}/dm/${encodeURIComponent(selected.id)}/attachment/${encodeURIComponent(message.id)}`;
    if (/^image\/(jpeg|png|gif|webp)$/i.test(message.attachment_type || "")) {
      return `<button class="fxp-msg-attachment fxp-msg-image-open" type="button" data-image-url="${esc(url)}" data-image-name="${esc(message.attachment_name)}"><img class="fxp-msg-image" src="${esc(url)}" alt="${esc(message.attachment_name)}"><span>${esc(message.attachment_name)}</span></button>`;
    }
    return `<a class="fxp-msg-attachment" href="${esc(url)}" target="_blank" rel="noopener">📎 ${esc(message.attachment_name)}</a>`;
  }

  function messageTime(value) {
    return new Date(`${value}Z`).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
  }

  function reactionMarkup(message) {
    return (message.reactions || []).length ? `<div class="fxp-msg-reactions">${message.reactions.map((reaction) =>
      `<button class="fxp-msg-reaction ${reaction.reacted_by_me ? "mine" : ""}" data-reaction="${esc(reaction.emoji)}" data-message-id="${esc(message.id)}">${esc(reaction.emoji)}${Number(reaction.count) > 1 ? ` ${Number(reaction.count)}` : ""}</button>`
    ).join("")}</div>` : "";
  }

  async function loadMessages() {
    if (!selected) return;
    try {
      const data = await api(`/dm/${encodeURIComponent(selected.id)}`);
      me = data.me;
      const nextMessageIds = new Set((data.messages || []).map((message) => String(message.id)));
      if (messagesInitialized && (data.messages || []).some((message) =>
        message.sender_user_id !== me.id && !knownMessageIds.has(String(message.id)))) {
        playNotificationSound();
      }
      knownMessageIds = nextMessageIds;
      messagesInitialized = true;
      const messages = data.messages || [];
      const latestMine = messages.map((message, index) => message.sender_user_id === me.id ? index : -1).filter((index) => index >= 0).pop();
      body.innerHTML = `<div class="fxp-msg-messages">${messages.map((message, index) => {
        const previous = messages[index - 1];
        const showTime = !previous || new Date(`${message.created_at}Z`) - new Date(`${previous.created_at}Z`) >= 15 * 60 * 1000;
        const mine = message.sender_user_id === me.id;
        const receipt = index === latestMine ? (message.seen_at ? "Seen" : message.delivered_at ? "Delivered" : "Sent") : "";
        return `${showTime ? `<div class="fxp-msg-time">${esc(messageTime(message.created_at))}</div>` : ""}
          <div class="fxp-msg-row ${mine ? "mine" : ""}">
            <div class="fxp-msg-bubble-wrap"><div class="fxp-msg-bubble">${attachmentMarkup(message)}${message.body ? esc(message.body) : ""}</div>${reactionMarkup(message)}${receipt ? `<div class="fxp-msg-receipt">${receipt}</div>` : ""}</div>
            ${!mine ? `<div class="fxp-msg-react-control"><button class="fxp-msg-react-toggle" type="button" title="React to message" aria-label="React to message">☺</button><div class="fxp-msg-react-menu">${['👍','❤️','😂','😮','😢'].map((emoji) => `<button class="fxp-msg-react-option" type="button" data-reaction="${emoji}" data-message-id="${esc(message.id)}">${emoji}</button>`).join('')}</div></div>` : ''}
          </div>`;
      }).join("") || '<div class="fxp-msg-empty">No messages yet.</div>'}</div>`;
      body.querySelectorAll('[data-reaction][data-message-id]').forEach((button) => {
        button.onclick = async () => {
          await api(`/dm/${encodeURIComponent(selected.id)}/${encodeURIComponent(button.dataset.messageId)}/reaction`, { method: "POST", body: { emoji: button.dataset.reaction } });
          await loadMessages();
        };
      });
      body.querySelectorAll('.fxp-msg-image-open').forEach((button) => {
        button.onclick = () => {
          const image = imageLightbox.querySelector('.fxp-msg-lightbox-image');
          image.src = button.dataset.imageUrl;
          image.alt = button.dataset.imageName || 'Chat image';
          imageLightbox.querySelector('.fxp-msg-lightbox-name').textContent = button.dataset.imageName || '';
          imageLightbox.hidden = false;
        };
      });
      body.querySelectorAll('.fxp-msg-react-toggle').forEach((button) => {
        button.onclick = (event) => {
          event.stopPropagation();
          const control = button.closest('.fxp-msg-react-control');
          body.querySelectorAll('.fxp-msg-react-control.open').forEach((item) => { if (item !== control) item.classList.remove('open'); });
          control.classList.toggle('open');
        };
      });
      body.scrollTop = body.scrollHeight;
      refreshNotifications();
    } catch (error) {
      body.innerHTML = `<div class="fxp-msg-empty">${esc(error.message)}</div>`;
    }
  }

  function wireComposer(id) {
    compose.innerHTML = `
      <div class="fxp-msg-file" hidden><span class="fxp-msg-file-name"></span><button type="button" title="Remove attachment">×</button></div>
      <form class="fxp-msg-form">
        <button class="fxp-msg-attach" type="button" title="Attach a file" aria-label="Attach a file">📎</button>
        <input class="fxp-msg-file-input" type="file" hidden>
        <div class="fxp-msg-emoji-wrap"><button class="fxp-msg-emoji-toggle" type="button" title="Add emoji" aria-label="Add emoji">☺</button><div class="fxp-msg-emoji-menu">${['😀','😂','❤️','👍','😭','🔥','⚽','🎉'].map((emoji) => `<button class="fxp-msg-emoji-option" type="button" data-insert-emoji="${emoji}">${emoji}</button>`).join('')}</div></div>
        <input class="fxp-msg-text" type="text" maxlength="2000" placeholder="Type a message or paste a picture…">
        <button class="fxp-msg-send" type="submit">Send</button>
      </form>`;
    const form = compose.querySelector("form");
    const input = compose.querySelector(".fxp-msg-text");
    const fileInput = compose.querySelector(".fxp-msg-file-input");
    const filePanel = compose.querySelector(".fxp-msg-file");
    const fileName = compose.querySelector(".fxp-msg-file-name");
    const emojiWrap = compose.querySelector(".fxp-msg-emoji-wrap");
    let pendingFile = null;

    const setFile = (file) => {
      if (!file) return;
      if (file.size > MAX_FILE_SIZE) { window.alert("Attachments must be 5 MB or smaller."); return; }
      pendingFile = file;
      fileName.textContent = `${file.name || "Pasted image"} (${Math.max(1, Math.ceil(file.size / 1024))} KB)`;
      filePanel.hidden = false;
    };
    const clearFile = () => { pendingFile = null; fileInput.value = ""; filePanel.hidden = true; fileName.textContent = ""; };
    compose.querySelector(".fxp-msg-attach").onclick = () => fileInput.click();
    compose.querySelector(".fxp-msg-file button").onclick = clearFile;
    compose.querySelector(".fxp-msg-emoji-toggle").onclick = () => emojiWrap.classList.toggle("open");
    compose.querySelectorAll("[data-insert-emoji]").forEach((button) => {
      button.onclick = () => {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        input.value = input.value.slice(0, start) + button.dataset.insertEmoji + input.value.slice(end);
        input.setSelectionRange(start + button.dataset.insertEmoji.length, start + button.dataset.insertEmoji.length);
        emojiWrap.classList.remove("open");
        input.focus();
      };
    });
    fileInput.onchange = () => setFile(fileInput.files?.[0]);
    input.addEventListener("paste", (event) => {
      const image = [...(event.clipboardData?.items || [])]
        .find((item) => item.kind === "file" && item.type.startsWith("image/"));
      if (!image) return;
      const file = image.getAsFile();
      if (file) {
        event.preventDefault();
        setFile(new File([file], `pasted-image-${Date.now()}.${(file.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: file.type }));
      }
    });
    form.onsubmit = async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text && !pendingFile) return;
      input.disabled = true;
      form.querySelector(".fxp-msg-send").disabled = true;
      try {
        if (pendingFile) {
          const payload = new FormData();
          payload.set("body", text);
          payload.set("file", pendingFile, pendingFile.name);
          await api(`/dm/${encodeURIComponent(id)}`, { method: "POST", body: payload });
        } else {
          await api(`/dm/${encodeURIComponent(id)}`, { method: "POST", body: { body: text } });
        }
        input.value = "";
        clearFile();
        await loadMessages();
      } catch (error) {
        window.alert(error.message || "The message could not be sent.");
      } finally {
        input.disabled = false;
        form.querySelector(".fxp-msg-send").disabled = false;
        input.focus();
      }
    };
  }

  async function showConversation(id, name, online = false) {
    stop();
    closeMenu();
    api(`/circles/${encodeURIComponent(id)}`, { method: "POST", keepalive: true }).catch(() => {});
    panel.hidden = false;
    minimizedConversations.delete(String(id));
    renderConversationDock();
    incomingDock.classList.add("panel-open");
    if (launcher?.classList.contains("floating")) launcher.hidden = true;
    minimized = false;
    panel.classList.remove("min");
    selected = { id, name, online };
    messagesInitialized = false;
    knownMessageIds = new Set();
    title.innerHTML = `<span class="fxp-msg-presence ${online ? "online" : ""}" title="${online ? "Online" : "Offline"}" aria-label="${online ? "Online" : "Offline"}"></span><strong>${esc(name)}</strong>`;
    wireComposer(id);
    await loadMessages();
    timer = setInterval(loadMessages, 3000);
  }

  function findStatusPlacement() {
    const status = document.querySelector(
      ".topbar [data-global-attendance], .topbar .global-attendance-status"
    );
    if (status?.parentElement) return { host: status.parentElement, before: status };

    const hubStatus = document.querySelector(".hub-actions .attendance-panel");
    if (hubStatus?.parentElement) return { host: hubStatus.parentElement, before: hubStatus };

    return null;
  }

  function ensureStatusPlacement() {
    if (launcher) launcher.remove();
    launcher = null;
    trigger = null;
    menu = null;
    if (!notificationTimer) {
      refreshNotifications();
      notificationTimer = setInterval(refreshNotifications, 3000);
    }
    return true;
  }

  document.addEventListener("fxp:open-staff-chat", (event) => {
    const detail = event.detail || {};
    if (!detail.id) return;
    showConversation(String(detail.id), String(detail.name || "Staff"), Boolean(detail.online));
  });

  function createLauncher() {
    if (launcher) return;
      launcher = document.createElement("span");
      trigger = document.createElement("button");
      trigger.className = "fxp-msg-top";
      trigger.title = "Messages";
      trigger.setAttribute("aria-label", "Open staff messages");
      trigger.setAttribute("aria-expanded", "false");
      trigger.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 6h10v2H7Zm0 4h7v2H7Z"/></svg><span class="fxp-msg-unread" hidden></span>';
      menu = document.createElement("div");
      menu.className = "fxp-msg-menu";
      menu.hidden = true;
      launcher.append(trigger, menu);
      trigger.onclick = (event) => { event.stopPropagation(); openMenu(); };
      menu.onclick = (event) => event.stopPropagation();
      refreshNotifications();
      if (!notificationTimer) notificationTimer = setInterval(refreshNotifications, 3000);
  }

  document.addEventListener("click", closeMenu);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeMenu(); closeLightbox(); } });
  window.addEventListener("focus", refreshNotifications);
  document.addEventListener("visibilitychange", refreshNotifications);
  function conversationCircleIds() {
    const ids = new Set(minimizedConversations.keys());
    if (selected?.id) ids.add(String(selected.id));
    latestDirectoryUsers
      .filter((user) => Number(user.pinned_chat) || Number(user.unread_count || 0) > 0)
      .forEach((user) => ids.add(String(user.id)));
    transferredCircleIds.forEach((id) => ids.add(id));
    return ids;
  }
  function persistConversationCircles() {
    const ids = conversationCircleIds();
    return Promise.allSettled(Array.from(ids, (id) =>
      fetch(`${base}/circles/${encodeURIComponent(id)}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
        keepalive: true
      })
    ));
  }
  window.addEventListener("pagehide", persistConversationCircles);
  window.addEventListener("beforeunload", persistConversationCircles);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") persistConversationCircles();
  });
  let workspaceNavigationPending = false;
  document.addEventListener("click", async (event) => {
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || workspaceNavigationPending) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (link.target && link.target.toLowerCase() !== "_self") return;
    const destination = new URL(link.href, location.href);
    const isWorkspaceRoute = destination.pathname === "/"
      || destination.pathname.startsWith("/open/")
      || destination.pathname.startsWith("/team/");
    if (destination.origin !== location.origin || !isWorkspaceRoute) return;
    const circleIds = Array.from(conversationCircleIds());
    if (!circleIds.length) return;
    event.preventDefault();
    workspaceNavigationPending = true;
    destination.searchParams.set("chat_circles", circleIds.join(","));
    await Promise.race([
      persistConversationCircles(),
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
    location.assign(destination.href);
  }, true);
  ensureStatusPlacement();
  const observer = new MutationObserver(ensureStatusPlacement);
  observer.observe(document.body, { childList: true, subtree: true });
})();
