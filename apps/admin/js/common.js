import { CONFIG } from "./config.js";

const HUB_URL = "https://futxperform-hub.futxperform.workers.dev/";
const HUB_RETURN_EMAILS = new Set([
  "aydeloreabaquitafxp@gmail.com",
  "futxperform@gmail.com",
  "fxpnicoleholandes@gmail.com",
  "jaysonalcaydefxp@gmail.com",
  "reynoldfxp@gmail.com"
]);

export function escapeHtml(value = "") {
  const el = document.createElement("div");
  el.textContent = String(value);
  return el.innerHTML;
}
export function linkOrDash(url, label) {
  if (!url || url === "#") return `<span class="muted">Not available</span>`;
  return `<a class="text-link" href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(label)}</a>`;
}
export function badge(value = "") {
  const slug = String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `<span class="status status-${slug}">${escapeHtml(value || "Not set")}</span>`;
}
export function getSession() {
  try { return JSON.parse(sessionStorage.getItem("fxp_session") || "null"); } catch { return null; }
}

export async function requireRole(role) {
  const endpoints = {
    player: "/api/player/bootstrap",
    team: "/team/api/bootstrap",
    partner: "/partner/api/bootstrap"
  };
  const endpoint = endpoints[role];
  if (!endpoint) return null;

  try {
    const response = await fetch(endpoint, { credentials: "same-origin", headers: { Accept: "application/json" } });
    const result = await response.json();
    if (!response.ok || !result.success || result.session?.role !== role) {
      const error = new Error(result.error || "Authentication required.");
      error.status = response.status;
      throw error;
    }

    sessionStorage.setItem("fxp_session", JSON.stringify(result.session));
    const { hydrateData } = await import("./data-store.js");
    hydrateData(result.data || {});
    return result;
  } catch (error) {
    console.warn("Portal authentication check failed:", error?.message || error);
    sessionStorage.removeItem("fxp_session");
    localStorage.removeItem("fxp_portal_cache_v1");
    if (role === "team" && error.status !== 401 && error.status !== 403) {
      const notice = document.createElement("div");
      notice.className = "notice";
      notice.setAttribute("role", "alert");
      notice.textContent = `Player Management could not load: ${error.message}. Please refresh this page to try again.`;
      document.body.prepend(notice);
    } else {
      window.location.replace(role === "team" ? HUB_URL : pathToRoot() + "login.html");
    }
    await new Promise(() => {});
    return null;
  }
}

export async function logout() {
  const session = getSession();

  sessionStorage.removeItem(
    "fxp_session"
  );

  localStorage.removeItem(
    "fxp_portal_cache_v1"
  );

  /*
   * This endpoint clears the secure Player Management
   * session cookie for players, partners and Hub staff.
   */
  try {
    await fetch(
      "/api/auth/player/logout",
      {
        method: "POST",
        credentials: "same-origin"
      }
    );
  } catch {
    // Continue to the destination even if logout
    // cleanup encounters a temporary network error.
  }

  if (session?.role === "team") {
    window.location.href =
      "https://futxperform-hub.futxperform.workers.dev/";
    return;
  }

  window.location.href = "/login.html";
}


function getCachedPlayerForSession(session) {
  if (session?.role !== "player") return null;
  try {
    const data = JSON.parse(localStorage.getItem("fxp_portal_cache_v1") || "null");
    const players = [
      ...(Array.isArray(data?.players) ? data.players : []),
      ...(Array.isArray(data?.completedPlayers) ? data.completedPlayers : [])
    ];
    const email = String(session.email || "").trim().toLowerCase();
    if (email) {
      return players.find((player) => String(player?.email || "").trim().toLowerCase() === email) || null;
    }
    return players[0] || null;
  } catch {
    return null;
  }
}

function hasCompletedOnboarding(player) {
  const shortlistStatus = String(player?.shortlistStatus || "").trim().toLowerCase();
  return Boolean(player?.shortlistApproved || player?.shortlistComplete || shortlistStatus === "approved");
}

