import {
  loadData,
  findPlayer,
  updatePlayer,
  getProgramTimeline,
  getSixthWeekEligibility,
  getBiweeklyOccurrences,
  getBiweeklyOccurrenceState,
  recordBiweeklyResponse,
  pausePlayerProgram,
  resumePlayerProgram,
  toDateOnlyString
} from "./data-store.js?v=9";

import {
  requireRole,
  wireShell,
  escapeHtml,
  badge
} from "./common.js?v=4";

await requireRole("team");
wireShell();

const root = document.querySelector("#adminPlayerProfileRoot");
const title = document.querySelector("#adminPlayerProfileTitle");
const params = new URLSearchParams(window.location.search);
const playerId = params.get("id") || "";
const profileBackButton = document.querySelector("#adminPlayerProfileBack");
const openedFromMessaging = params.get("from") === "messages";
const returnRoomId = params.get("room") || "";
let activeProfileTab = "overview";

if (profileBackButton && openedFromMessaging) {
  const destination = new URL("messages.html", window.location.href);
  destination.searchParams.set("player", playerId);
  if (returnRoomId) destination.searchParams.set("room", returnRoomId);
  profileBackButton.href = destination.toString();
  profileBackButton.textContent = "Back to messaging";
}

const PLAYER_STATUSES = [
  "Active",
  "Pause",
  "Completed - Signed",
  "Completed - Unresponsive",
  "Extended"
];

const PAYMENT_STATUSES = [
  "Not paid",
  "Partially paid",
  "Fully paid"
];

const TERMINAL_OPPORTUNITY_STATUSES = new Set([
  "not qualified",
  "rejected",
  "withdrawn",
  "cancelled",
  "canceled",
  "closed",
  "completed",
  "signed"
]);

function formatPositions(positions) {
  return Array.isArray(positions) && positions.length
    ? positions.join(", ")
    : "—";
}

function parseDateOnly(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toDateOnly(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date, days) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function formatDate(value, fallback = "Not recorded") {
  const date = parseDateOnly(value) || (value ? new Date(value) : null);
  if (!date || Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric"
  }).format(date);
}

