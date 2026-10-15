import {
  loadData,
  getPendingBiweeklyOccurrences,
  getNextBiweeklyDueDate,
  recordBiweeklyCheckin,
  toDateOnlyString
} from "./data-store.js?v=9";
import {
  requireRole,
  wireShell,
  getSession,
  escapeHtml,
  badge
} from "./common.js?v=5";

await requireRole("player");
wireShell();

const session = getSession();
const form = document.querySelector("#biweeklyFullForm");
const statusRoot = document.querySelector("#checkinStatus");
const dueBadge = document.querySelector("#checkinDueBadge");
const dueDateInput = document.querySelector("#checkinDueDate");
const playerNameInput = document.querySelector("#checkinPlayerName");
const message = document.querySelector("#checkinFormMessage");

function currentPlayer(data) {
  const email = String(session?.email || "").trim().toLowerCase();
  return [...(data.players || []), ...(data.completedPlayers || [])].find(
    (player) => String(player.email || "").trim().toLowerCase() === email
  ) || data.players?.[0] || null;
}

function formatDate(value) {
  if (!value) return "Not scheduled";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", day: "numeric" }).format(date);
}

function isGoogleDriveUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return false;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === "drive.google.com" || host === "docs.google.com");
  } catch {
    return false;
  }
}

function renderRatingScales() {
  document.querySelectorAll("[data-rating-scale]").forEach((root) => {
    const name = root.dataset.ratingScale;
    root.innerHTML = Array.from({ length: 10 }, (_, index) => {
      const value = index + 1;
      return `
        <label class="checkin-scale-option">
          <span>${value}</span>
          <input type="radio" name="${escapeHtml(name)}" value="${value}" required aria-label="${value} out of 10">
        </label>
      `;
    }).join("");
  });
}

function selectedValue(name) {
  return form?.querySelector(`input[name="${name}"]:checked`)?.value || "";
}

function setConditionalVisibility() {
  const injury = selectedValue("injuryStatus");
  const matches = selectedValue("playedMatches");
  const media = selectedValue("newMedia");
  const support = selectedValue("needsSupport");

  const injuryWrap = document.querySelector("#injuryDetailsWrap");
  const injuryDetails = document.querySelector("#injuryDetails");
  const matchWrap = document.querySelector("#matchSummaryWrap");
  const matchSummary = document.querySelector("#matchSummary");
  const mediaWrap = document.querySelector("#mediaDriveWrap");
  const mediaDriveUrl = document.querySelector("#mediaDriveUrl");
  const supportWrap = document.querySelector("#supportDetailsWrap");
  const supportDetails = document.querySelector("#supportDetails");

  const hasInjury = injury === "Injury / medical issue";
  injuryWrap.hidden = !hasInjury;
  injuryDetails.required = hasInjury;
  if (!hasInjury) injuryDetails.value = "";

  const played = matches === "Yes";
  matchWrap.hidden = !played;
  matchSummary.required = played;
  if (!played) matchSummary.value = "";

  const hasMedia = media === "Yes";
  mediaWrap.hidden = !hasMedia;
  mediaDriveUrl.required = hasMedia;
  if (!hasMedia) mediaDriveUrl.value = "";

  const needsSupport = support === "Yes";
  supportWrap.hidden = !needsSupport;
  supportDetails.required = needsSupport;
  if (!needsSupport) supportDetails.value = "";
}