function wirePlayerCompletedOnboardingNavigation(session) {
  if (session?.role !== "player") return false;
  const player = getCachedPlayerForSession(session);
  if (!hasCompletedOnboarding(player)) return false;

  const nav = document.querySelector(".sidebar .nav");
  const dashboardLink = nav?.querySelector('a[href$="dashboard.html"]');
  const opportunitiesLink = nav?.querySelector('a[href$="opportunities.html"]');
  const onDashboard = /\/player\/dashboard\.html$/.test(window.location.pathname);
  const onOpportunities = /\/player\/opportunities\.html$/.test(window.location.pathname);

  if (dashboardLink) {
    dashboardLink.href = "opportunities.html";
    dashboardLink.textContent = "Available Opportunities";
    dashboardLink.classList.toggle("active", onOpportunities);
    if (onOpportunities) dashboardLink.setAttribute("aria-current", "page");
    else dashboardLink.removeAttribute("aria-current");
  }

  if (opportunitiesLink && opportunitiesLink !== dashboardLink) opportunitiesLink.remove();

  if (onDashboard) {
    window.location.replace("opportunities.html");
    return true;
  }
  return false;
}

export function pathToRoot() {
  return window.location.pathname.includes("/team/") || window.location.pathname.includes("/player/") || window.location.pathname.includes("/partner/") ? "../" : "";
}

let teamNotificationPollTimer = null;
let teamNotificationDocumentHandlerBound = false;

function notificationRelativeTime(value) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `${days}d ago`;
  return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function closeTeamNotificationMenus(center) {
  center?.querySelectorAll("[data-notification-menu-toggle]").forEach((button) => {
    button.setAttribute("aria-expanded", "false");
  });
  const menu = document.querySelector("[data-team-notification-floating-menu]");
  if (menu) {
    menu.hidden = true;
    menu.removeAttribute("data-notification-id");
  }
}