function formatDateTime(value, fallback = "Not recorded") {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function standardProgramEnd(player) {
  return getProgramTimeline(player).standardEndDate;
}

function effectiveProgramEnd(player) {
  return getProgramTimeline(player).effectiveEndDate;
}

function adminCvUrl(player) {
  return player?.cvUrl || (player?.ownCvFileKey ? `/team/api/files/${encodeURIComponent(player.ownCvFileKey)}` : "");
}

function adminVideoUrl(player) {
  return player?.videoUrl || player?.ownVideoUrl || player?.sourceVideoUrl || "";
}

function linkAction(url, label) {
  const value = String(url || "").trim();
  const hasLink = Boolean(value && value !== "#");

  if (!hasLink) {
    return `
      <div class="player-link-actions">
        <button class="btn btn-small player-link-button" type="button" disabled>View</button>
        <button class="btn btn-small player-link-button" type="button" disabled>Copy</button>
      </div>
    `;
  }

  return `
    <div class="player-link-actions">
      <a class="btn btn-gold btn-small player-link-button" href="${escapeHtml(value)}" target="_blank" rel="noopener noreferrer">View</a>
      <button class="btn btn-small player-link-button" type="button" data-copy-profile-link="${escapeHtml(value)}" data-copy-label="${escapeHtml(label)}">Copy</button>
    </div>
  `;
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("Copy command failed");
}

function bestVideosMarkup(player) {
  const videos = Array.isArray(player?.bestVideos) ? [...player.bestVideos] : [];
  if (!videos.length) {
    return '<div class="notice">The player has not submitted any supporting videos yet.</div>';
  }

  return `
    <div class="admin-best-video-list">
      ${videos
        .sort((a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")))
        .map((video) => `
          <article class="admin-best-video-item">
            <div>
              <strong>${escapeHtml(video.title || "Supporting video")}</strong>
              ${video.notes ? `<p>${escapeHtml(video.notes)}</p>` : ""}
              ${video.submittedAt ? `<small class="muted">Player submitted ${escapeHtml(formatDateTime(video.submittedAt))}</small>` : ""}
            </div>
            ${linkAction(video.url, video.title || "Supporting video")}
          </article>
        `).join("")}
    </div>
  `;
}

function currentPartnersMarkup(player, partners) {
  const selected = Array.isArray(player.partners) ? player.partners : [];

  if (!partners.length) {
    return '<p class="muted">No partners have been created yet.</p>';
  }

  return `
    <p class="muted">Only Admin can see and change these partner assignments.</p>
    <div class="admin-partner-list">
      ${partners.map((partner) => `
        <label>
          <input
            type="checkbox"
            value="${escapeHtml(partner.name)}"
            data-profile-partner
            ${selected.includes(partner.name) ? "checked" : ""}
          >
          <span>${escapeHtml(partner.name)}</span>
        </label>
      `).join("")}
    </div>
  `;
}

function paymentEditor(player) {
  const current = PAYMENT_STATUSES.includes(player.paymentStatus)
    ? player.paymentStatus
    : "Not paid";
  const date = String(player.paymentDate || "").trim();

  return `
    <div class="admin-player-management-row">
      <strong>Payment Status</strong>
      <label class="management-control-label" for="adminPaymentStatus">Payment status</label>
      <select id="adminPaymentStatus" class="player-admin-select admin-profile-select" data-admin-payment-status>
        ${PAYMENT_STATUSES.map((status) => `
          <option value="${escapeHtml(status)}" ${current === status ? "selected" : ""}>${escapeHtml(status)}</option>
        `).join("")}
      </select>

      <form class="admin-inline-management-form" data-admin-payment-date-form ${current === "Partially paid" ? "" : "hidden"}>
        <label for="adminPaymentDate">Next payment date</label>
        <div class="admin-inline-field-actions">
          <input id="adminPaymentDate" type="date" value="${escapeHtml(date)}">
          <button class="btn btn-small" type="submit">Save date</button>
        </div>
      </form>
    </div>
  `;
}

function pauseHistoryMarkup(player) {
  const history = Array.isArray(player.pauseHistory) ? [...player.pauseHistory].reverse() : [];
  if (!history.length) return '<p class="muted">No previous pauses recorded.</p>';
  return `
    <div class="pause-history-list">
      ${history.map((pause) => `
        <div class="pause-history-item">
          <strong>${escapeHtml(formatDateTime(pause.startedAt, "Unknown start"))} → ${escapeHtml(formatDateTime(pause.resumedAt, "Not resumed"))}</strong>
          <span>${escapeHtml(pause.reason || "No reason recorded")}</span>
        </div>
      `).join("")}
    </div>
  `;
}

function statusEditor(player) {
  const current = PLAYER_STATUSES.includes(player.playerStatus)
    ? player.playerStatus
    : "Active";
  const isCompleted = current === "Completed - Signed" || current === "Completed - Unresponsive";
  const isSigned = current === "Completed - Signed";
  const isPaused = current === "Pause";

  return `
    <div class="admin-player-management-row">
      <strong>Player Status</strong>
      <label class="management-control-label" for="adminPlayerStatus">Status</label>
      <select id="adminPlayerStatus" class="player-admin-select admin-profile-select" data-admin-player-status data-current-status="${escapeHtml(current)}">
        ${PLAYER_STATUSES.map((status) => `
          <option value="${escapeHtml(status)}" ${current === status ? "selected" : ""}>${escapeHtml(status)}</option>
        `).join("")}
      </select>

      <form class="status-details-form admin-pause-editor" data-admin-pause-form ${isPaused ? "" : "hidden"}>
        <div class="field">
          <label for="adminPauseReason">Reason for pause</label>
          <textarea id="adminPauseReason" placeholder="Why is this player's programme paused?" required>${escapeHtml(player.pauseReason || "")}</textarea>
        </div>
        <div class="workflow-actions">
          <button class="btn btn-gold btn-small" type="submit">${isPaused ? "Update pause reason" : "Pause programme"}</button>
          ${isPaused ? '<button class="btn btn-small" type="button" data-resume-program>Resume programme</button>' : ""}
        </div>
        ${isPaused && player.pauseStartedAt ? `<p class="muted">Paused since ${escapeHtml(formatDateTime(player.pauseStartedAt))}. Programme days are frozen until resumed.</p>` : ""}
      </form>

      <form class="status-details-form admin-completion-editor" data-admin-completion-form ${isCompleted ? "" : "hidden"}>
        <div class="form-grid" data-admin-signed-fields ${isSigned ? "" : "hidden"}>
          <div class="field">
            <label for="adminSignedCountry">Country signed</label>
            <input id="adminSignedCountry" type="text" value="${escapeHtml(player.signedCountry || "")}" placeholder="e.g. Portugal" ${isSigned ? "required" : ""}>
          </div>
          <div class="field">
            <label for="adminSignedDivision">Division</label>
            <input id="adminSignedDivision" type="text" value="${escapeHtml(player.signedDivision || "")}" placeholder="e.g. Liga 3 / U23 / First Team" ${isSigned ? "required" : ""}>
          </div>
        </div>

        <div class="field">
          <label for="adminStatusNotes">Notes</label>
          <textarea id="adminStatusNotes" placeholder="Add notes about this completed player...">${escapeHtml(player.statusNotes || "")}</textarea>
        </div>

        <button class="btn btn-gold btn-small" type="submit">Save completed status</button>
      </form>

      <details class="pause-history-details" ${Array.isArray(player.pauseHistory) && player.pauseHistory.length ? "" : ""}>
        <summary>Pause history</summary>
        ${pauseHistoryMarkup(player)}
      </details>
    </div>
  `;
}

function programEditor(player) {
  const startDate = String(player.programStartDate || "").trim();
  const extensionDate = String(player.extensionDate || "").trim();
  const timeline = getProgramTimeline(player);
  const sixthWeek = getSixthWeekEligibility(player);
  const scheduledCall = String(player.sixthWeekCallScheduledAt || "").trim();

  return `
    <div class="admin-player-management-row">
      <strong>Programme timeline</strong>
      <div class="admin-program-summary">
        <div><small>Programme start</small><strong>${escapeHtml(formatDate(startDate))}</strong></div>
        <div><small>Standard 30-day end</small><strong>${escapeHtml(timeline.standardEndDate ? formatDate(toDateOnlyString(timeline.standardEndDate)) : "Not available")}</strong></div>
        <div><small>Extension end date</small><strong>${escapeHtml(extensionDate ? formatDate(extensionDate) : "No extension")}</strong></div>
        <div><small>Paused days</small><strong>${escapeHtml(String(timeline.pausedDays))}</strong></div>
        <div><small>Current programme end</small><strong>${escapeHtml(timeline.effectiveEndDate ? formatDate(toDateOnlyString(timeline.effectiveEndDate)) : "Not available")}</strong></div>
        <div><small>Days remaining</small><strong>${escapeHtml(timeline.daysRemaining === null ? "Not available" : String(Math.max(0, timeline.daysRemaining)))}</strong></div>
        <div><small>Active programme days</small><strong>${escapeHtml(String(timeline.activeDaysElapsed))}</strong></div>
        <div><small>6th-week call</small><strong>${escapeHtml(scheduledCall ? formatDateTime(scheduledCall) : (sixthWeek.eligible ? "Ready to schedule" : "Not due yet"))}</strong></div>
      </div>

      ${timeline.isPaused ? `
        <div class="notice programme-paused-notice">
          <strong>Programme clock paused.</strong>
          The end date automatically moves forward while the player is paused, so their remaining programme days do not decrease.
        </div>
      ` : ""}

      <form class="admin-inline-management-form" data-admin-program-form>
        <div class="form-grid">
          <div class="field">
            <label for="adminProgramStartDate">Programme start date</label>
            <input id="adminProgramStartDate" type="date" value="${escapeHtml(startDate)}">
          </div>
          <div class="field">
            <label for="adminExtensionDate">Extension base end date</label>
            <input id="adminExtensionDate" type="date" value="${escapeHtml(extensionDate)}">
          </div>
        </div>
        <p class="muted">The programme lasts 30 active days. Pause days are automatically added to the end date. An extension date adds extra programme time, and pause days still remain protected.</p>
        <button class="btn btn-small" type="submit">Save programme dates</button>
      </form>
    </div>
  `;
}

function trialEditor(player) {
  const hasTrial = Boolean(player.hadTrial);
  return `
    <div class="admin-player-management-row">
      <strong>Trial notes</strong>
      <form class="admin-trial-form" data-admin-trial-form>
        <label class="trial-checkbox-row">
          <input type="checkbox" data-admin-had-trial ${hasTrial ? "checked" : ""}>
          <span>This player has had a trial</span>
        </label>

        <div data-admin-trial-fields ${hasTrial ? "" : "hidden"}>
          <div class="form-grid">
            <div class="field">
              <label for="adminTrialCountry">Trial country</label>
              <input id="adminTrialCountry" type="text" value="${escapeHtml(player.trialCountry || "")}" placeholder="e.g. Spain">
            </div>
            <div class="field">
              <label for="adminTrialDivision">Trial division</label>
              <input id="adminTrialDivision" type="text" value="${escapeHtml(player.trialDivision || "")}" placeholder="e.g. Segunda Federación / U23">
            </div>
          </div>
          <div class="field">
            <label for="adminTrialNotes">Trial notes</label>
            <textarea id="adminTrialNotes" placeholder="Add any trial outcome or follow-up notes...">${escapeHtml(player.trialNotes || "")}</textarea>
          </div>
        </div>

        <button class="btn btn-small" type="submit">Save trial notes</button>
      </form>
    </div>
  `;
}

function getOpportunityTitle(data, application) {
  const opportunity = (Array.isArray(data.opportunities) ? data.opportunities : [])
    .find((item) => item.id === application.opportunityId);
  return opportunity
    ? `${opportunity.country} · ${opportunity.division}`
    : application.opportunityName || "Opportunity no longer listed";
}

function opportunityIsActive(application) {
  const status = String(application.status || "").trim().toLowerCase();
  if (TERMINAL_OPPORTUNITY_STATUSES.has(status)) return false;
  if (String(application.adminDecision || "").trim() === "not-qualified") return false;
  return true;
}

function opportunityCard(data, application, active = false) {
  const titleText = getOpportunityTitle(data, application);
  const statusText = String(application.status || "").trim()
    || (application.adminDecision ? "Admin reviewed" : "Pending review");

  return `
    <article class="admin-opportunity-history-card ${active ? "active-opportunity" : ""}">
      <div class="toolbar">
        <div>
          <h3>${escapeHtml(titleText)}</h3>
          <p class="muted">Requested ${escapeHtml(formatDateTime(application.requestedAt, "Date not recorded"))}</p>
        </div>
        ${badge(active ? "Active" : statusText)}
      </div>
      <div class="admin-opportunity-history-meta">
        <div><small>Request status</small><strong>${escapeHtml(statusText)}</strong></div>
        <div><small>Earliest travel</small><strong>${escapeHtml(application.earliestTravelDate ? formatDate(application.earliestTravelDate) : "Not provided")}</strong></div>
      </div>
      ${application.visaTravelDetails ? `<p><strong>Visa/travel details:</strong> ${escapeHtml(application.visaTravelDetails)}</p>` : ""}
      ${application.adminMessage ? `<div class="notice"><strong>Admin response</strong><p>${escapeHtml(application.adminMessage)}</p></div>` : ""}
    </article>
  `;
}

function opportunitiesMarkup(data, player) {
  const applications = (Array.isArray(data.applications) ? data.applications : [])
    .filter((application) => application.playerId === player.id)
    .sort((a, b) => String(b.requestedAt || b.id || "").localeCompare(String(a.requestedAt || a.id || "")));

  const active = applications.find(opportunityIsActive) || null;
  const history = applications.filter((application) => application !== active);

  return `
    <section class="card admin-opportunity-profile-section">
      <div class="toolbar">
        <div>
          <h2>Opportunity activity</h2>
          <p class="muted">The current active request is shown first, followed by the player's opportunity history.</p>
        </div>
        <a class="btn btn-small" href="opportunities.html#requests">Open opportunity requests</a>
      </div>

      <div class="admin-opportunity-profile-block">
        <h3>Active opportunity</h3>
        ${active
          ? opportunityCard(data, active, true)
          : '<div class="notice">No active opportunity request for this player.</div>'}
      </div>

      <div class="admin-opportunity-profile-block">
        <h3>Opportunity history</h3>
        <div class="admin-opportunity-history-list">
          ${history.length
            ? history.map((application) => opportunityCard(data, application, false)).join("")
            : '<p class="muted">No previous opportunity requests recorded.</p>'}
        </div>
      </div>
    </section>
  `;
}


function biweeklyResponseDetailsMarkup(response) {
  if (!response) return "";
  const injuryFlag = String(response.injuryStatus || "").toLowerCase().includes("injury") || Boolean(String(response.injuryDetails || "").trim());
  const supportFlag = String(response.needsSupport || "").trim().toLowerCase() === "yes" || Boolean(String(response.supportDetails || "").trim());
  const hasStructured = response.physicalRating || response.motivationRating || response.injuryStatus || response.playedMatches || response.positiveUpdates || response.supportDetails || response.mediaDriveUrl;

  if (!hasStructured) {
    return response.notes ? `<p>${escapeHtml(response.notes)}</p>` : "";
  }

  return `
    <div class="profile-checkin-flags">
      ${injuryFlag ? badge("Injury / medical") : ""}
      ${supportFlag ? badge("Needs support") : ""}
    </div>
    <div class="checkin-response-metrics profile-checkin-metrics">
      <div><span>Physical</span><strong>${response.physicalRating ? `${escapeHtml(response.physicalRating)}/10` : "—"}</strong></div>
      <div><span>Motivation</span><strong>${response.motivationRating ? `${escapeHtml(response.motivationRating)}/10` : "—"}</strong></div>
      <div><span>Played matches</span><strong>${escapeHtml(response.playedMatches || "—")}</strong></div>
      <div><span>Support</span><strong>${escapeHtml(response.needsSupport || "—")}</strong></div>
    </div>
    ${response.injuryDetails ? `<p><strong>Injury / medical:</strong> ${escapeHtml(response.injuryDetails)}</p>` : ""}
    ${response.matchSummary ? `<p><strong>Match update:</strong> ${escapeHtml(response.matchSummary)}</p>` : ""}
    ${response.positiveUpdates ? `<p><strong>Wins / achievements:</strong> ${escapeHtml(response.positiveUpdates)}</p>` : ""}
    ${response.supportDetails ? `<p><strong>Support requested:</strong> ${escapeHtml(response.supportDetails)}</p>` : ""}
    ${response.additionalUpdates ? `<p><strong>Additional update:</strong> ${escapeHtml(response.additionalUpdates)}</p>` : ""}
    ${response.mediaDriveUrl ? `<div class="workflow-actions">${linkAction(response.mediaDriveUrl, "Check-in media")}</div>` : ""}
  `;
}

function biweeklyHistoryMarkup(data, player) {
  const now = new Date();
  const historyThrough = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const config = data.biweeklyConfig || {};
  const occurrences = getBiweeklyOccurrences(player, config, historyThrough)
    .sort((a, b) => String(b.dueDate).localeCompare(String(a.dueDate)));

  return `
    <section class="card admin-biweekly-history-section">
      <div class="toolbar">
        <div>
          <h2>Bi-weekly check-in history</h2>
          <p class="muted">Responses stay on the portal while the player is active. An unanswered check-in becomes Missed / Not fulfilled when the next check-in window opens one day before the following bi-weekly date.</p>
        </div>
      </div>
      <div class="biweekly-history-list">
        ${occurrences.length ? occurrences.map((item) => {
          const response = item.response;
          const state = getBiweeklyOccurrenceState(player, config, item, now);
          const answered = Boolean(response?.respondedAt);
          const missed = !answered && state.missed;
          const statusLabel = answered
            ? "Fulfilled"
            : missed
              ? "Missed / Not fulfilled"
              : state.overdue
                ? "Overdue"
                : state.canSubmit
                  ? "Due"
                  : "Upcoming";
          const detailText = answered
            ? `Answered ${escapeHtml(formatDateTime(response.respondedAt))}`
            : missed
              ? "Submission window closed with no response"
              : state.canSubmit
                ? "Waiting for player response"
                : "Not open yet";

          return `
            <article class="biweekly-history-item ${answered ? "answered" : missed ? "missed" : "missing"}">
              <div>
                <strong>${escapeHtml(formatDate(item.dueDate))}</strong>
                <p class="muted">${detailText}</p>
                ${answered ? biweeklyResponseDetailsMarkup(response) : ""}
              </div>
              <div class="workflow-actions">
                ${badge(statusLabel)}
                ${!answered && state.canSubmit ? `<button class="btn btn-small" type="button" data-mark-biweekly-answered="${escapeHtml(item.dueDate)}">Mark answered</button>` : ""}
              </div>
            </article>
          `;
        }).join("") : '<p class="muted">No bi-weekly check-ins have been scheduled for this player yet.</p>'}
      </div>
    </section>
  `;
}

function recentPlayerActivity(player) {
  const events = [
    [player.cvSubmittedAt, "CV submitted for review"],
    [player.videoAssetsSubmittedAt, "Video highlights submitted"],
    [player.shortlistSubmittedAt, "Shortlist submitted"],
    [player.playerStatusUpdatedAt, `Status changed to ${player.playerStatus || "Active"}`],
    [player.completedAt, "Programme completed"],
    [player.paymentDate, "Payment date recorded"],
    [player.programStartDate, "Programme started"]
  ].filter(([date]) => date && !Number.isNaN(new Date(date).getTime()))
    .sort((a, b) => new Date(b[0]) - new Date(a[0])).slice(0, 6);
  return events.length ? events.map(([date, label]) => `<div class="profile-activity-row"><span class="profile-activity-dot"></span><time>${escapeHtml(formatDate(date))}</time><span>${escapeHtml(label)}</span></div>`).join("")
    : '<p class="muted">No recent activity recorded.</p>';
}

function nextPlayerAction(player) {
  if (["Submitted", "Revision requested"].includes(player.cvStatus)) return { title: "CV awaiting review", detail: "Review the player’s CV and provide feedback.", tab: "assets" };
  if (["Submitted", "Ready for review", "Revision requested"].includes(player.videoStatus)) return { title: "Highlights awaiting review", detail: "Review the video highlights and provide feedback.", tab: "assets" };
  if (player.shortlistStatus === "Submitted" && !player.shortlistApproved) return { title: "Shortlist awaiting approval", detail: "Review the player’s shortlist.", tab: "assets" };
  if (player.paymentStatus === "Partially paid") return { title: "Payment follow-up", detail: "Check the outstanding payment.", tab: "payments" };
  return { title: "No urgent action", detail: "This player has no pending review in the profile.", tab: "management" };
}

function render() {
  if (!root) return;

  const player = findPlayer(playerId);
  const data = loadData();

  if (!player) {
    if (title) title.textContent = "Player not found";
    root.innerHTML = `
      <div class="card">
        <h2>Player not found</h2>
        <p class="muted">This player record is not available.</p>
        <a class="btn btn-gold" href="players.html">Return to Player Portal</a>
      </div>
    `;
    return;
  }

  if (title) title.textContent = player.name || "Player Profile";

  const partnerNames = Array.isArray(player.partners) && player.partners.length
    ? player.partners.join(", ")
    : "Not currently listed to a partner";
  const nextAction = nextPlayerAction(player);
  const initials = String(player.name || "P").trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
  const tabs = ["overview", "assets", "opportunities", "activity", "documents", "payments", "management"];
  const tabButtons = tabs.map((tab) => `<button class="${activeProfileTab === tab ? "active" : ""}" type="button" role="tab" aria-selected="${activeProfileTab === tab}" data-profile-tab="${tab}">${tab[0].toUpperCase()}${tab.slice(1)}</button>`).join("");

  root.innerHTML = `
    <div class="profile-hero">
      <div class="profile-avatar" aria-hidden="true">${escapeHtml(initials)}</div>
      <div class="profile-hero-copy"><span class="profile-eyebrow">Player profile</span><h2>${escapeHtml(player.name || "Player")}</h2>
        <div class="profile-hero-facts"><span>${escapeHtml(formatPositions(player.positions))}</span><span>${escapeHtml(player.playerStatus || "Onboarding")}</span><span>${escapeHtml(player.passportCountry || "Passport not recorded")}</span></div>
      </div>
      <a class="btn btn-gold" href="messages.html?player=${encodeURIComponent(player.id)}">Send Message</a>
    </div>
    <div class="profile-tab-shell"><div class="profile-tabs" role="tablist" aria-label="Player profile sections">${tabButtons}</div>
    <div class="profile-tab-panel" data-profile-panel="overview" ${activeProfileTab !== "overview" ? "hidden" : ""}>
      <div class="profile-overview-grid"><section><h2>Player information</h2><dl class="profile-info-list">
        <div><dt>Date of birth</dt><dd>${escapeHtml(formatDate(player.dateOfBirth))}</dd></div>
        <div><dt>Position</dt><dd>${escapeHtml(formatPositions(player.positions))}</dd></div>
        <div><dt>Payment</dt><dd>${escapeHtml(player.paymentStatus || "Not recorded")}</dd></div>
        <div><dt>Passport</dt><dd>${escapeHtml(player.passportCountry || "Not recorded")}</dd></div>
        <div><dt>Current club</dt><dd>${escapeHtml(player.currentClub || "Not recorded")}</dd></div>
        <div><dt>Partners</dt><dd>${escapeHtml(partnerNames)}</dd></div>
        <div><dt>Programme start</dt><dd>${escapeHtml(formatDate(player.programStartDate))}</dd></div>
        <div><dt>Countries Preferred</dt><dd>${escapeHtml(Array.isArray(player.countryPreferences) && player.countryPreferences.length ? player.countryPreferences.join(", ") : "Not recorded")}</dd></div>
      </dl></section><section><h2>Next action</h2><div class="profile-next-action"><strong>${escapeHtml(nextAction.title)}</strong><p>${escapeHtml(nextAction.detail)}</p><button class="btn btn-gold" type="button" data-profile-tab="${nextAction.tab}">Review details</button></div>
        <section class="profile-urgent-notes" aria-labelledby="profileUrgentNotesHeading">
          <h2 id="profileUrgentNotesHeading">Urgent player notes</h2>
          <p class="muted">Record urgent requests or concerns raised by this player. These notes are for the management team.</p>
          <form data-profile-urgent-notes-form>
            <label for="profileUrgentNotes">Player requests / urgent notes</label>
            <textarea id="profileUrgentNotes" name="urgentNotes" rows="4" maxlength="3000" placeholder="No urgent notes recorded. Add a player request here...">${escapeHtml(player.urgentPlayerNotes || "")}</textarea>
            <div class="profile-urgent-notes-actions">
              <span class="muted">${player.urgentPlayerNotesUpdatedAt ? `Last updated ${escapeHtml(formatDateTime(player.urgentPlayerNotesUpdatedAt))}` : "No notes saved yet"}</span>
              <button class="btn btn-gold" type="submit">Save notes</button>
            </div>
          </form>
        </section>
      </section></div>
      <section class="profile-activity-section"><h2>Recent activity</h2>${recentPlayerActivity(player)}</section>
    </div>
    <div class="profile-tab-panel" data-profile-panel="assets" ${activeProfileTab !== "assets" ? "hidden" : ""}>
      <h2>Player assets</h2>
      <div class="admin-profile-doc-actions">
        <div class="admin-profile-doc-row"><strong>CV · ${escapeHtml(player.cvStatus || "No status")}</strong>${linkAction(adminCvUrl(player), "CV")}</div>
        <div class="admin-profile-doc-row"><strong>Video highlights · ${escapeHtml(player.videoStatus || "No status")}</strong>${linkAction(adminVideoUrl(player), "Video")}</div>
        <div class="admin-profile-doc-row"><strong>Shortlist · ${escapeHtml(player.shortlistStatus || "No status")}</strong></div>
      </div>
      <section class="admin-supporting-videos-section">
        <div class="toolbar"><div><h3>Player-submitted supporting videos</h3><p class="muted">Best clips added by the player for use when a partner requests additional footage.</p></div></div>
        ${bestVideosMarkup(player)}
      </section>
    </div>
    <div class="profile-tab-panel" data-profile-panel="opportunities" ${activeProfileTab !== "opportunities" ? "hidden" : ""}>${opportunitiesMarkup(data, player)}</div>
    <div class="profile-tab-panel" data-profile-panel="activity" ${activeProfileTab !== "activity" ? "hidden" : ""}>${biweeklyHistoryMarkup(data, player)}</div>
    <div class="profile-tab-panel" data-profile-panel="documents" ${activeProfileTab !== "documents" ? "hidden" : ""}><h2>Portal links</h2><div class="admin-profile-doc-actions"><div class="admin-profile-doc-row"><strong>CV</strong>${linkAction(adminCvUrl(player), "CV")}</div><div class="admin-profile-doc-row"><strong>Video</strong>${linkAction(adminVideoUrl(player), "Video")}</div><div class="admin-profile-doc-row"><strong>TM</strong>${linkAction(player.tmUrl, "TM")}</div><div class="admin-profile-doc-row"><strong>Google Drive</strong>${linkAction(player.driveUrl, "Google Drive")}</div></div></div>
    <div class="profile-tab-panel" data-profile-panel="payments" ${activeProfileTab !== "payments" ? "hidden" : ""}>${paymentEditor(player)}</div>
    <div class="profile-tab-panel" data-profile-panel="management" ${activeProfileTab !== "management" ? "hidden" : ""}>

    <div class="admin-player-profile-grid">
      <section class="card">
        <h2>Player details</h2>
        <div class="admin-player-meta-grid">
          <div class="admin-player-meta-item"><small>Email</small><strong>${escapeHtml(player.email || "—")}</strong></div>
          <div class="admin-player-meta-item"><small>Phone</small><strong>${escapeHtml(player.phone || "—")}</strong></div>
          <div class="admin-player-meta-item"><small>Passport region</small><strong>${escapeHtml(player.passportRegion || "—")}</strong></div>
          <div class="admin-player-meta-item"><small>Passport country</small><strong>${escapeHtml(player.passportCountry || "—")}</strong></div>
          <div class="admin-player-meta-item"><small>Visa</small><strong>${escapeHtml(player.visa || "—")}</strong></div>
          <div class="admin-player-meta-item"><small>Position</small><strong>${escapeHtml(formatPositions(player.positions))}</strong></div>
          <div class="admin-player-meta-item"><small>Programme start</small><strong>${escapeHtml(formatDate(player.programStartDate))}</strong></div>
          <div class="admin-player-meta-item"><small>Extension date</small><strong>${escapeHtml(player.extensionDate ? formatDate(player.extensionDate) : "No extension")}</strong></div>
        </div>

      </section>

      <section class="card">
        <h2>Management</h2>
        <div class="admin-player-management-list">
          ${programEditor(player)}

          <div class="admin-player-management-row">
            <strong>Partner assignment</strong>
            <p>${escapeHtml(partnerNames)}</p>
            ${currentPartnersMarkup(player, Array.isArray(data.partners) ? data.partners : [])}
          </div>

          ${statusEditor(player)}
          ${trialEditor(player)}
        </div>
      </section>
    </div>

    </div>
    </div>
  `;
}

function configureCompletionEditor(status) {
  const form = root?.querySelector("[data-admin-completion-form]");
  const signedFields = root?.querySelector("[data-admin-signed-fields]");
  const country = root?.querySelector("#adminSignedCountry");
  const division = root?.querySelector("#adminSignedDivision");
  const completed = status === "Completed - Signed" || status === "Completed - Unresponsive";
  const signed = status === "Completed - Signed";

  if (form) form.hidden = !completed;
  if (signedFields) signedFields.hidden = !signed;
  if (country) country.required = signed;
  if (division) division.required = signed;
}

function configurePauseEditor(status) {
  const form = root?.querySelector("[data-admin-pause-form]");
  if (form) form.hidden = status !== "Pause";
}

function configureTrialEditor(visible) {
  const fields = root?.querySelector("[data-admin-trial-fields]");
  if (fields) fields.hidden = !visible;
}

root?.addEventListener("click", async (event) => {
  const tabButton = event.target.closest("[data-profile-tab]");
  if (tabButton) {
    activeProfileTab = tabButton.dataset.profileTab;
    root.querySelectorAll("[data-profile-tab][role='tab']").forEach((button) => {
      const selected = button.dataset.profileTab === activeProfileTab;
      button.classList.toggle("active", selected);
      button.setAttribute("aria-selected", String(selected));
    });
    root.querySelectorAll("[data-profile-panel]").forEach((panel) => { panel.hidden = panel.dataset.profilePanel !== activeProfileTab; });
    return;
  }
  const resumeButton = event.target.closest("[data-resume-program]");
  if (resumeButton) {
    resumePlayerProgram(playerId);
    render();
    return;
  }

  const biweeklyButton = event.target.closest("[data-mark-biweekly-answered]");
  if (biweeklyButton) {
    const dueDate = String(biweeklyButton.dataset.markBiweeklyAnswered || "").trim();
    const notes = window.prompt("Optional admin note for this check-in:", "");
    if (notes === null) return;
    recordBiweeklyResponse(playerId, dueDate, notes, "admin");
    render();
    return;
  }

  const button = event.target.closest("[data-copy-profile-link]");
  if (!button) return;

  const link = String(button.dataset.copyProfileLink || "").trim();
  if (!link) return;

  const original = button.textContent;
  try {
    await copyText(link);
    button.textContent = "Copied";
    window.setTimeout(() => { button.textContent = original; }, 1400);
  } catch (error) {
    console.error(error);
    window.prompt(`Copy ${button.dataset.copyLabel || "link"}:`, link);
  }
});

root?.addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-profile-partner]");
  if (checkbox) {
    const selected = Array.from(root.querySelectorAll("[data-profile-partner]:checked"))
      .map((input) => input.value);
    updatePlayer(playerId, { partners: selected });
    render();
    return;
  }

  const trialCheckbox = event.target.closest("[data-admin-had-trial]");
  if (trialCheckbox) {
    configureTrialEditor(trialCheckbox.checked);
    return;
  }

  const paymentSelect = event.target.closest("[data-admin-payment-status]");
  if (paymentSelect) {
    const paymentStatus = paymentSelect.value;
    const patch = { paymentStatus };
    if (paymentStatus === "Fully paid") patch.paymentDate = "";
    updatePlayer(playerId, patch);
    render();
    return;
  }

  const statusSelect = event.target.closest("[data-admin-player-status]");
  if (statusSelect) {
    const status = statusSelect.value;
    if (!PLAYER_STATUSES.includes(status)) return;

    if (status === "Completed - Signed" || status === "Completed - Unresponsive") {
      configurePauseEditor("");
      configureCompletionEditor(status);
      return;
    }

    if (status === "Pause") {
      configureCompletionEditor("");
      configurePauseEditor("Pause");
      root.querySelector("#adminPauseReason")?.focus();
      return;
    }

    const existing = findPlayer(playerId);
    if (String(existing?.playerStatus || "") === "Pause") {
      resumePlayerProgram(playerId, status);
      render();
      return;
    }

    updatePlayer(playerId, {
      playerStatus: status,
      playerStatusUpdatedAt: new Date().toISOString(),
      portalStatus: "active",
      opportunityStatus: String(existing?.opportunityStatus || "").toLowerCase() === "signed" ? "" : String(existing?.opportunityStatus || "")
    });
    render();
  }
});