function render() {
  const data = loadData();
  const player = currentPlayer(data);
  if (!player) {
    form.hidden = true;
    statusRoot.innerHTML = '<div class="notice">Player profile not found.</div>';
    return;
  }

  if (String(player.playerStatus || "").trim().toLowerCase() === "pause") {
    form.hidden = true;
    dueBadge.innerHTML = badge("Paused");
    statusRoot.innerHTML = `
      <section class="card">
        <div class="notice">Your programme is currently paused, so no bi-weekly check-in is required until you are unpaused.</div>
      </section>
    `;
    return;
  }

  const config = data.biweeklyConfig || {};
  if (config.enabled === false) {
    form.hidden = true;
    dueBadge.innerHTML = badge("Disabled");
    statusRoot.innerHTML = '<section class="card"><p class="muted">Bi-weekly check-ins are currently disabled.</p></section>';
    return;
  }

  const pending = getPendingBiweeklyOccurrences(player, config, new Date())
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
  const current = pending[0] || null;
  const nextDue = getNextBiweeklyDueDate(player, config, new Date());

  if (!current) {
    form.hidden = true;
    dueBadge.innerHTML = badge("Up to date");
    statusRoot.innerHTML = `
      <section class="card checkin-complete-card">
        <h2>You're up to date</h2>
        <p>No unanswered bi-weekly check-in is due right now.</p>
        ${nextDue ? `<p class="muted">Next scheduled check-in: ${escapeHtml(formatDate(toDateOnlyString(nextDue)))}</p>` : '<p class="muted">No further check-in is currently scheduled in your programme window.</p>'}
      </section>
    `;
    return;
  }

  const overdue = Boolean(current.checkinState?.overdue);
  const closesOn = current.checkinState?.closeDate
    ? toDateOnlyString(current.checkinState.closeDate)
    : "";

  dueBadge.innerHTML = badge(overdue ? "Overdue" : "Due");
  statusRoot.innerHTML = `
    <div class="notice ${overdue ? "checkin-overdue-notice" : ""}">
      <strong>${overdue ? "Your check-in is overdue." : "Your check-in is ready."}</strong>
      <p>Please complete the check-in scheduled for ${escapeHtml(formatDate(current.dueDate))}.</p>
      ${closesOn ? `<p class="muted">This check-in can be submitted until ${escapeHtml(formatDate(closesOn))}. On that date, the next bi-weekly window opens and this one is recorded as missed if it is still unanswered.</p>` : ""}
    </div>
  `;

  dueDateInput.value = current.dueDate;
  playerNameInput.textContent = player.name || session?.email || "Player";
  form.hidden = false;
  setConditionalVisibility();
}

form?.addEventListener("change", setConditionalVisibility);

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;

  const data = loadData();
  const player = currentPlayer(data);
  const dueDate = String(dueDateInput?.value || "").trim();
  if (!player || !dueDate) {
    message.textContent = "Unable to save this check-in. Please refresh and try again.";
    return;
  }

  const formData = new FormData(form);
  if (formData.get("newMedia") === "Yes" && !isGoogleDriveUrl(formData.get("mediaDriveUrl"))) {
    message.textContent = "Please upload your photos or clips to Google Drive and paste a valid Google Drive link.";
    document.querySelector("#mediaDriveUrl")?.focus();
    return;
  }

  const payload = {
    physicalRating: formData.get("physicalRating"),
    motivationRating: formData.get("motivationRating"),
    injuryStatus: formData.get("injuryStatus"),
    injuryDetails: formData.get("injuryDetails"),
    playedMatches: formData.get("playedMatches"),
    matchSummary: formData.get("matchSummary"),
    positiveUpdates: formData.get("positiveUpdates"),
    newMedia: formData.get("newMedia"),
    mediaDriveUrl: formData.get("mediaDriveUrl"),
    mediaConsent: formData.get("mediaConsent") === "yes",
    needsSupport: formData.get("needsSupport"),
    supportDetails: formData.get("supportDetails"),
    additionalUpdates: formData.get("additionalUpdates"),
    notes: formData.get("additionalUpdates")
  };

  const saved = recordBiweeklyCheckin(player.id, dueDate, payload);
  if (!saved) {
    message.textContent = "This check-in window is no longer available. It may have been recorded as missed because the next bi-weekly window has opened. Please refresh to continue.";
    render();
    return;
  }

  form.reset();
  render();
  statusRoot.insertAdjacentHTML("afterbegin", `
    <div class="notice checkin-success-notice" role="status">
      <strong>Check-in submitted.</strong>
      <p>Thank you for the update. The Futxperform team can now review your response.</p>
    </div>
  `);
});

renderRatingScales();
render();