function positionTeamNotificationMenu(menu, toggle) {
  if (!menu || !toggle) return;
  const rect = toggle.getBoundingClientRect();
  const gap = 6;
  const viewportPadding = 8;
  const menuWidth = Math.max(176, menu.offsetWidth || 176);
  const menuHeight = Math.max(122, menu.offsetHeight || 122);

  let left = rect.right - menuWidth;
  left = Math.max(viewportPadding, Math.min(left, window.innerWidth - menuWidth - viewportPadding));

  let top = rect.bottom + gap;
  if (top + menuHeight > window.innerHeight - viewportPadding) {
    top = Math.max(viewportPadding, rect.top - menuHeight - gap);
  }

  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function renderTeamNotifications(center, payload) {
  const badge = center.querySelector("[data-notification-badge]");
  const list = center.querySelector("[data-notification-list]");
  const empty = center.querySelector("[data-notification-empty]");
  const markAll = center.querySelector("[data-notification-mark-all]");
  const notifications = Array.isArray(payload?.notifications) ? payload.notifications : [];
  const unreadCount = Number(payload?.unreadCount || 0);

  if (badge) {
    badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    badge.hidden = unreadCount <= 0;
  }
  if (markAll) markAll.disabled = unreadCount <= 0;
  if (empty) empty.hidden = notifications.length > 0;
  if (!list) return;

  list.innerHTML = notifications.map((item) => `
    <div class="team-notification-item ${item.unread ? "is-unread" : ""}" data-notification-id="${escapeHtml(item.id || "")}">
      <a class="team-notification-main" href="${escapeHtml(item.href || "/team/dashboard.html")}" data-notification-link>
        <span class="team-notification-dot" aria-hidden="true"></span>
        <span class="team-notification-copy">
          <strong>${escapeHtml(item.message || "Player Management was updated.")}</strong>
          <small>${escapeHtml(notificationRelativeTime(item.createdAt))}</small>
        </span>
      </a>
      <div class="team-notification-actions">
        <button class="team-notification-menu-toggle" type="button" data-notification-menu-toggle aria-label="Notification options" aria-haspopup="menu" aria-expanded="false">⋯</button>
      </div>
    </div>
  `).join("");
}

async function setTeamNotificationState(ids = [], action = "read", all = false) {
  const endpoint = action === "read" && all
    ? "/team/api/notifications/read"
    : "/team/api/notifications/state";
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(all ? { all: true } : { ids, action })
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function refreshTeamNotifications(center) {
  try {
    const response = await fetch("/team/api/notifications", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.success) throw new Error(payload.error || "Notifications unavailable.");
    renderTeamNotifications(center, payload);
    center.dataset.loaded = "true";
  } catch (error) {
    console.warn("Unable to load staff notifications:", error?.message || error);
  }
}

function wireTeamNotifications(session) {
  if (session?.role !== "team") return;
  const topbar = document.querySelector(".topbar");
  if (!topbar) return;

  let center = document.querySelector("[data-team-notification-center]");
  if (!center) {
    center = document.createElement("div");
    center.className = "team-notification-center";
    center.dataset.teamNotificationCenter = "";
    center.innerHTML = `
      <button class="team-notification-bell" type="button" data-notification-toggle aria-label="Notifications" aria-haspopup="true" aria-expanded="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
        <span class="team-notification-badge" data-notification-badge hidden>0</span>
      </button>
      <section class="team-notification-panel" data-notification-panel hidden aria-label="Staff notifications">
        <div class="team-notification-head">
          <div><strong>Notifications</strong><small>Player Management updates</small></div>
          <button type="button" class="team-notification-mark-all" data-notification-mark-all>Mark all as read</button>
        </div>
        <div class="team-notification-list" data-notification-list></div>
        <p class="team-notification-empty" data-notification-empty>No notifications yet.</p>
      </section>
    `;
    topbar.appendChild(center);
  }

  let floatingMenu = document.querySelector("[data-team-notification-floating-menu]");
  if (!floatingMenu) {
    floatingMenu = document.createElement("div");
    floatingMenu.className = "team-notification-floating-menu";
    floatingMenu.dataset.teamNotificationFloatingMenu = "";
    floatingMenu.setAttribute("role", "menu");
    floatingMenu.hidden = true;
    floatingMenu.innerHTML = `
      <button type="button" role="menuitem" data-notification-action="unread">Mark as unread</button>
      <button type="button" role="menuitem" data-notification-action="read">Mark as read</button>
      <button type="button" role="menuitem" class="is-danger" data-notification-action="delete">Delete notification</button>
    `;
    document.body.appendChild(floatingMenu);
  }

  const toggle = center.querySelector("[data-notification-toggle]");
  const panel = center.querySelector("[data-notification-panel]");
  toggle?.addEventListener("click", () => {
    const opening = panel.hidden;
    panel.hidden = !opening;
    toggle.setAttribute("aria-expanded", opening ? "true" : "false");
    if (opening) void refreshTeamNotifications(center);
  });

  center.querySelector("[data-notification-mark-all]")?.addEventListener("click", async () => {
    closeTeamNotificationMenus(center);
    if (await setTeamNotificationState([], "read", true)) await refreshTeamNotifications(center);
  });

  center.querySelector("[data-notification-list]")?.addEventListener("click", async (event) => {
    const item = event.target.closest("[data-notification-id]");
    if (!item) return;
    const id = String(item.dataset.notificationId || "");

    const menuToggle = event.target.closest("[data-notification-menu-toggle]");
    if (menuToggle) {
      event.preventDefault();
      event.stopPropagation();
      if (!floatingMenu) return;

      const wasOpenForThisItem = !floatingMenu.hidden
        && floatingMenu.dataset.notificationId === id;
      closeTeamNotificationMenus(center);
      if (wasOpenForThisItem) return;

      floatingMenu.dataset.notificationId = id;
      floatingMenu.hidden = false;
      menuToggle.setAttribute("aria-expanded", "true");
      positionTeamNotificationMenu(floatingMenu, menuToggle);
      return;
    }

    const link = event.target.closest("[data-notification-link]");
    if (!link) return;
    closeTeamNotificationMenus(center);
    if (id) void setTeamNotificationState([id], "read", false);
  });

  floatingMenu?.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const actionButton = event.target.closest("[data-notification-action]");
    if (!actionButton) return;

    const id = String(floatingMenu.dataset.notificationId || "");
    const action = String(actionButton.dataset.notificationAction || "");
    if (!id || !["read", "unread", "delete"].includes(action)) return;

    actionButton.disabled = true;
    if (await setTeamNotificationState([id], action, false)) {
      closeTeamNotificationMenus(center);
      await refreshTeamNotifications(center);
    } else {
      actionButton.disabled = false;
    }
  });

  center.querySelector("[data-notification-list]")?.addEventListener("scroll", () => {
    closeTeamNotificationMenus(center);
  }, { passive: true });

  if (!teamNotificationDocumentHandlerBound) {
    teamNotificationDocumentHandlerBound = true;
    document.addEventListener("click", (event) => {
      document.querySelectorAll("[data-team-notification-center]").forEach((node) => {
        if (node.contains(event.target)) {
          if (!event.target.closest("[data-notification-menu-toggle]")) {
            closeTeamNotificationMenus(node);
          }
          return;
        }
        closeTeamNotificationMenus(node);
        const dropdown = node.querySelector("[data-notification-panel]");
        const button = node.querySelector("[data-notification-toggle]");
        if (dropdown) dropdown.hidden = true;
        button?.setAttribute("aria-expanded", "false");
      });
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      document.querySelectorAll("[data-team-notification-center]").forEach((node) => closeTeamNotificationMenus(node));
      document.querySelectorAll("[data-notification-panel]").forEach((node) => { node.hidden = true; });
      document.querySelectorAll("[data-notification-toggle]").forEach((node) => node.setAttribute("aria-expanded", "false"));
    });
    window.addEventListener("resize", () => {
      document.querySelectorAll("[data-team-notification-center]").forEach((node) => closeTeamNotificationMenus(node));
    }, { passive: true });
  }

  void refreshTeamNotifications(center);
  if (teamNotificationPollTimer) window.clearInterval(teamNotificationPollTimer);
  teamNotificationPollTimer = window.setInterval(() => {
    if (document.visibilityState === "visible") void refreshTeamNotifications(center);
  }, 15000);
}

