import { loadData } from "./data-store.js?v=8";
import { requireRole, wireShell, getSession, escapeHtml, linkOrDash, badge } from "./common.js?v=4";
await requireRole("partner");
wireShell();
const session = getSession();
const root = document.querySelector("#partnerPlayerProfile");
const id = new URLSearchParams(window.location.search).get("id") || "";
function partnerCvUrl(player) {
  const fileKey = player?.finalCvFileKey || player?.ownCvFileKey || "";
  return player?.cvUrl || (fileKey ? `/partner/api/files/${encodeURIComponent(fileKey)}` : "");
}

function partnerVideoUrl(player) {
  return player?.videoUrl || player?.ownVideoUrl || player?.sourceVideoUrl || "";
}

const player = loadData().players.find((item) =>
  item.id === id &&
  !item.programPaused &&
  String(item.playerStatus || "").trim().toLowerCase() !== "pause" &&
  Array.isArray(item.partners) &&
  item.partners.includes(session.partnerName)
);
if (!player) {
  root.innerHTML = '<p>Player not found or not assigned to your partner account.</p>';
} else {
  const positions = Array.isArray(player.positions) ? player.positions.join(", ") : (player.positions || "—");
  root.innerHTML = `
    <div class="content-head"><div><h2>${escapeHtml(player.name || "Player")}</h2><p>${escapeHtml(player.passportCountry || "—")} · ${escapeHtml(positions)}</p></div>${badge(player.availability || "—")}</div>
    <div class="admin-player-meta-grid">
      <div class="admin-player-meta-item"><small>Email</small><strong>${escapeHtml(player.email || "—")}</strong></div>
      <div class="admin-player-meta-item"><small>Phone</small><strong>${escapeHtml(player.phone || "—")}</strong></div>
      <div class="admin-player-meta-item"><small>Passport region</small><strong>${escapeHtml(player.passportRegion || "—")}</strong></div>
      <div class="admin-player-meta-item"><small>Passport country</small><strong>${escapeHtml(player.passportCountry || "—")}</strong></div>
      <div class="admin-player-meta-item"><small>Visa</small><strong>${escapeHtml(player.visa || "—")}</strong></div>
      <div class="admin-player-meta-item"><small>Position</small><strong>${escapeHtml(positions)}</strong></div>
      <div class="admin-player-meta-item"><small>CV status</small><strong>${escapeHtml(player.cvStatus || "—")}</strong></div>
      <div class="admin-player-meta-item"><small>Video status</small><strong>${escapeHtml(player.videoStatus || "—")}</strong></div>
      <div class="admin-player-meta-item"><small>Shortlist status</small><strong>${escapeHtml(player.shortlistStatus || "—")}</strong></div>
      <div class="admin-player-meta-item"><small>Program status</small><strong>${escapeHtml(player.playerStatus || player.programStatus || "—")}</strong></div>
    </div>
    <div class="toolbar" style="margin-top:1rem"><div>${linkOrDash(partnerCvUrl(player), "View CV")}</div><div>${linkOrDash(partnerVideoUrl(player), "View video")}</div><div>${linkOrDash(player.tmUrl, "View Transfermarkt")}</div></div>`;
}