root?.addEventListener("submit", (event) => {
  const urgentNotesForm = event.target.closest("[data-profile-urgent-notes-form]");
  if (urgentNotesForm) {
    event.preventDefault();
    const urgentPlayerNotes = String(urgentNotesForm.elements.urgentNotes?.value || "").trim();
    const existing = findPlayer(playerId);
    if (urgentPlayerNotes === String(existing?.urgentPlayerNotes || "")) return;
    updatePlayer(playerId, { urgentPlayerNotes, urgentPlayerNotesUpdatedAt: new Date().toISOString() });
    render();
    return;
  }
  const pauseForm = event.target.closest("[data-admin-pause-form]");
  if (pauseForm) {
    event.preventDefault();
    const reason = String(root.querySelector("#adminPauseReason")?.value || "").trim();
    if (!reason) {
      window.alert("Please add the reason why this player is paused.");
      return;
    }
    const existing = findPlayer(playerId);
    if (String(existing?.playerStatus || "") === "Pause") {
      updatePlayer(playerId, { pauseReason: reason, playerStatusUpdatedAt: new Date().toISOString() });
    } else {
      pausePlayerProgram(playerId, reason);
    }
    render();
    return;
  }

  const paymentForm = event.target.closest("[data-admin-payment-date-form]");
  if (paymentForm) {
    event.preventDefault();
    const paymentDate = String(root.querySelector("#adminPaymentDate")?.value || "").trim();
    updatePlayer(playerId, { paymentDate });
    render();
    return;
  }

  const programForm = event.target.closest("[data-admin-program-form]");
  if (programForm) {
    event.preventDefault();
    const programStartDate = String(root.querySelector("#adminProgramStartDate")?.value || "").trim();
    const extensionDate = String(root.querySelector("#adminExtensionDate")?.value || "").trim();

    if (programStartDate && !parseDateOnly(programStartDate)) {
      window.alert("Please enter a valid programme start date.");
      return;
    }

    if (extensionDate && !parseDateOnly(extensionDate)) {
      window.alert("Please enter a valid extension end date.");
      return;
    }

    const standardEnd = programStartDate ? addDays(parseDateOnly(programStartDate), 30) : null;
    if (extensionDate && standardEnd && parseDateOnly(extensionDate) <= standardEnd) {
      window.alert("The extension end date must be after the standard 30-day programme end date.");
      return;
    }

    const existing = findPlayer(playerId);
    const keepPaused = String(existing?.playerStatus || "") === "Pause";
    updatePlayer(playerId, {
      programStartDate,
      extensionDate,
      ...(extensionDate && !keepPaused ? {
        playerStatus: "Extended",
        playerStatusUpdatedAt: new Date().toISOString(),
        portalStatus: "active",
        opportunityStatus: String(existing?.opportunityStatus || "").toLowerCase() === "signed" ? "" : String(existing?.opportunityStatus || "")
      } : {})
    });
    render();
    return;
  }

  const trialForm = event.target.closest("[data-admin-trial-form]");
  if (trialForm) {
    event.preventDefault();
    const hadTrial = Boolean(root.querySelector("[data-admin-had-trial]")?.checked);
    const trialCountry = String(root.querySelector("#adminTrialCountry")?.value || "").trim();
    const trialDivision = String(root.querySelector("#adminTrialDivision")?.value || "").trim();
    const trialNotes = String(root.querySelector("#adminTrialNotes")?.value || "").trim();

    if (hadTrial && (!trialCountry || !trialDivision)) {
      window.alert("Please enter both the trial country and division.");
      return;
    }

    updatePlayer(playerId, {
      hadTrial,
      trialCountry: hadTrial ? trialCountry : "",
      trialDivision: hadTrial ? trialDivision : "",
      trialNotes: hadTrial ? trialNotes : ""
    });
    render();
    return;
  }

  const completionForm = event.target.closest("[data-admin-completion-form]");
  if (!completionForm) return;

  event.preventDefault();
  const status = String(root.querySelector("[data-admin-player-status]")?.value || "");
  const isSigned = status === "Completed - Signed";
  const isUnresponsive = status === "Completed - Unresponsive";
  if (!isSigned && !isUnresponsive) return;

  const country = String(root.querySelector("#adminSignedCountry")?.value || "").trim();
  const division = String(root.querySelector("#adminSignedDivision")?.value || "").trim();
  const notes = String(root.querySelector("#adminStatusNotes")?.value || "").trim();

  if (isSigned && (!country || !division)) {
    window.alert("Please enter both the signing country and division.");
    return;
  }

  let existing = findPlayer(playerId);
  if (String(existing?.playerStatus || "") === "Pause") {
    resumePlayerProgram(playerId);
    existing = findPlayer(playerId);
  }
  const now = new Date().toISOString();
  updatePlayer(playerId, {
    playerStatus: status,
    playerStatusUpdatedAt: now,
    signedCountry: isSigned ? country : String(existing?.signedCountry || ""),
    signedDivision: isSigned ? division : String(existing?.signedDivision || ""),
    statusNotes: notes,
    completedAt: now,
    ...(isSigned ? { signedAt: now, opportunityStatus: "signed", portalStatus: "complete" } : {})
  });
  render();
});

window.addEventListener("storage", render);
render();