export function wireShell() {
  document.querySelectorAll("[data-logout]").forEach((button) => button.addEventListener("click", logout));
  const emailTarget = document.querySelector("[data-session-email]");
  const session = getSession();
  if (emailTarget && session) emailTarget.textContent = session.email;

  const incomingAttendance = new URLSearchParams(window.location.search).get("attendance");
  if (incomingAttendance) sessionStorage.setItem("fxp_attendance_status", incomingAttendance.toUpperCase());
  const attendance = sessionStorage.getItem("fxp_attendance_status") || "OUT";
  const topbar = document.querySelector(".topbar");
  if (topbar && !topbar.querySelector("[data-global-attendance]")) {
    const indicator = document.createElement("span");
    indicator.className = "global-attendance-status";
    indicator.dataset.globalAttendance = "";
    indicator.innerHTML = `<strong>${escapeHtml(attendance)}</strong>`;
    topbar.appendChild(indicator);
  }

  wirePlayerCompletedOnboardingNavigation(session);

  const email = String(session?.email || "").trim().toLowerCase();
  const actions = document.querySelector(".top-actions");
  if (session?.role === "team" && HUB_RETURN_EMAILS.has(email) && actions && !actions.querySelector("[data-back-to-hub]")) {
    const link = document.createElement("a");
    link.href = HUB_URL;
    link.className = "btn btn-small back-to-hub-button";
    link.dataset.backToHub = "";
    link.textContent = "Back to Hub";
    actions.insertBefore(link, actions.querySelector("[data-logout]"));
  }

  wireTeamNotifications(session);
}
export function shortlistUrl() { return CONFIG.shortlistUrl; }

export function normalizeSearch(value = "") {
  return String(value).trim().toLowerCase();
}

export function matchesSearch(values, term) {
  const query = normalizeSearch(term);
  if (!query) return true;
  return values.some((value) => normalizeSearch(Array.isArray(value) ? value.join(" ") : value).includes(query));
}

export function wireSearch({ inputId, buttonId, clearId, onSearch }) {
  const input = document.getElementById(inputId);
  const button = document.getElementById(buttonId);
  const clear = document.getElementById(clearId);
  if (!input || !button || !clear) return;

  const run = () => onSearch(input.value.trim());
  button.addEventListener("click", run);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      run();
    }
  });
  input.addEventListener("input", () => {
    if (!input.value) onSearch("");
  });
  clear.addEventListener("click", () => {
    input.value = "";
    input.focus();
    onSearch("");
  });
}

// Shared Affiliate directory and direct-message history across workspaces.
if (location.pathname.startsWith('/team/')) {
  window.FXP_SHARED_CHAT_BASE = '/team/api/shared-chat';
  if (!document.querySelector('script[data-fxp-shared-messenger]')) {
    const messenger = document.createElement('script');
    messenger.src = '/shared-messenger.js?v=32';
    messenger.dataset.fxpSharedMessenger = '';
    document.head.append(messenger);
  }
}
