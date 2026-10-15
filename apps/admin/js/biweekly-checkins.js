import { loadData } from "./data-store.js?v=7";
import {
  requireRole,
  wireShell,
  escapeHtml,
  badge,
  matchesSearch,
  wireSearch
} from "./common.js?v=4";

await requireRole("team");
wireShell();

const summaryRoot = document.querySelector("#checkinSummary");
const flaggedRoot = document.querySelector("#checkinFlaggedList");
const listRoot = document.querySelector("#checkinAdminList");
const filter = document.querySelector("#checkinFlagFilter");
let searchTerm = "";
let flagFilter = "all";

function formatDateTime(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function safeUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function isInjuryFlag(response) {
  return String(response?.injuryStatus || "").toLowerCase().includes("injury") || Boolean(String(response?.injuryDetails || "").trim());
}

function isSupportFlag(response) {
  return String(response?.needsSupport || "").trim().toLowerCase() === "yes" || Boolean(String(response?.supportDetails || "").trim());
}

function flattenCheckins(data) {
  const players = [...(data.players || []), ...(data.completedPlayers || [])];
  return players.flatMap((player) => (Array.isArray(player.biweeklyResponses) ? player.biweeklyResponses : [])
    .filter((response) => response?.respondedAt)
    .map((response) => ({
      player,
      response,
      injuryFlag: isInjuryFlag(response),
      supportFlag: isSupportFlag(response)
    })))
    .sort((a, b) => String(b.response.respondedAt || "").localeCompare(String(a.response.respondedAt || "")));
}

function summaryCard(label, value, helper = "") {
  return `
    <article class="card checkin-summary-card">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(String(value))}</strong>
      ${helper ? `<small class="muted">${escapeHtml(helper)}</small>` : ""}
    </article>
  `;
}

function responseMarkup(item, compact = false) {
  const { player, response, injuryFlag, supportFlag } = item;
  const mediaUrl = safeUrl(response.mediaDriveUrl);
  const flags = [
    injuryFlag ? badge("Injury / medical") : "",
    supportFlag ? badge("Needs support") : ""
  ].join("");

  if (compact) {
    return `
      <article class="checkin-flag-card">
        <div class="toolbar">
          <div>
            <h3>${escapeHtml(player.name || "Player")}</h3>
            <p class="muted">Submitted ${escapeHtml(formatDateTime(response.respondedAt))}</p>
          </div>
          <div class="checkin-flag-badges">${flags}</div>
        </div>
        ${injuryFlag ? `<p><strong>Injury / medical:</strong> ${escapeHtml(response.injuryDetails || response.injuryStatus || "Reported")}</p>` : ""}
        ${supportFlag ? `<p><strong>Support requested:</strong> ${escapeHtml(response.supportDetails || "Player requested support")}</p>` : ""}
        <div class="workflow-actions">
          <a class="btn btn-gold btn-small" href="player-profile.html?id=${encodeURIComponent(player.id)}">Open Player Profile</a>
        </div>
      </article>
    `;
  }

  return `
    <article class="checkin-admin-item ${injuryFlag || supportFlag ? "has-flag" : ""}">
      <div class="toolbar">
        <div>
          <span class="workflow-eyebrow">${escapeHtml(response.dueDate || "Bi-weekly check-in")}</span>
          <h3>${escapeHtml(player.name || "Player")}</h3>
          <p class="muted">Submitted ${escapeHtml(formatDateTime(response.respondedAt))}</p>
        </div>
        <div class="checkin-flag-badges">${flags || badge("No flags")}</div>
      </div>

      <div class="checkin-response-metrics">
        <div><span>Physical</span><strong>${response.physicalRating ? `${escapeHtml(response.physicalRating)}/10` : "—"}</strong></div>
        <div><span>Motivation</span><strong>${response.motivationRating ? `${escapeHtml(response.motivationRating)}/10` : "—"}</strong></div>
        <div><span>Played matches</span><strong>${escapeHtml(response.playedMatches || "—")}</strong></div>
        <div><span>Media consent</span><strong>${response.mediaConsent ? "Yes" : "No"}</strong></div>
      </div>

      <div class="checkin-response-details">
        ${response.injuryStatus ? `<div><strong>Injury / medical</strong><p>${escapeHtml(response.injuryDetails || response.injuryStatus)}</p></div>` : ""}
        ${response.matchSummary ? `<div><strong>Match update</strong><p>${escapeHtml(response.matchSummary)}</p></div>` : ""}
        ${response.positiveUpdates ? `<div><strong>Wins / achievements</strong><p>${escapeHtml(response.positiveUpdates)}</p></div>` : ""}
        ${response.supportDetails ? `<div><strong>Support needed</strong><p>${escapeHtml(response.supportDetails)}</p></div>` : ""}
        ${response.additionalUpdates ? `<div><strong>Additional update</strong><p>${escapeHtml(response.additionalUpdates)}</p></div>` : ""}
        ${response.notes && !response.additionalUpdates ? `<div><strong>Notes</strong><p>${escapeHtml(response.notes)}</p></div>` : ""}
      </div>

      <div class="workflow-actions">
        ${mediaUrl ? `<a class="btn btn-small" href="${escapeHtml(mediaUrl)}" target="_blank" rel="noopener noreferrer">Open Photos / Clips</a>` : ""}
        <a class="btn btn-gold btn-small" href="player-profile.html?id=${encodeURIComponent(player.id)}">Open Player Profile</a>
      </div>
    </article>
  `;
}

function render() {
  const data = loadData();
  const all = flattenCheckins(data);
  const latestByPlayer = new Map();
  all.forEach((item) => {
    if (!latestByPlayer.has(item.player.id)) latestByPlayer.set(item.player.id, item);
  });
  const latest = [...latestByPlayer.values()];
  const flagged = latest.filter((item) => item.injuryFlag || item.supportFlag);
  const injury = latest.filter((item) => item.injuryFlag);
  const support = latest.filter((item) => item.supportFlag);

  summaryRoot.innerHTML = [
    summaryCard("Total submissions", all.length, "Recorded check-ins"),
    summaryCard("Needs attention", flagged.length, "Players flagged on latest check-in"),
    summaryCard("Injury / medical", injury.length, "Latest player check-ins"),
    summaryCard("Support requested", support.length, "Latest player check-ins")
  ].join("");

  flaggedRoot.innerHTML = flagged.length
    ? flagged.slice(0, 12).map((item) => responseMarkup(item, true)).join("")
    : '<div class="notice">No submitted check-ins currently contain an injury or support flag.</div>';

  const visible = all.filter((item) => {
    const matchesFlag = flagFilter === "all"
      || (flagFilter === "attention" && (item.injuryFlag || item.supportFlag))
      || (flagFilter === "injury" && item.injuryFlag)
      || (flagFilter === "support" && item.supportFlag);
    if (!matchesFlag) return false;
    return matchesSearch([
      item.player.name,
      item.player.email,
      item.response.injuryStatus,
      item.response.injuryDetails,
      item.response.matchSummary,
      item.response.positiveUpdates,
      item.response.supportDetails,
      item.response.additionalUpdates
    ], searchTerm);
  });

  listRoot.innerHTML = visible.length
    ? visible.map((item) => responseMarkup(item)).join("")
    : '<div class="notice">No check-in submissions match this filter.</div>';
}

filter?.addEventListener("change", () => {
  flagFilter = filter.value || "all";
  render();
});

wireSearch({
  inputId: "checkinSearch",
  buttonId: "checkinSearchButton",
  clearId: "checkinSearchClear",
  onSearch(value) {
    searchTerm = String(value || "").trim();
    render();
  }
});

window.addEventListener("storage", render);
render();
