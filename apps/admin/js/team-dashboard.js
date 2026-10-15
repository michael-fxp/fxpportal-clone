import { loadData, getProgramTimeline } from "./data-store.js";
import { requireRole, wireShell, escapeHtml } from "./common.js?v=4";

await requireRole("team");
wireShell();

const attentionList = document.querySelector("#needsAttentionList");
const attentionCount = document.querySelector("#attentionCount");
const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;
let messageTasks = [];

function setCount(id, count) {
  const target = document.getElementById(id);
  if (target) target.textContent = String(count);
}

function isCompleted(player) {
  return Boolean(player?.programCompleted);
}

function isPaused(player) {
  return Boolean(player?.programPaused) || String(player?.playerStatus || "").trim().toLowerCase() === "pause";
}

function playerGroup(player) {
  // GHL workflow signals are authoritative for these tabs.
  if (isCompleted(player)) return "completed";
  if (isPaused(player)) return "paused";

  // Customer + shortlist_complete(d) belongs under Active.
  if (player?.shortlistComplete) return "active";

  // Onboarding is Pro Pathway without shortlist completion yet.
  if (player?.proPathwayActive) return "onboarding";

  return "active";
}

function ageDays(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? Math.floor((Date.now() - time) / (24 * 60 * 60 * 1000)) : -1;
}

function addAttention(items, title, detail, date, href, kind) {
  const time = new Date(date).getTime();
  if (!Number.isFinite(time) || Date.now() - time < THREE_DAYS) return;
  items.push({ title, detail, date: time, href, kind });
}

function pendingAssetPlayers(data) {
  return data.players.filter((player) => !player.shortlistComplete && !isCompleted(player));
}

function buildAttention(data) {
  const items = [...messageTasks];
  for (const player of pendingAssetPlayers(data)) {
    const profile = `player-profile.html?id=${encodeURIComponent(player.id)}`;
    if (["Submitted", "Revision requested"].includes(player.cvStatus)) {
      addAttention(items, `${player.name || "Player"} · CV review`, player.cvStatus,
        player.cvRevisionRequestedAt || player.cvSubmittedAt, "cv-review.html", "Assets");
    }
    if (["Submitted", "Ready for review", "Revision requested"].includes(player.videoStatus)) {
      addAttention(items, `${player.name || "Player"} · Video review`, player.videoStatus,
        player.videoAssetsSubmittedAt, "video-review.html", "Assets");
    }
    if (player.shortlistStatus === "Submitted" && !player.shortlistApproved) {
      addAttention(items, `${player.name || "Player"} · Shortlist review`, "Awaiting approval",
        player.shortlistSubmittedAt, "shortlist-review.html", "Assets");
    }
    if (player.paymentStatus === "Partially paid") {
      addAttention(items, `${player.name || "Player"} · Payment overdue`, "Partial payment",
        player.paymentDate, profile, "Players");
    }
  }
  for (const player of data.players) {
    if (player?.shortlistComplete || isCompleted(player) || isPaused(player)) continue;
    const endDate = getProgramTimeline(player).effectiveEndDate;
    if (endDate) addAttention(items, `${player.name || "Player"} · Programme expired`, "Review or extend programme",
      endDate, `player-profile.html?id=${encodeURIComponent(player.id)}`, "Players");
  }
  for (const request of data.applications || []) {
    if (!request.adminDecision && request.status !== "In Review") {
      addAttention(items, "New opportunity request", "Awaiting team review", request.requestedAt,
        "opportunities.html#requests", "Opportunities");
    } else if (!request.adminDecision && request.status === "In Review") {
      addAttention(items, "Opportunity in review", "Review has not been completed", request.reviewStartedAt || request.requestedAt,
        "opportunities.html#requests", "Opportunities");
    } else if (request.adminDecision === "profile-submitted" && request.reminderOpen !== false) {
      addAttention(items, "Opportunity awaiting response", "Follow up on submitted profile", request.respondedAt,
        "opportunities.html#requests", "Opportunities");
    }
  }
  return items.sort((a, b) => a.date - b.date);
}

