import {
  loadData,
  hydrateData,
  updatePlayer
} from "./data-store.js?v=9";

import {
  requireRole,
  wireShell,
  escapeHtml,
  matchesSearch,
  wireSearch
} from "./common.js?v=4";

const bootstrap = await requireRole("team");
wireShell();

const table = document.querySelector("#teamPlayerTable");
const tableHead = document.querySelector("#teamPlayerTableHead");
const pageSummary = document.querySelector("#teamPlayerPageSummary");
const pageNumber = document.querySelector("#teamPlayerPageNumber");
const previousPageButton = document.querySelector("#teamPlayerPreviousPage");
const nextPageButton = document.querySelector("#teamPlayerNextPage");
const PAGE_SIZE = 20;
let region = "all";
let searchTerm = "";
let searchField = "playerName";
let currentPage = 1;
let workflow = "active";
let ageOperator = "exact";
let ageValue = null;
let clubFilter = "all";
let countryPreferenceFilter = "";
const selectedPositions = new Set();

const DEFAULT_SEARCH_FIELDS = [
  { value: "playerName", label: "Player's name", placeholder: "Search player's name" },
  { value: "paymentStatus", label: "Payment status", placeholder: "Search payment status" },
  { value: "videoEditor", label: "Video editor", placeholder: "Search video editor" }
];

const ACTIVE_SEARCH_FIELDS = [
  { value: "playerName", label: "Player Name", placeholder: "Search player name" },
  { value: "passportCountry", label: "Passport Country", placeholder: "Search passport country" },
  { value: "partners", label: "Partners", placeholder: "Search partners" },
  { value: "window", label: "Window", placeholder: "Search Single or Double" },
  { value: "visa", label: "Visa", placeholder: "Search visa" }
];

function searchFieldsForWorkflow() {
  return workflow === "active" ? ACTIVE_SEARCH_FIELDS : DEFAULT_SEARCH_FIELDS;
}

function defaultSearchFieldForWorkflow() {
  return searchFieldsForWorkflow()[0].value;
}

function syncSearchFieldControl() {
  const select = document.querySelector("#teamPlayerSearchField");
  const input = document.querySelector("#teamPlayerSearch");
  const options = searchFieldsForWorkflow();

  if (!options.some((option) => option.value === searchField)) {
    searchField = options[0].value;
  }

  if (select) {
    const expected = options.map((option) => option.value).join("|");
    if (select.dataset.searchOptions !== expected) {
      select.innerHTML = options
        .map((option) => `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`)
        .join("");
      select.dataset.searchOptions = expected;
    }
    select.value = searchField;
  }

  if (input) {
    input.placeholder = options.find((option) => option.value === searchField)?.placeholder || options[0].placeholder;
  }
}

function resetSearchForWorkflow() {
  searchField = defaultSearchFieldForWorkflow();
  searchTerm = "";
  const input = document.querySelector("#teamPlayerSearch");
  if (input) input.value = "";
  syncSearchFieldControl();
}

function positionPartnerDropdown(dropdown) {
  if (!dropdown?.open) return;

  const summary = dropdown.querySelector("summary");
  const menu = dropdown.querySelector(".player-partner-menu");
  if (!summary || !menu) return;

  const triggerRect = summary.getBoundingClientRect();
  const viewportGap = 8;
  const menuGap = 6;

  // Keep the menu hidden for one frame while its final coordinates are calculated.
  menu.style.visibility = "hidden";
  menu.style.left = `${Math.round(triggerRect.left)}px`;
  menu.style.top = `${Math.round(triggerRect.bottom + menuGap)}px`;

  window.requestAnimationFrame(() => {
    if (!dropdown.open) return;

    const menuRect = menu.getBoundingClientRect();
    let left = triggerRect.left;
    let top = triggerRect.bottom + menuGap;

    if (left + menuRect.width > window.innerWidth - viewportGap) {
      left = Math.max(viewportGap, window.innerWidth - menuRect.width - viewportGap);
    }

    if (top + menuRect.height > window.innerHeight - viewportGap) {
      const above = triggerRect.top - menuRect.height - menuGap;
      if (above >= viewportGap) top = above;
    }

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = "visible";
  });
}

function positionOpenPartnerDropdowns() {
  document.querySelectorAll(".player-partner-dropdown[open]").forEach(positionPartnerDropdown);
}

function isCompletedPlayerStatus(status) {
  return status === "Completed - Signed" ||
    status === "Completed - Unresponsive";
}

function isLegacyCompletedPlayer(player) {
  const opportunityStatus = String(player.opportunityStatus || "").toLowerCase();
  const portalStatus = String(player.portalStatus || "").toLowerCase();
  return opportunityStatus === "signed" || portalStatus === "complete";
}

