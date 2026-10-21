import { loadData, getSixthWeekEligibility } from "./data-store.js?v=7";
import { requireRole, wireShell } from "./common.js?v=4";

// Give immediate feedback if the GHL-backed bootstrap is slow. Authentication
// and data hydration must still complete before private player data is rendered.
const bootNotice = document.querySelector("#sixthWeekMessage");
const bootTimer = setTimeout(() => {
  if (bootNotice) bootNotice.textContent = "Still connecting to the player database. If this continues, refresh the page or check the team API.";
}, 8000);
await requireRole("team");
clearTimeout(bootTimer);
if (bootNotice) bootNotice.textContent = "";
wireShell();

const rows = document.querySelector("#sixthWeekRows");
const count = document.querySelector("#sixthWeekCount");
const search = document.querySelector("#sixthWeekSearch");
const message = document.querySelector("#sixthWeekMessage");
const pending = new Set();
const startOfSeptember = "2026-09-01";
// Include calls from September 1 up to the viewer's current local date.
function todayLocalDate() {
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const d = String(today.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dateOnly(value) {
  if (!value) return "";
  const input = String(value).trim();
  const iso = /^\d{4}-\d{2}-\d{2}/.test(input) ? input.slice(0, 10) : "";
  if (iso) {
    const date = new Date(`${iso}T12:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : "";
  }
  const parsed = new Date(input);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

function formatDate(value) {
  const iso = dateOnly(value);
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
  }).format(new Date(`${iso}T12:00:00Z`));
}

function scheduledDate(player) {
  // A booked call overrides the projected date. The portal considers week six
  // eligible 35 active days after the program begins (including pause days).
  if (player.sixthWeekCallScheduledAt) return dateOnly(player.sixthWeekCallScheduledAt);
  const estimated = getSixthWeekEligibility(player).estimatedEligibleDate;
  return estimated ? dateOnly(estimated.toISOString()) : "";
}

function eligiblePlayers() {
  const data = loadData();
  const byId = new Map();
  for (const player of [...(data.players || []), ...(data.completedPlayers || [])]) {
    if (!player?.id || !player.sixthWeekShortlistTagged || !player.ghlProgramStartDate || player.sixthWeekCallCompletedAt) continue;
    const date = scheduledDate(player);
    if (!date || date < startOfSeptember || date > todayLocalDate()) continue;
    byId.set(player.id, { player, date });
  }
  return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || String(a.player.name).localeCompare(String(b.player.name)));
}

function render() {
  try {
    const all = eligiblePlayers();
    const term = search.value.trim().toLowerCase();
    const filtered = all.filter(({ player }) => [player.name, player.email].some((value) => String(value || "").toLowerCase().includes(term)));
    // Build DOM nodes directly so unexpected GHL values never break HTML templating.
    rows.replaceChildren();
    for (const { player, date } of filtered) {
      const tr = document.createElement("tr");
      tr.style.borderTop = "1px solid var(--border, #ddd)";
      const cell = () => {
        const td = document.createElement("td");
        td.style.padding = "12px";
        tr.appendChild(td);
        return td;
      };
      const nameCell = cell();
      const nameLink = document.createElement("a");
      nameLink.href = `player-profile.html?id=${encodeURIComponent(String(player.id || ""))}`;
      nameLink.textContent = String(player.name || "Player");
      nameCell.appendChild(nameLink);
      cell().textContent = formatDate(player.ghlProgramStartDate);
      const dateCell = cell();
      dateCell.textContent = formatDate(date) + " ";
      const detail = document.createElement("small");
      detail.className = "muted";
      detail.textContent = player.sixthWeekCallScheduledAt ? "(booked)" : "(projected)";
      dateCell.appendChild(detail);
      const actionCell = cell();
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-small btn-gold";
      button.dataset.completeCall = String(player.id);
      button.disabled = pending.has(String(player.id));
      button.textContent = "✓ Mark called";
      button.setAttribute("aria-label", `Mark 6th-week call complete for ${String(player.name || "Player")}`);
      actionCell.appendChild(button);
      rows.appendChild(tr);
    }
    if (!filtered.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 4;
      td.style.padding = "20px";
      td.textContent = `No pending calls from September 2026 through today${term ? " matching your search" : ""}.`;
      tr.appendChild(td);
      rows.appendChild(tr);
    }
    count.textContent = `${all.length} pending call${all.length === 1 ? "" : "s"} scheduled from 1 September 2026 through today`;
  } catch (error) {
    console.error("Failed to load 6th-week calls", error);
    count.textContent = "Unable to load calls";
    rows.innerHTML = '<tr><td colspan="4" style="padding:20px">Could not load the player list. Check the browser console or try again.</td></tr>';
    message.textContent = error?.message || "An unexpected error occurred.";
  }
}

rows.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-complete-call]");
  if (!button) return;
  const id = button.getAttribute("data-complete-call");
  if (pending.has(id)) return;
  pending.add(id);
  button.disabled = true;
  message.textContent = "Saving call completion…";
  try {
    const response = await fetch(`/team/api/player/${encodeURIComponent(id)}`, {
      method: "PATCH", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patch: { sixthWeekCallCompletedAt: new Date().toISOString() } })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success === false) throw new Error(result.error || "Unable to save call completion");
    // Update the local cache only after the server confirms persistence.
    const data = loadData();
    for (const player of [...(data.players || []), ...(data.completedPlayers || [])]) {
      if (player.id === id) player.sixthWeekCallCompletedAt = new Date().toISOString();
    }
    const { hydrateData } = await import("./data-store.js?v=7");
    hydrateData(data);
    message.textContent = "Call completed and removed from the pending list.";
  } catch (error) {
    message.textContent = `Could not mark call complete: ${error.message}`;
  } finally {
    pending.delete(id);
    render();
  }
});
search.addEventListener("input", render);
render();