function renderAttention(data) {
  const items = buildAttention(data);
  attentionCount.textContent = `${items.length} task${items.length === 1 ? "" : "s"}`;
  attentionList.innerHTML = items.length ? items.slice(0, 40).map((item) => `
    <a class="dashboard-attention-item" href="${escapeHtml(item.href)}">
      <span class="dashboard-attention-kind">${escapeHtml(item.kind)}</span>
      <span class="dashboard-attention-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></span>
      <span class="dashboard-attention-age">${ageDays(item.date)} days</span>
    </a>
  `).join("") : '<p class="dashboard-empty">No tasks have been pending for 3 days or more.</p>';
}

function render() {
  const data = loadData();
  const players = Array.isArray(data.players) ? data.players : [];
  const applications = Array.isArray(data.applications) ? data.applications : [];
  const groups = { active: 0, paused: 0, completed: 0, onboarding: 0 };
  for (const player of players) groups[playerGroup(player)] += 1;
  setCount("statPlayers", players.length);
  setCount("statActive", groups.active);
  setCount("statPaused", groups.paused);
  setCount("statCompleted", groups.completed);
  setCount("statOnboarding", groups.onboarding);
  const assets = pendingAssetPlayers(data);
  const cvCount = assets.filter((player) => ["Submitted", "Revision requested"].includes(player.cvStatus)).length;
  const videoCount = assets.filter((player) => ["Submitted", "Ready for review", "Revision requested"].includes(player.videoStatus)).length;
  setCount("statCv", cvCount);
  setCount("statVideo", videoCount);
  setCount("statAssets", cvCount + videoCount);
  const newRequests = applications.filter((request) => !request.adminDecision && request.status !== "In Review").length;
  const reviewRequests = applications.filter((request) => !request.adminDecision && request.status === "In Review").length;
  const awaitingRequests = applications.filter((request) => request.adminDecision === "profile-submitted").length;
  setCount("statOpportunityNew", newRequests);
  setCount("statOpportunityReview", reviewRequests);
  setCount("statOpportunityAwaiting", awaitingRequests);
  setCount("statRequests", newRequests + reviewRequests + awaitingRequests);
  const opportunities = Array.isArray(data.opportunities) ? data.opportunities : [];
  setCount("statOpportunities", opportunities.length);
  setCount("statOpportunityPosted", opportunities.filter((item) => !["In Review", "Closed"].includes(item.status)).length);
  setCount("statOpportunityInReview", opportunities.filter((item) => item.status === "In Review").length);
  setCount("statOpportunityClosed", opportunities.filter((item) => item.status === "Closed").length);
  renderAttention(data);
}

async function refreshMessageCounts() {
  try {
    const response = await fetch("/team/api/chat/unread", { credentials: "same-origin", headers: { Accept: "application/json" } });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error("Message counts unavailable");
    const unread = Number(result.total || 0);
    const urgent = Number(result.urgentTotal || 0);
    setCount("statUnreadMessages", unread);
    setCount("statUrgentMessages", urgent);
    setCount("statMessages", unread + urgent);
    messageTasks = [];
    for (const room of result.rooms || []) {
      addAttention(messageTasks, `${room.playerName || "Conversation"} · Unread messages`,
        `${Number(room.unreadCount || 0)} unread`, room.updatedAt, "messages.html", "Messages");
    }
    for (const room of result.priorityRooms || []) {
      if (room.priority !== "urgent") continue;
      addAttention(messageTasks, `${room.playerName || "Conversation"} · Urgent`,
        "Marked urgent", room.updatedAt, "messages.html", "Messages");
    }
    renderAttention(loadData());
  } catch {
    setCount("statUnreadMessages", "—");
    setCount("statUrgentMessages", "—");
    setCount("statMessages", "—");
  }
}

window.addEventListener("storage", render);
render();
refreshMessageCounts();
window.setInterval(refreshMessageCounts, 15000);