function formatPlayerName(value) {
  return String(value || "")
    .trim()
    .toLocaleLowerCase()
    .replace(
      /(^|[\s'-])(\p{L})/gu,
      (_match, separator, letter) =>
        separator + letter.toLocaleUpperCase()
    );
}

function formatPositions(positions) {
  if (Array.isArray(positions)) {
    return positions.length ? positions.join(", ") : "—";
  }
  return String(positions || "").trim() || "—";
}

function normalizedPlayerPositions(positions) {
  const values = Array.isArray(positions)
    ? positions
    : String(positions || "").split(",");

  return new Set(values
    .flatMap((value) => String(value || "").split(/[,/;|]/))
    .map((value) => value
      .toUpperCase()
      .replace(/\s*\(\d+\)\s*$/, "")
      .trim())
    .filter(Boolean));
}

function calculatePlayerAge(value) {
  const clean = String(value || "").trim();
  if (!clean) return null;

  const dateOnly = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const birthday = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(clean);

  if (Number.isNaN(birthday.getTime())) return null;

  const today = new Date();
  let age = today.getFullYear() - birthday.getFullYear();
  const birthdayNotReached = today.getMonth() < birthday.getMonth() ||
    (today.getMonth() === birthday.getMonth() && today.getDate() < birthday.getDate());
  if (birthdayNotReached) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}

function playerHasCurrentClub(player) {
  const value = String(player?.currentClub || "").trim().toLowerCase();
  if (!value) return false;
  return !new Set(["none", "n/a", "na", "no", "no club", "free agent", "unattached", "without club"]).has(value);
}

function normalizedCountryPreferences(player) {
  const values = Array.isArray(player?.countryPreferences)
    ? player.countryPreferences
    : String(player?.countryPreferences || "").split(/[,;|\n]/);
  return values.map((value) => String(value || "").trim().toLowerCase()).filter(Boolean);
}

function matchesAdvancedFilters(player) {
  if (ageValue !== null) {
    const playerAge = calculatePlayerAge(player.dateOfBirth);
    if (playerAge === null) return false;
    if (ageOperator === "minimum" && playerAge < ageValue) return false;
    if (ageOperator === "maximum" && playerAge > ageValue) return false;
    if (ageOperator === "exact" && playerAge !== ageValue) return false;
  }

  const hasClub = playerHasCurrentClub(player);
  if (clubFilter === "has-club" && !hasClub) return false;
  if (clubFilter === "no-club" && hasClub) return false;

  const countryQuery = countryPreferenceFilter.trim().toLowerCase();
  if (countryQuery && !normalizedCountryPreferences(player).some((country) => country.includes(countryQuery))) {
    return false;
  }

  return true;
}

function syncPositionButtons() {
  document.querySelectorAll("[data-position]").forEach((button) => {
    const position = String(button.value || "").toUpperCase();
    button.checked = selectedPositions.has(position);
  });

  const trigger = document.querySelector("#playerPositionFilterTrigger");
  const count = document.querySelector("[data-position-count]");
  const hasSelection = selectedPositions.size > 0;
  trigger?.classList.toggle("active", hasSelection);
  if (count) count.textContent = hasSelection ? `(${selectedPositions.size})` : "";
}

function playerNameLink(player) {
  const id = encodeURIComponent(String(player.id || ""));
  const name = escapeHtml(formatPlayerName(player.name || "Unnamed player"));
  return `<a class="player-name-profile-link" href="player-profile.html?id=${id}" aria-label="Open ${name} profile">${name}</a>`;
}

function playerProfileLink(player) {
  const id = encodeURIComponent(String(player.id || ""));
  const name = formatPlayerName(player.name || "player");
  return `
    <div class="profile-actions">
      <button
        class="btn btn-small player-link-button profile-copy-button"
        type="button"
        data-copy-player-profile="${escapeHtml(player.id)}"
        aria-label="Copy ${escapeHtml(name)} profile"
        title="Copy"
      >${actionIcon("copy")}</button>
    </div>
  `;
}

function actionIcon(kind) {
  if (kind === "view") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.75"/></svg>';
  }
  if (kind === "approve") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.1 4.1L19 6.8"/></svg>';
  }
  if (kind === "cv-own") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v5h5"/><path d="M10 12h5M10 16h5"/></svg>';
  }
  if (kind === "cv-pending") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>';
  }
  if (kind === "cv-complete") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="m8.5 12 2.3 2.3 4.9-5"/></svg>';
  }
  if (kind === "pause") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="5" width="3.5" height="14" rx="1"/><rect x="13.5" y="5" width="3.5" height="14" rx="1"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
}

function safeExternalUrl(value) {
  const raw = String(value || "").trim();
  if (!raw || raw === "#") return "";
  try {
    const parsed = new URL(raw, window.location.origin);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : "";
  } catch (_error) {
    return "";
  }
}

function onboardingAssetEye(url, label) {
  const safeUrl = safeExternalUrl(url);
  const escapedLabel = escapeHtml(label);
  if (!safeUrl) {
    return `
      <button
        class="btn btn-small player-onboarding-asset-eye"
        type="button"
        aria-label="${escapedLabel} link not available"
        title="No ${escapedLabel} link in GHL"
        disabled
      >${actionIcon("view")}</button>
    `;
  }

  return `
    <a
      class="btn btn-gold btn-small player-onboarding-asset-eye"
      href="${escapeHtml(safeUrl)}"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Open ${escapedLabel}"
      title="Open ${escapedLabel}"
    >${actionIcon("view")}</a>
  `;
}

function adminCvUrl(player) {
  return player?.gmailCvUrl || player?.cvUrl || (player?.ownCvFileKey ? `/team/api/files/${encodeURIComponent(player.ownCvFileKey)}` : "");
}

function adminVideoUrl(player) {
  return player?.videoUrl || player?.ownVideoUrl || player?.sourceVideoUrl || "";
}

function onboardingAssetActions(player) {
  return `
    <div class="player-onboarding-assets" aria-label="Player asset links">
      ${onboardingAssetEye(adminCvUrl(player), "CV")}
      ${onboardingAssetEye(adminVideoUrl(player), "Video Highlights")}
    </div>
  `;
}

function shortlistSubmissionStatus(player) {
  const submitted = Boolean(player?.shortlistSubmitted);
  return `<span class="status onboarding-shortlist-status ${submitted ? "status-submitted" : "status-not-submitted"}">${submitted ? "Submitted" : "Not Submitted"}</span>`;
}

const VIDEO_WORKFLOW_OPTIONS = [
  { key: "ready_for_editor", label: "Ready for Editor", tag: "vh_form_submitted", className: "status-submitted" },
  { key: "in_progress", label: "In Progress", tag: "vh_in_progress", className: "status-video-progress" },
  { key: "admin_review", label: "Admin Review", tag: "vh_review", className: "status-pending-review" },
  { key: "delivery_ready", label: "Delivery Ready", tag: "vh_ready_delivery", className: "status-approved" },
  { key: "player_review", label: "Player Review", tag: "vh_delivered", className: "status-player-review" },
  { key: "revision_requested", label: "Revision Requested", tag: "vh_revisions", className: "status-revision-requested" },
  { key: "revision_admin_review", label: "Revision Admin Review", tag: "vh_revision_review", className: "status-pending-review" },
  { key: "revision_changes_required", label: "Admin Changes Required", tag: "vh_revision_required_for_approval", className: "status-revision-requested" },
  { key: "revision_delivery_ready", label: "Revision Delivery Ready", tag: "vh_revision_delivery_ready", className: "status-approved" },
  { key: "complete", label: "Complete", tag: "vh_completed", className: "status-approved" }
];

function normalizedCvWorkflowStatus(player) {
  const value = String(player?.cvStatus || "").trim().toLowerCase();
  if (["own cv", "own-cv", "own_cv", "provided cv", "player cv"].includes(value)) return "own_cv";
  if (["complete", "completed", "approved", "done"].includes(value)) return "complete";
  return "pending";
}

