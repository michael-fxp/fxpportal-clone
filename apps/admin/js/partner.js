import { loadData } from "./data-store.js?v=8";
import { requireRole, wireShell, getSession, escapeHtml, linkOrDash, badge, matchesSearch, wireSearch } from "./common.js?v=4";

await requireRole("partner");
wireShell();

const session = getSession();
const table = document.querySelector("#partnerPlayerTable");
let region = "all";
let searchTerm = "";

function partnerCvUrl(player) {
  const fileKey = player?.finalCvFileKey || player?.ownCvFileKey || "";
  return player?.cvUrl || (fileKey ? `/partner/api/files/${encodeURIComponent(fileKey)}` : "");
}

function partnerVideoUrl(player) {
  return player?.videoUrl || player?.ownVideoUrl || player?.sourceVideoUrl || "";
}

function isPausedPlayer(player) {
  return Boolean(player?.programPaused) || String(player?.playerStatus || "").trim().toLowerCase() === "pause";
}

function render() {
  const partner = session.partnerName || "Cedric";
  const players = loadData().players.filter((player) =>
    !isPausedPlayer(player) &&
    Array.isArray(player.partners) && player.partners.includes(partner) &&
    (region === "all" || player.passportRegion === region) &&
    matchesSearch([
      player.name,
      player.passportRegion,
      player.passportCountry,
      player.visa,
      player.positions,
      player.availability
    ], searchTerm)
  );

  table.innerHTML = players.length ? players.map((player) => `
    <tr>
      <td><a href="player-profile.html?id=${encodeURIComponent(player.id)}"><strong>${escapeHtml(player.name)}</strong></a></td>
      <td>${escapeHtml(player.passportRegion)}</td>
      <td>${escapeHtml(player.passportCountry)}</td>
      <td>${escapeHtml(player.visa)}</td>
      <td>${escapeHtml(player.positions.join(", "))}</td>
      <td>${linkOrDash(partnerCvUrl(player), "View CV")}</td>
      <td>${linkOrDash(partnerVideoUrl(player), "View video")}</td>
      <td>${linkOrDash(player.tmUrl, "View TM")}</td>
      <td>${badge(player.availability)}</td>
    </tr>
  `).join("") : '<tr><td colspan="9">No matching approved players assigned to this partner.</td></tr>';
}

document.querySelectorAll("[data-region]").forEach((button) => {
  button.addEventListener("click", () => {
    region = button.dataset.region;
    document.querySelectorAll("[data-region]").forEach((item) => item.classList.toggle("active", item === button));
    render();
  });
});

wireSearch({
  inputId: "partnerPlayerSearch",
  buttonId: "partnerPlayerSearchButton",
  clearId: "partnerPlayerSearchClear",
  onSearch: (value) => {
    searchTerm = value;
    render();
  }
});

render();