function onboardingCvStatus(player) {
  const current = normalizedCvWorkflowStatus(player);
  const playerName = escapeHtml(formatPlayerName(player.name || "player"));
  const cvUrl = adminCvUrl(player);

  if (current === "complete") {
    return `
      <div class="onboarding-cv-controls" aria-label="CV status for ${playerName}">
        ${onboardingAssetEye(cvUrl, "CV")}
        <button
          class="btn btn-gold btn-small onboarding-cv-complete-action is-complete"
          type="button"
          title="CV complete"
          aria-label="${playerName} CV is complete"
          disabled
        >${actionIcon("approve")}</button>
      </div>
    `;
  }

  return `
    <div class="onboarding-cv-controls" aria-label="CV status for ${playerName}">
      ${onboardingAssetEye(cvUrl, "CV")}
      <button
        class="btn btn-gold btn-small onboarding-cv-complete-action"
        type="button"
        data-cv-mark-complete
        data-player-id="${escapeHtml(player.id)}"
        data-player-name="${playerName}"
        title="Mark CV complete"
        aria-label="Mark ${playerName} CV complete"
      >${actionIcon("approve")}</button>
    </div>
  `;
}

function normalizedVideoWorkflowTags(player) {
  return new Set(
    (Array.isArray(player?.videoWorkflowTags) ? player.videoWorkflowTags : [])
      .map((tag) => String(tag || "").trim().toLowerCase())
      .filter(Boolean)
  );
}

function videoWorkflowState(player) {
  const tags = normalizedVideoWorkflowTags(player);
  const precedence = [
    ["complete", ["vh_completed"]],
    ["revision_delivery_ready", ["vh_revision_delivery_ready"]],
    ["revision_changes_required", ["vh_revision_required_for_approval"]],
    ["revision_admin_review", ["vh_revision_review"]],
    ["revision_requested", ["vh_revisions"]],
    ["player_review", ["vh_delivered"]],
    ["delivery_ready", ["vh_ready_delivery", "vh_delivery_ready"]],
    ["admin_review", ["vh_review"]],
    ["in_progress", ["vh_in_progress"]]
  ];
  for (const [key, stateTags] of precedence) {
    if (stateTags.some((tag) => tags.has(tag))) return key;
  }

  const fallbackStatus = String(player?.videoStatus || "").trim().toLowerCase();
  if (["approved", "complete", "completed"].includes(fallbackStatus)) return "complete";
  if (fallbackStatus === "revision requested") return "revision_requested";
  if (fallbackStatus === "ready for player review") return "player_review";

  const intakeReady = [
    "vh_form_completed",
    "vh_form_submitted",
    "vh_bundle_video_form_submitted",
    "vh_readiness_form_submitted"
  ].some((tag) => tags.has(tag));
  if (intakeReady || fallbackStatus === "submitted") return "ready_for_editor";
  return "waiting_for_player";
}

function videoWorkflowLabel(player) {
  const state = videoWorkflowState(player);
  return VIDEO_WORKFLOW_OPTIONS.find((option) => option.key === state)?.label || "Waiting for Player";
}

function videoReviewUrl(player, current) {
  const candidates = current === "revision_admin_review"
    ? [
        player?.revisionReviewUrl,
        player?.revisionCompletedUrl,
        player?.videoReviewUrl,
        player?.completedVideoUrl,
        player?.editorLink,
        player?.videoUrl
      ]
    : [
        player?.videoReviewUrl,
        player?.completedVideoUrl,
        player?.editorLink,
        player?.videoUrl
      ];

  for (const value of candidates) {
    const safeUrl = safeExternalUrl(value);
    if (safeUrl) return safeUrl;
  }
  return "";
}

function videoAdminApprovalActions(player, current) {
  if (!["admin_review", "revision_admin_review"].includes(current)) return "";

  const reviewUrl = videoReviewUrl(player, current);
  const escapedName = escapeHtml(formatPlayerName(player.name || "player"));
  const reviewButton = reviewUrl
    ? `<a class="btn btn-gold btn-small player-video-review-action" href="${escapeHtml(reviewUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Review video for ${escapedName}" title="Review video">${actionIcon("view")}</a>`
    : `<button class="btn btn-small player-video-review-action" type="button" disabled aria-label="Video link unavailable for ${escapedName}" title="No review video link available">${actionIcon("view")}</button>`;

  return `
    <div class="onboarding-video-admin-actions" aria-label="Admin video review actions">
      ${reviewButton}
      <button
        class="btn btn-gold btn-small player-video-review-action"
        type="button"
        data-video-admin-approve
        data-player-id="${escapeHtml(player.id)}"
        data-player-name="${escapedName}"
        aria-label="Approve video for ${escapedName}"
        title="Approve and send to player"
        ${reviewUrl ? "" : "disabled"}
      >${actionIcon("approve")}</button>
    </div>
  `;
}

function onboardingFinalVideoStatus(player) {
  const current = videoWorkflowState(player);
  const reviewActions = videoAdminApprovalActions(player, current);
  if (reviewActions) {
    return `
      <div class="onboarding-video-workflow is-admin-review" data-video-workflow-state="${escapeHtml(current)}">
        ${reviewActions}
      </div>
    `;
  }

  const currentOption = VIDEO_WORKFLOW_OPTIONS.find((option) => option.key === current);
  const label = currentOption?.label || "Waiting for Player";
  const statusClass = currentOption?.className || "status-not-submitted";
  return `
    <div class="onboarding-video-workflow" data-video-workflow-state="${escapeHtml(current)}">
      <span class="status onboarding-video-status-readonly ${escapeHtml(statusClass)}" title="Automatic status from GHL video workflow tags">${escapeHtml(label)}</span>
    </div>
  `;
}

function onboardingPaymentStatus(player) {
  const current = String(player?.paymentStatus || "").trim().toLowerCase();
  const bucket = current.startsWith("full")
    ? "full"
    : current.startsWith("split") || current.includes("partial")
      ? "split"
      : "unrecorded";
  const label = bucket === "full" ? "FULL" : bucket === "split" ? "SPLIT" : "Not set";
  const statusClass = bucket === "full"
    ? "status-approved"
    : bucket === "split"
      ? "status-payment-split"
      : "status-not-submitted";
  return `<span class="status onboarding-payment-status-pill ${statusClass}" title="Synced from Payments and Go High Level">${label}</span>`;
}

function normalizedPlayerWindow(player) {
  return String(player?.window || "").trim().toLowerCase() === "double" ? "double" : "single";
}

function playerWindowLabel(player) {
  return normalizedPlayerWindow(player) === "double" ? "Double" : "Single";
}

function playerWindowSelect(player) {
  const value = normalizedPlayerWindow(player);
  const name = formatPlayerName(player?.name || "player");
  return `
    <select
      class="player-window-select"
      data-player-window
      data-player-id="${escapeHtml(player.id)}"
      data-saved-value="${escapeHtml(value)}"
      aria-label="Window for ${escapeHtml(name)}"
      title="Select Single or Double window"
    >
      <option value="single" ${value === "single" ? "selected" : ""}>Single</option>
      <option value="double" ${value === "double" ? "selected" : ""}>Double</option>
    </select>
  `;
}

function paymentStatusBucket(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized.startsWith("full")) return "full";
  if (normalized.startsWith("split") || normalized.includes("partial")) return "split";
  return "unrecorded";
}

function onboardingPaymentCompletionError(player) {
  const normalized = String(player?.paymentStatus || "").trim().toLowerCase();
  const missingStatuses = new Set(["", "not recorded", "not-recorded", "none", "n/a", "na", "unknown"]);

  if (missingStatuses.has(normalized)) {
    return "Payment status must be updated before completing the onboarding process.";
  }
  if (!normalized.startsWith("full")) {
    return "The player must be fully paid before completing the onboarding process.";
  }
  return "";
}

function onboardingVideoEditor(player) {
  const name = String(player?.videoEditorName || "").trim();
  return name
    ? `<span class="onboarding-editor-name">${escapeHtml(name)}</span>`
    : '<span class="muted">Unassigned</span>';
}

function playerLinkActions(url, label) {
  const value = String(url || "").trim();
  const hasLink = Boolean(value && value !== "#");

  if (!hasLink) {
    return `
      <div class="player-link-actions" aria-label="${escapeHtml(label)} link actions">
        <button class="btn btn-small player-link-button" type="button" aria-label="View ${escapeHtml(label)}" disabled>${actionIcon("view")}</button>
        <button class="btn btn-small player-link-button" type="button" aria-label="Copy ${escapeHtml(label)} link" disabled>${actionIcon("copy")}</button>
      </div>
    `;
  }

  return `
    <div class="player-link-actions" aria-label="${escapeHtml(label)} link actions">
      <a
        class="btn btn-gold btn-small player-link-button"
        href="${escapeHtml(value)}"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="View ${escapeHtml(label)}"
      >${actionIcon("view")}</a>
      <button
        class="btn btn-small player-link-button"
        type="button"
        data-copy-player-link="${escapeHtml(value)}"
        data-copy-player-label="${escapeHtml(label)}"
        aria-label="Copy ${escapeHtml(label)} link"
      >${actionIcon("copy")}</button>
    </div>
  `;
}

function partnerAssignment(player, partners) {
  const name = formatPlayerName(player.name || "player");
  const selected = Array.isArray(player.partners) ? player.partners : [];
  const summary = selected.length ? `${selected.length} selected` : "Select partners";
  return `
    <details class="player-partner-dropdown">
      <summary class="btn btn-small">${escapeHtml(summary)} <span aria-hidden="true">▾</span></summary>
      <div class="player-partner-menu" aria-label="Partners assigned to ${escapeHtml(name)}">
        ${partners.length ? partners.map((partner) => `
          <label>
            <input
              type="checkbox"
              value="${escapeHtml(partner.name)}"
              data-player-partner
              data-player-id="${escapeHtml(player.id)}"
              ${selected.includes(partner.name) ? "checked" : ""}
            >
            <span>${escapeHtml(partner.name)}</span>
          </label>
        `).join("") : '<span class="muted">No partners available.</span>'}
      </div>
    </details>
  `;
}

function profileCopyText(player) {
  const link = (value) => {
    const clean = String(value || "").trim();
    return clean && clean !== "#" ? clean : "n/a";
  };

  return [
    formatPlayerName(player.name || "Unnamed player"),
    `- CV - ${link(player?.cvUrl)}`,
    `- Video - ${link(adminVideoUrl(player))}`,
    `- TM - ${link(player.tmUrl)}`
  ].join("\n");
}

function workflowForPlayer(player) {
  if (player?.programCompleted) return "completed";
  if (player?.programPaused || String(player?.playerStatus || "").trim().toLowerCase() === "pause") return "paused";

  if (player?.shortlistComplete) return "active";

  if (player?.proPathwayActive) return "onboarding";

  return "active";
}

function workflowActionButton(player) {
  const state = workflowForPlayer(player);
  const name = formatPlayerName(player.name || "player");
  if (state === "onboarding") {
    return `<button class="btn btn-gold btn-small player-workflow-icon-action" type="button" data-player-workflow-action="shortlist-complete" data-player-id="${escapeHtml(player.id)}" data-player-name="${escapeHtml(name)}" title="Complete" aria-label="Complete ${escapeHtml(name)}">${actionIcon("approve")}</button>`;
  }
  if (state === "active") {
    return `<div class="player-workflow-actions"><button class="btn btn-gold btn-small player-workflow-icon-action" type="button" data-player-workflow-action="complete" data-player-id="${escapeHtml(player.id)}" data-player-name="${escapeHtml(name)}" title="Complete" aria-label="Complete ${escapeHtml(name)}">${actionIcon("approve")}</button><button class="btn btn-small player-pause-button player-workflow-icon-action" type="button" data-player-workflow-action="pause" data-player-id="${escapeHtml(player.id)}" data-player-name="${escapeHtml(name)}" title="Pause" aria-label="Pause ${escapeHtml(name)}">${actionIcon("pause")}</button></div>`;
  }
  if (state === "paused") {
    return `<button class="btn btn-gold btn-small" type="button" data-player-workflow-action="unpause" data-player-id="${escapeHtml(player.id)}" data-player-name="${escapeHtml(name)}">Unpause</button>`;
  }
  return `<div class="player-workflow-actions"><button class="btn btn-gold btn-small" type="button" data-player-workflow-action="renew" data-player-id="${escapeHtml(player.id)}" data-player-name="${escapeHtml(name)}">Renew Player</button></div>`;
}

function renderTableHead() {
  if (!tableHead) return;

  const onboarding = workflow === "onboarding";
  const active = workflow === "active";
  const paused = workflow === "paused";

  if (onboarding) {
    tableHead.innerHTML = `
      <tr>
        <th scope="col">Player name</th>
        <th scope="col">Payment Status</th>
        <th scope="col">Window</th>
        <th scope="col">CV Status</th>
        <th scope="col">Video Editor</th>
        <th scope="col">Final Video</th>
        <th scope="col">Shortlist</th>
        <th scope="col">Player Assets</th>
        <th scope="col">Actions</th>
      </tr>
    `;
    return;
  }

  const columns = active
    ? ["Player name", "Window", "Passport region", "Passport country", "Visa", "Player position", "Partners", "CV", "Video", "TM", "Profile", "Actions"]
    : ["Player name", "Passport region", "Passport country", "Visa", "Player position", paused ? "Notes" : "Partners", "CV", "Video", "TM", "Profile", "Actions"];
  tableHead.innerHTML = `<tr>${columns.map((label) => `<th scope="col">${escapeHtml(label)}</th>`).join("")}</tr>`;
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

function render() {
  if (!table) return;

  syncSearchFieldControl();
  const data = loadData();
  const partners = Array.isArray(data.partners) ? data.partners : [];
  const combinedPlayers = [
    ...(Array.isArray(data.players) ? data.players : []),
    ...(Array.isArray(data.completedPlayers) ? data.completedPlayers : [])
  ];

  const seenIds = new Set();
  const players = combinedPlayers
    .filter((player) => {
      if (!player || seenIds.has(player.id)) return false;
      seenIds.add(player.id);

      const matchesRegion = region === "all" || player.passportRegion === region;
      const matchesWorkflow = workflowForPlayer(player) === workflow;
      const playerPositions = normalizedPlayerPositions(player.positions);
      const matchesPosition = selectedPositions.size === 0 ||
        [...selectedPositions].some((position) => playerPositions.has(position));
      const matchesAdvanced = matchesAdvancedFilters(player);
      const paymentBucket = paymentStatusBucket(player.paymentStatus);
      const paymentSearchLabel = paymentBucket === "unrecorded" ? "Not set" : paymentBucket;
      const searchValues = searchField === "paymentStatus"
        ? [player.paymentStatus, paymentSearchLabel]
        : searchField === "videoEditor"
          ? [player.videoEditorName || "Unassigned"]
          : searchField === "passportCountry"
            ? [player.passportCountry]
            : searchField === "partners"
              ? [player.partners]
              : searchField === "window"
                ? [player.window, playerWindowLabel(player)]
                : searchField === "visa"
                  ? [player.visa]
                  : [player.name];
      const matchesTerm = matchesSearch(searchValues, searchTerm);

      return matchesWorkflow && matchesRegion && matchesPosition && matchesAdvanced && matchesTerm;
    })
    .map((player, index) => ({ player, index }))
    .sort((a, b) => {
      const aCompleted = isCompletedPlayerStatus(a.player.playerStatus) || isLegacyCompletedPlayer(a.player);
      const bCompleted = isCompletedPlayerStatus(b.player.playerStatus) || isLegacyCompletedPlayer(b.player);
      if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
      return a.index - b.index;
    })
    .map(({ player }) => player);

  const totalPages = Math.max(1, Math.ceil(players.length / PAGE_SIZE));
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const visiblePlayers = players.slice(startIndex, startIndex + PAGE_SIZE);
  const showOnboardingColumns = workflow === "onboarding";
  renderTableHead();
  document.querySelector(".team-player-table-wrap")?.classList.toggle("is-onboarding", showOnboardingColumns);
  table.innerHTML = visiblePlayers.length
    ? visiblePlayers.map((player) => showOnboardingColumns ? `
        <tr class="onboarding-player-row">
          <td class="onboarding-player-name">${playerNameLink(player)}</td>
          <td class="onboarding-payment-cell">${onboardingPaymentStatus(player)}</td>
          <td class="onboarding-window-cell">${playerWindowSelect(player)}</td>
          <td>${onboardingCvStatus(player)}</td>
          <td class="onboarding-editor-cell">${onboardingVideoEditor(player)}</td>
          <td class="onboarding-final-video-cell">${onboardingFinalVideoStatus(player)}</td>
          <td>${shortlistSubmissionStatus(player)}</td>
          <td class="player-onboarding-assets-cell">${onboardingAssetActions(player)}</td>
          <td class="player-workflow-action-cell">${workflowActionButton(player)}</td>
        </tr>
      ` : `
        <tr>
          <td>${playerNameLink(player)}</td>
          ${workflow === "active" ? `<td class="active-player-window-cell">${playerWindowSelect(player)}</td>` : ""}
          <td>${escapeHtml(player.passportRegion || "—")}</td>
          <td>${escapeHtml(player.passportCountry || "—")}</td>
          <td>${escapeHtml(player.visa || "—")}</td>
          <td>${escapeHtml(formatPositions(player.positions))}</td>
          ${workflow === "paused"
            ? `<td class="paused-player-note">${escapeHtml(player.pauseReason || "—")}</td>`
            : `<td class="player-partner-cell">${partnerAssignment(player, partners)}</td>`}

          <td>${playerLinkActions(player?.cvUrl || "", "CV")}</td>

          <td>${playerLinkActions(adminVideoUrl(player), "Video")}</td>
          <td>${playerLinkActions(player.tmUrl, "TM")}</td>
          <td class="profile-action-cell">${playerProfileLink(player)}</td>
          <td class="player-workflow-action-cell">${workflowActionButton(player)}</td>
        </tr>
      `).join("")
    : `
        <tr>
          <td colspan="${showOnboardingColumns ? 9 : workflow === "active" ? 12 : 11}">No matching players found.</td>
        </tr>
      `;

  if (pageSummary) {
    const first = players.length ? startIndex + 1 : 0;
    const last = Math.min(startIndex + PAGE_SIZE, players.length);
    pageSummary.textContent = `Showing ${first}–${last} of ${players.length} players`;
  }
  if (pageNumber) pageNumber.textContent = `Page ${currentPage} of ${totalPages}`;
  if (previousPageButton) previousPageButton.disabled = currentPage <= 1;
  if (nextPageButton) nextPageButton.disabled = currentPage >= totalPages;
}

document.querySelectorAll("[data-region]").forEach((button) => {
  button.addEventListener("click", () => {
    region = button.dataset.region || "all";
    currentPage = 1;
    document.querySelectorAll("[data-region]").forEach((item) => {
      const isActive = item === button;
      item.classList.toggle("active", isActive);
      item.setAttribute("aria-pressed", String(isActive));
    });
    render();
  });
});

const positionTrigger = document.querySelector("#playerPositionFilterTrigger");
const positionMenu = document.querySelector("#playerPositionFilterMenu");

positionTrigger?.addEventListener("click", () => {
  const willOpen = positionMenu?.hidden !== false;
  if (positionMenu) positionMenu.hidden = !willOpen;
  positionTrigger.setAttribute("aria-expanded", String(willOpen));
});

document.querySelector("[data-position-clear]")?.addEventListener("click", () => {
  selectedPositions.clear();
  currentPage = 1;
  syncPositionButtons();
  render();
});

document.querySelectorAll("[data-position]").forEach((button) => {
  button.addEventListener("change", () => {
    const position = String(button.value || "").toUpperCase();
    if (!position) return;

    if (button.checked) {
      selectedPositions.add(position);
    } else {
      selectedPositions.delete(position);
    }

    currentPage = 1;
    syncPositionButtons();
    render();
  });
});

document.addEventListener("click", (event) => {
  const dropdown = event.target.closest(".position-filter-dropdown");
  if (dropdown || !positionMenu || positionMenu.hidden) return;
  positionMenu.hidden = true;
  positionTrigger?.setAttribute("aria-expanded", "false");
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !positionMenu || positionMenu.hidden) return;
  positionMenu.hidden = true;
  positionTrigger?.setAttribute("aria-expanded", "false");
  positionTrigger?.focus();
});

const advancedFilterTrigger = document.querySelector("#playerAdvancedFilterTrigger");
const advancedFilterPanel = document.querySelector("#playerAdvancedFilters");
const ageOperatorInput = document.querySelector("#playerAgeOperator");
const ageValueInput = document.querySelector("#playerAgeValue");
const clubFilterInput = document.querySelector("#playerClubFilter");
const countryPreferenceInput = document.querySelector("#playerCountryPreferenceFilter");

function syncAdvancedFilterTrigger() {
  const hasAdvancedFilter = ageValue !== null || clubFilter !== "all" || Boolean(countryPreferenceFilter);
  advancedFilterTrigger?.classList.toggle("active", hasAdvancedFilter);
}

function applyAdvancedFiltersFromControls() {
  const rawAge = String(ageValueInput?.value || "").trim();
  const parsedAge = rawAge ? Number(rawAge) : null;
  if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 10 || parsedAge > 80)) {
    window.alert("Enter a whole-number age from 10 to 80.");
    ageValueInput?.focus();
    return;
  }

  ageOperator = String(ageOperatorInput?.value || "exact");
  ageValue = parsedAge;
  clubFilter = String(clubFilterInput?.value || "all");
  countryPreferenceFilter = String(countryPreferenceInput?.value || "").trim();
  currentPage = 1;
  syncAdvancedFilterTrigger();
  render();
}

advancedFilterTrigger?.addEventListener("click", () => {
  const willOpen = advancedFilterPanel?.hidden !== false;
  if (advancedFilterPanel) advancedFilterPanel.hidden = !willOpen;
  advancedFilterTrigger.setAttribute("aria-expanded", String(willOpen));
});

document.querySelector("#playerAdvancedFilterApply")?.addEventListener("click", applyAdvancedFiltersFromControls);

document.querySelector("#playerAdvancedFilterClear")?.addEventListener("click", () => {
  ageOperator = "exact";
  ageValue = null;
  clubFilter = "all";
  countryPreferenceFilter = "";
  if (ageOperatorInput) ageOperatorInput.value = "exact";
  if (ageValueInput) ageValueInput.value = "";
  if (clubFilterInput) clubFilterInput.value = "all";
  if (countryPreferenceInput) countryPreferenceInput.value = "";
  currentPage = 1;
  syncAdvancedFilterTrigger();
  render();
});

[ageValueInput, countryPreferenceInput].forEach((input) => {
  input?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    applyAdvancedFiltersFromControls();
  });
});

document.querySelectorAll("[data-player-workflow]").forEach((button) => {
  button.addEventListener("click", () => {
    workflow = button.dataset.playerWorkflow || "active";
    resetSearchForWorkflow();
    currentPage = 1;
    document.querySelectorAll("[data-player-workflow]").forEach((item) => {
      const isActive = item === button;
      item.classList.toggle("active", isActive);
      item.setAttribute("aria-selected", String(isActive));
    });
    render();
    if (workflow === "onboarding") {
      void refreshTeamPlayersFromGhl();
    }
  });
});

// GHL webhooks keep the server-side player cache current. While this page is
// open, read that cache frequently so direct GHL changes appear without a
// manual browser refresh. This does not force a full GHL contact scan.
window.setInterval(() => {
  if (!document.hidden) {
    void refreshTeamPlayersFromGhl(false);
  }
}, 10_000);

const searchFieldSelect = document.querySelector("#teamPlayerSearchField");
searchFieldSelect?.addEventListener("change", () => {
  searchField = String(searchFieldSelect.value || defaultSearchFieldForWorkflow());
  currentPage = 1;
  render();
  document.querySelector("#teamPlayerSearch")?.focus();
});

wireSearch({
  inputId: "teamPlayerSearch",
  buttonId: "teamPlayerSearchButton",
  clearId: "teamPlayerSearchClear",
  onSearch: (value) => {
    searchTerm = String(value || "").trim();
    currentPage = 1;
    render();
  }
});

previousPageButton?.addEventListener("click", () => {
  if (currentPage <= 1) return;
  currentPage -= 1;
  render();
  document.querySelector(".team-player-table-wrap")?.scrollIntoView({ behavior: "smooth", block: "start" });
});

nextPageButton?.addEventListener("click", () => {
  currentPage += 1;
  render();
  document.querySelector(".team-player-table-wrap")?.scrollIntoView({ behavior: "smooth", block: "start" });
});

const shortlistCompleteModal = document.createElement("div");
shortlistCompleteModal.className = "modal player-shortlist-complete-modal";
shortlistCompleteModal.setAttribute("aria-hidden", "true");
shortlistCompleteModal.innerHTML = `
  <div class="modal-card player-shortlist-complete-modal-card" role="dialog" aria-modal="true" aria-labelledby="playerShortlistCompleteTitle" aria-describedby="playerShortlistCompleteMessage">
    <h2 id="playerShortlistCompleteTitle">Complete onboarding</h2>
    <p id="playerShortlistCompleteMessage">Check the player's CV if it's accessible and the Video Highlights must not be from our editor's drive.</p>
    <div class="status-modal-actions">
      <button class="btn btn-small" type="button" data-cancel-shortlist-complete>Cancel</button>
      <button class="btn btn-gold btn-small" type="button" data-confirm-shortlist-complete>Confirm</button>
    </div>
  </div>`;
document.body.append(shortlistCompleteModal);
let pendingShortlistCompleteButton = null;

function closeShortlistCompleteModal() {
  shortlistCompleteModal.classList.remove("open");
  shortlistCompleteModal.setAttribute("aria-hidden", "true");
  pendingShortlistCompleteButton = null;
}

function openShortlistCompleteModal(button) {
  pendingShortlistCompleteButton = button;
  shortlistCompleteModal.classList.add("open");
  shortlistCompleteModal.setAttribute("aria-hidden", "false");
  window.setTimeout(() => shortlistCompleteModal.querySelector("[data-confirm-shortlist-complete]")?.focus(), 0);
}

shortlistCompleteModal.querySelector("[data-cancel-shortlist-complete]")?.addEventListener("click", closeShortlistCompleteModal);
shortlistCompleteModal.addEventListener("click", (event) => {
  if (event.target === shortlistCompleteModal) closeShortlistCompleteModal();
});

shortlistCompleteModal.querySelector("[data-confirm-shortlist-complete]")?.addEventListener("click", async () => {
  const button = pendingShortlistCompleteButton;
  if (!button) return;
  closeShortlistCompleteModal();
  await runWorkflowAction(button, "shortlist-complete");
});

const pauseModal = document.createElement("div");
pauseModal.className = "modal player-pause-modal";
pauseModal.setAttribute("aria-hidden", "true");
pauseModal.innerHTML = `
  <div class="modal-card player-pause-modal-card" role="dialog" aria-modal="true" aria-labelledby="playerPauseTitle">
    <form id="playerPauseForm">
      <h2 id="playerPauseTitle">Pause player programme</h2>
      <p class="muted" id="playerPauseDescription">Add the reason for pausing this player.</p>
      <label class="field" for="playerPauseReason"><span>Reason for pause</span><textarea id="playerPauseReason" maxlength="1000" placeholder="Enter the reason for the pause…" required></textarea></label>
      <div class="status-modal-actions"><button class="btn btn-small" type="button" data-cancel-player-pause>Cancel</button><button class="btn btn-gold btn-small" type="submit">Pause player</button></div>
    </form>
  </div>`;
document.body.append(pauseModal);
let pendingPauseButton = null;

function closePauseModal() {
  pauseModal.classList.remove("open");
  pauseModal.setAttribute("aria-hidden", "true");
  pendingPauseButton = null;
}

function openPauseModal(button, playerName) {
  pendingPauseButton = button;
  pauseModal.querySelector("#playerPauseDescription").textContent = `Explain why ${playerName}'s programme should be paused. Their programme days will stop until they are unpaused.`;
  const reason = pauseModal.querySelector("#playerPauseReason");
  reason.value = "";
  pauseModal.classList.add("open");
  pauseModal.setAttribute("aria-hidden", "false");
  window.setTimeout(() => reason.focus(), 0);
}

async function refreshTeamPlayersFromGhl(forceFresh = true) {
  try {
    const freshParam = forceFresh ? "fresh=1&" : "";
    const response = await fetch(`/team/api/bootstrap?${freshParam}_=${Date.now()}`, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(result.error || `Refresh failed (${response.status}).`);
    }

    hydrateData(result.data || {});
    render();
  } catch (error) {
    console.warn("Unable to refresh player workflow from GHL:", error?.message || error);
  }
}

async function runWorkflowAction(workflowButton, action, reason = "") {
  const playerId = String(workflowButton.dataset.playerId || "");
  workflowButton.disabled = true;
  const originalText = workflowButton.textContent;
  const progressText = action === "complete" || action === "shortlist-complete" ? "Completing…" : action === "pause" ? "Pausing…" : action === "renew" ? "Renewing…" : "Unpausing…";
  workflowButton.textContent = progressText;
  try {
    const response = await fetch(`/team/api/player/${encodeURIComponent(playerId)}/workflow`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Update failed (${response.status}).`);

    const data = loadData();
    const player = [...(data.players || []), ...(data.completedPlayers || [])].find((item) => item?.id === playerId);
    if (player) {
      if (action === "shortlist-complete") {
        player.shortlistComplete = true;
      } else if (action === "complete") {
        player.programCompleted = true;
        player.programPaused = false;
        player.biweeklyResponses = [];
      } else if (action === "pause") {
        player.programPaused = true;
        player.pausePreviousStatus = player.playerStatus === "Extended" ? "Extended" : "Active";
        player.pauseStartedAt = player.pauseStartedAt || new Date().toISOString();
        player.playerStatus = result.playerStatus || "Pause";
        player.pauseReason = result.pauseReason || reason;
      } else if (action === "renew") {
        player.programCompleted = false;
      } else {
        player.programPaused = false;
        if (player.pauseStartedAt) {
          player.pauseHistory = [...(Array.isArray(player.pauseHistory) ? player.pauseHistory : []), {
            startedAt: player.pauseStartedAt,
            resumedAt: new Date().toISOString(),
            reason: player.pauseReason || ""
          }];
        }
        player.playerStatus = result.playerStatus || "Active";
        player.pauseStartedAt = "";
        player.pauseReason = "";
        player.pausePreviousStatus = "";
      }

      hydrateData(data);
    }
    currentPage = 1;
    render();

    if (action === "shortlist-complete") {
      void refreshTeamPlayersFromGhl();
    }
  } catch (error) {
    window.alert(error.message || "The GHL player workflow could not be updated.");
    workflowButton.disabled = false;
    workflowButton.textContent = originalText;
  }
}

pauseModal.querySelector("[data-cancel-player-pause]")?.addEventListener("click", closePauseModal);
pauseModal.addEventListener("click", (event) => { if (event.target === pauseModal) closePauseModal(); });
pauseModal.querySelector("#playerPauseForm")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const reason = String(pauseModal.querySelector("#playerPauseReason")?.value || "").trim();
  if (!reason || !pendingPauseButton) return;
  const button = pendingPauseButton;
  closePauseModal();
  await runWorkflowAction(button, "pause", reason);
});

table?.addEventListener("click", async (event) => {
  const partnerSummary = event.target.closest(".player-partner-dropdown > summary");
  if (partnerSummary) {
    const dropdown = partnerSummary.closest(".player-partner-dropdown");
    window.requestAnimationFrame(() => positionPartnerDropdown(dropdown));
    return;
  }

  const cvStatusOption = event.target.closest("[data-cv-status-option]");
  if (cvStatusOption) {
    const playerId = String(cvStatusOption.dataset.playerId || "");
    const statusMap = { own_cv: "Own CV", pending: "Pending" };
    const nextStatus = statusMap[String(cvStatusOption.dataset.cvStatusOption || "")];
    if (!playerId || !nextStatus) return;
    cvStatusOption.closest("details")?.removeAttribute("open");
    updatePlayer(playerId, { cvStatus: nextStatus });
    render();
    return;
  }

  const cvCompleteButton = event.target.closest("[data-cv-mark-complete]");
  if (cvCompleteButton) {
    const playerId = String(cvCompleteButton.dataset.playerId || "");
    if (!playerId) return;
    cvCompleteButton.disabled = true;
    updatePlayer(playerId, { cvStatus: "Complete" });
    render();
    return;
  }

  const profileCopyButton = event.target.closest("[data-copy-player-profile]");
  if (profileCopyButton) {
    const data = loadData();
    const id = String(profileCopyButton.dataset.copyPlayerProfile || "");
    const player = [...(data.players || []), ...(data.completedPlayers || [])].find((item) => item?.id === id);
    if (!player) return;
    const originalTitle = profileCopyButton.getAttribute("title") || "Copy";
    const originalLabel = profileCopyButton.getAttribute("aria-label") || "Copy profile";
    try {
      await copyText(profileCopyText(player));
      profileCopyButton.setAttribute("title", "Copied");
      profileCopyButton.setAttribute("aria-label", "Copied");
      profileCopyButton.classList.add("copy-success");
      window.setTimeout(() => {
        profileCopyButton.setAttribute("title", originalTitle);
        profileCopyButton.setAttribute("aria-label", originalLabel);
        profileCopyButton.classList.remove("copy-success");
      }, 1600);
    } catch (error) {
      console.error(error);
      window.prompt("Copy player profile:", profileCopyText(player));
    }
    return;
  }

  const workflowButton = event.target.closest("[data-player-workflow-action]");
  if (workflowButton) {
    const action = String(workflowButton.dataset.playerWorkflowAction || "");
    const playerName = String(workflowButton.dataset.playerName || "player");
    if (action === "shortlist-complete") {
      const data = loadData();
      const playerId = String(workflowButton.dataset.playerId || "");
      const player = [...(data.players || []), ...(data.completedPlayers || [])].find((item) => item?.id === playerId);
      const paymentError = onboardingPaymentCompletionError(player);
      if (paymentError) {
        window.alert(paymentError);
        return;
      }
      openShortlistCompleteModal(workflowButton);
      return;
    }
    if (action === "pause") {
      openPauseModal(workflowButton, playerName);
      return;
    }
    const confirmation = action === "complete"
      ? `Mark ${playerName} as completed in GHL?`
      : action === "renew"
        ? `Renew ${playerName}? This will remove the program_complete completion tag from GHL.`
        : `Unpause ${playerName} and resume their programme days?`;
    if (!window.confirm(confirmation)) return;
    await runWorkflowAction(workflowButton, action);
    return;
  }

  const approveVideoButton = event.target.closest("[data-video-admin-approve]");
  if (approveVideoButton) {
    const playerId = String(approveVideoButton.dataset.playerId || "");
    const playerName = String(approveVideoButton.dataset.playerName || "player");
    if (!playerId) return;
    if (!window.confirm(`Approve ${playerName}'s video and mark it ready for delivery to the player?`)) return;

    approveVideoButton.disabled = true;
    try {
      const response = await fetch(`/team/api/player/${encodeURIComponent(playerId)}/video-workflow`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || `Approval failed (${response.status}).`);

      const data = loadData();
      const player = [...(data.players || []), ...(data.completedPlayers || [])].find((item) => item?.id === playerId);
      if (player) {
        player.videoWorkflowTags = Array.isArray(result.videoWorkflowTags) ? result.videoWorkflowTags : player.videoWorkflowTags;
        hydrateData(data);
      }
      render();
      void refreshTeamPlayersFromGhl();
    } catch (error) {
      window.alert(error.message || "The video could not be approved in GHL.");
      render();
    }
    return;
  }

  const copyButton = event.target.closest("[data-copy-player-link]");
  if (!copyButton) return;

  const link = String(copyButton.dataset.copyPlayerLink || "").trim();
  const label = String(copyButton.dataset.copyPlayerLabel || "Link").trim();
  if (!link) return;

  const originalText = copyButton.textContent;
  try {
    await copyText(link);
    copyButton.textContent = "Copied";
    copyButton.classList.add("copy-success");
    window.setTimeout(() => {
      copyButton.textContent = originalText;
      copyButton.classList.remove("copy-success");
    }, 1600);
  } catch (error) {
    console.error(error);
    window.prompt(`Copy ${label} link:`, link);
  }
});

table?.addEventListener("change", async (event) => {
  const windowSelect = event.target.closest("[data-player-window]");
  if (windowSelect) {
    const playerId = String(windowSelect.dataset.playerId || "");
    const value = String(windowSelect.value || "").trim().toLowerCase();
    if (!playerId || !["single", "double"].includes(value)) return;

    const previousValue = String(windowSelect.dataset.savedValue || "").trim().toLowerCase();
    windowSelect.disabled = true;
    windowSelect.classList.remove("is-save-error");
    windowSelect.classList.add("is-saving");
    try {
      const response = await fetch(`/team/api/payments/${encodeURIComponent(playerId)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ window: value })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || "Unable to save Window.");

      const data = loadData();
      const player = [...(data.players || []), ...(data.completedPlayers || [])].find((item) => item?.id === playerId);
      if (player) {
        player.window = String(result.entry?.window || value);
        hydrateData(data);
      }
      windowSelect.dataset.savedValue = String(result.entry?.window || value);
      windowSelect.classList.remove("is-saving");
      windowSelect.classList.add("is-saved");
      window.setTimeout(() => windowSelect.classList.remove("is-saved"), 900);
    } catch (error) {
      if (previousValue && ["single", "double"].includes(previousValue)) windowSelect.value = previousValue;
      windowSelect.classList.remove("is-saving");
      windowSelect.classList.add("is-save-error");
      window.alert(error.message || "Unable to save Window.");
    } finally {
      windowSelect.disabled = false;
    }
    return;
  }

  const checkbox = event.target.closest("[data-player-partner]");
  if (!checkbox) return;
  const playerId = String(checkbox.dataset.playerId || "");
  const dropdown = checkbox.closest(".player-partner-dropdown");
  const selected = Array.from(dropdown?.querySelectorAll("[data-player-partner]:checked") || [])
    .map((input) => input.value);
  updatePlayer(playerId, { partners: selected });
  const summary = dropdown?.querySelector("summary");
  if (summary) {
    summary.innerHTML = `${escapeHtml(selected.length ? `${selected.length} selected` : "Select partners")} <span aria-hidden="true">▾</span>`;
  }
});

window.addEventListener("storage", render);
window.addEventListener("resize", positionOpenPartnerDropdowns);
window.addEventListener("scroll", positionOpenPartnerDropdowns, true);
document.querySelector(".team-player-table-wrap")?.addEventListener("scroll", positionOpenPartnerDropdowns);
render();