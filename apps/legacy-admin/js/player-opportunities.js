import { loadData, saveData } from "./data-store.js";

import {
  requireRole,
  wireShell,
  getSession,
  escapeHtml,
  badge,
  matchesSearch,
  wireSearch
} from "./common.js?v=5";

/* =========================================================
   PLAYER ACCESS AND PAGE SHELL
========================================================= */

await requireRole("player");
wireShell();

/* =========================================================
   SESSION AND PAGE ELEMENTS
========================================================= */

const session = getSession();

const gate = document.querySelector(
  "#playerOpportunityGate"
);

const requestList = document.querySelector(
  "#playerRequestList"
);

const modal = document.querySelector(
  "#applicationModal"
);

const form = document.querySelector(
  "#applicationForm"
);

const applicationMessage = document.querySelector(
  "#applicationMessage"
);

const applicationEligibilityMessage = document.querySelector(
  "#applicationEligibilityMessage"
);

const applicationRequestFields = document.querySelector(
  "#applicationRequestFields"
);

const closeApplicationButton = document.querySelector(
  "#closeApplication"
);

const playerRequestsTab = document.querySelector(
  "#playerRequestsTab"
);

const searchContainer = document.querySelector(
  ".player-opportunity-search"
);

const earliestTravelDateInput = document.querySelector(
  "#earliestTravelDate"
);

let searchTerm = "";
let lastFocusedElement = null;

/* =========================================================
   DATA HELPERS
========================================================= */

function ensureCollections(data) {
  const safeData =
    data && typeof data === "object"
      ? data
      : {};

  if (!Array.isArray(safeData.opportunities)) {
    safeData.opportunities = [];
  }

  if (!Array.isArray(safeData.applications)) {
    safeData.applications = [];
  }

  if (!Array.isArray(safeData.players)) {
    safeData.players = [];
  }

  /*
   * This supports signed players being moved out of the
   * active player list later.
   */
  if (!Array.isArray(safeData.completedPlayers)) {
    safeData.completedPlayers = [];
  }

  return safeData;
}

function getCurrentPlayer(data) {
  const sessionEmail = String(
    session?.email || ""
  )
    .trim()
    .toLowerCase();

  const allPlayers = [
    ...data.players,
    ...data.completedPlayers
  ];

  if (sessionEmail) {
    const playerByEmail = allPlayers.find(
      (player) =>
        String(player.email || "")
          .trim()
          .toLowerCase() === sessionEmail
    );

    if (playerByEmail) {
      return playerByEmail;
    }
  }

  /*
   * Keep the page resilient if the session does not contain
   * an email address.
   */
  return allPlayers[0] || null;
}

function isPlayerSigned(player) {
  if (!player) {
    return false;
  }

  const opportunityStatus = String(
    player.opportunityStatus || ""
  ).toLowerCase();

  const portalStatus = String(
    player.portalStatus || ""
  ).toLowerCase();

  const playerStatus = String(
    player.status || ""
  ).toLowerCase();

  return (
    opportunityStatus === "signed" ||
    portalStatus === "complete" ||
    playerStatus === "signed"
  );
}

function isPlayerFullyPaid(player) {
  return (
    String(player?.paymentStatus || "")
      .trim()
      .toLowerCase() === "fully paid"
  );
}

function hasAssetLink(value) {
  const raw = String(value || "").trim();
  return Boolean(raw && raw !== "#" && /^https?:\/\//i.test(raw));
}

function isCvReadyForOpportunity(player) {
  const status = String(player?.cvStatus || "").trim().toLowerCase();
  return ["approved", "complete", "completed", "own cv", "own-cv", "own_cv"].includes(status)
    || hasAssetLink(player?.cvUrl);
}

function isVideoReadyForOpportunity(player) {
  const status = String(player?.videoStatus || "").trim().toLowerCase();
  const tags = Array.isArray(player?.videoWorkflowTags)
    ? player.videoWorkflowTags.map((tag) => String(tag || "").trim().toLowerCase())
    : [];
  return ["approved", "complete", "completed"].includes(status)
    || tags.includes("vh_completed")
    || hasAssetLink(player?.videoUrl)
    || (String(player?.ownVideoMode || "") === "profile" && hasAssetLink(player?.ownVideoUrl));
}

function getOpportunityRequestIssues(player) {
  const issues = [];
  if (!isPlayerFullyPaid(player)) {
    issues.push(`Settle your remaining balance first. Current payment status: ${player?.paymentStatus || "Not recorded"}.`);
  }
  if (!isCvReadyForOpportunity(player)) {
    issues.push(`Complete your CV first. Current CV status: ${player?.cvStatus || "Not recorded"}.`);
  }
  if (!isVideoReadyForOpportunity(player)) {
    issues.push(`Complete your Video Highlights first. Current video status: ${player?.videoStatus || "Not recorded"}.`);
  }
  return issues;
}

function isOpportunityOpen(opportunity) {
  return (
    String(opportunity?.status || "")
      .trim()
      .toLowerCase() === "open"
  );
}

function formatDate(value) {
  if (!value) {
    return "Not recorded";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return escapeHtml(value);
  }

  return date.toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function setEarliestTravelMinimumDate() {
  if (!earliestTravelDateInput) {
    return;
  }

  const today = new Date();
  const year = today.getFullYear();
  const month = String(
    today.getMonth() + 1
  ).padStart(2, "0");
  const day = String(
    today.getDate()
  ).padStart(2, "0");

  earliestTravelDateInput.min =
    `${year}-${month}-${day}`;
}

/* =========================================================
   PLAYER REQUEST HISTORY
========================================================= */

function renderMyRequests(data, player) {
  if (!requestList) {
    return;
  }

  if (!player) {
    requestList.innerHTML = `
      <p class="muted">
        Player profile not found.
      </p>
    `;

    return;
  }

  const requests = data.applications
    .filter(
      (application) =>
        application.playerId === player.id
    )
    .sort((requestA, requestB) =>
      String(
        requestB.requestedAt ||
          requestB.id
      ).localeCompare(
        String(
          requestA.requestedAt ||
            requestA.id
        )
      )
    );

  requestList.innerHTML = requests.length
    ? requests
        .map((request) => {
          const opportunity =
            data.opportunities.find(
              (item) =>
                item.id ===
                request.opportunityId
            );

          const opportunityName =
            opportunity
              ? `${opportunity.country} · ${opportunity.division}`
              : request.opportunityName ||
                "Opportunity no longer available";

          const status =
            request.status ||
            "Pending review";

          return `
            <article class="opportunity-card request-card">
              <div class="toolbar">
                <div>
                  <h3>
                    ${escapeHtml(
                      opportunityName
                    )}
                  </h3>

                  <p class="muted">
                    Requested:
                    ${formatDate(
                      request.requestedAt
                    )}
                  </p>
                </div>

                ${badge(status)}
              </div>

              <div class="request-meta-grid">
                <div>
                  <span class="request-meta-label">
                    Earliest travel
                  </span>

                  <strong>
                    ${escapeHtml(
                      request.earliestTravelDate ||
                        "Not provided"
                    )}
                  </strong>
                </div>

                <div>
                  <span class="request-meta-label">
                    Request status
                  </span>

                  <strong>
                    ${escapeHtml(status)}
                  </strong>
                </div>
              </div>

              <p>
                <strong>Your travel notes:</strong>
                ${escapeHtml(
                  request.visaTravelDetails ||
                    "Not provided"
                )}
              </p>

              ${
                request.adminMessage
                  ? `
                      <div class="response-preview">
                        <strong>
                          Futxperform response:
                        </strong>

                        <p>
                          ${escapeHtml(
                            request.adminMessage
                          )}
                        </p>
                      </div>
                    `
                  : `
                      <div class="notice">
                        Your request is pending admin review.
                      </div>
                    `
              }
            </article>
          `;
        })
        .join("")
    : `
        <p class="muted">
          You have not requested an opportunity yet.
        </p>
      `;
}

/* =========================================================
   SIGNED PLAYER MESSAGE
========================================================= */

function renderSignedMessage(player) {
  if (!gate) {
    return;
  }

  if (searchContainer) {
    searchContainer.hidden = true;
  }

  gate.innerHTML = `
    <section class="card signed-player-message">
      <div class="notice">
        <h2>
          Congratulations! You've been signed!
        </h2>

        <p>
          We're happy that you've been signed!
          Thank you so much for joining our program!
        </p>

        ${
          player.signedAt
            ? `
                <p class="muted">
                  Completed:
                  ${formatDate(player.signedAt)}
                </p>
              `
            : ""
        }
      </div>
    </section>
  `;
}

/* =========================================================
   LIVE OPPORTUNITIES
========================================================= */

function renderLiveOpportunities(data, player) {
  if (!gate) {
    return;
  }

  if (searchContainer) {
    searchContainer.hidden = false;
  }

  if (!player) {
    gate.innerHTML = `
      <section class="card">
        <div class="notice">
          Player profile not found.
        </div>
      </section>
    `;

    return;
  }

  if (isPlayerSigned(player)) {
    renderSignedMessage(player);
    return;
  }

  const requestIssues = getOpportunityRequestIssues(player);

  const opportunities =
    data.opportunities.filter(
      (opportunity) =>
        isOpportunityOpen(opportunity) &&
        matchesSearch(
          [
            opportunity.country,
            opportunity.division,
            opportunity.offer,
            opportunity.requirements,
            opportunity.status
          ],
          searchTerm
        )
    );

  gate.innerHTML = opportunities.length
    ? `
        ${requestIssues.length ? `
          <div class="notice opportunity-request-readiness" role="status">
            <strong>You can browse all live opportunities.</strong>
            <p>Before you can request one, settle your balance and complete both your CV and Video Highlights.</p>
            <ul>${requestIssues.map((issue) => `<li>${escapeHtml(issue)}</li>`).join("")}</ul>
          </div>
        ` : `
          <div class="notice opportunity-request-readiness ready" role="status">
            <strong>You are ready to request opportunities.</strong>
            <p>Your payment, CV and Video Highlights are complete.</p>
          </div>
        `}
        <section class="grid grid-2">
          ${opportunities
            .map((opportunity) => {
              const existingRequest =
                data.applications.find(
                  (request) =>
                    request.playerId ===
                      player.id &&
                    request.opportunityId ===
                      opportunity.id
                );

              return `
                <article class="opportunity-card">
                  <div class="toolbar">
                    <h3>
                      ${escapeHtml(
                        opportunity.country
                      )}
                      ·
                      ${escapeHtml(
                        opportunity.division
                      )}
                    </h3>

                    ${badge(
                      opportunity.status ||
                        "Open"
                    )}
                  </div>

                  <p>
                    <strong>Offer:</strong>
                    ${escapeHtml(
                      opportunity.offer ||
                        "Not provided"
                    )}
                  </p>

                  <p>
                    <strong>
                      Requirements:
                    </strong>

                    ${escapeHtml(
                      opportunity.requirements ||
                        "Not provided"
                    )}
                  </p>

                  <button
                    class="btn ${
                      existingRequest
                        ? ""
                        : "btn-gold"
                    }"
                    type="button"
                    data-request-opportunity="${escapeHtml(
                      opportunity.id
                    )}"
                    ${
                      existingRequest
                        ? "disabled"
                        : ""
                    }
                  >
                    ${
                      existingRequest
                        ? "Request sent"
                        : "Request this opportunity"
                    }
                  </button>
                </article>
              `;
            })
            .join("")}
        </section>
      `
    : `
        <section class="card">
          <p class="muted">
            No matching live opportunities found.
          </p>
        </section>
      `;
}

/* =========================================================
   MAIN PAGE RENDER
========================================================= */

function render() {
  const data = ensureCollections(
    loadData()
  );

  const player = getCurrentPlayer(data);

  renderLiveOpportunities(
    data,
    player
  );

  renderMyRequests(
    data,
    player
  );
}

/* =========================================================
   MODAL MANAGEMENT
========================================================= */

function openApplicationModal(opportunityId, requestIssues = []) {
  if (!modal || !form) {
    return;
  }

  const opportunityIdInput =
    form.elements.namedItem(
      "opportunityId"
    );

  if (opportunityIdInput) {
    opportunityIdInput.value =
      opportunityId;
  }

  if (applicationMessage) {
    applicationMessage.textContent = "";
  }

  if (applicationEligibilityMessage) {
    if (requestIssues.length) {
      applicationEligibilityMessage.hidden = false;
      applicationEligibilityMessage.innerHTML = `
        <strong>Request unavailable</strong>
        <p>You can view this opportunity, but you cannot request it yet. Please complete the following first:</p>
        <ul>${requestIssues.map((issue) => `<li>${escapeHtml(issue)}</li>`).join("")}</ul>
      `;
    } else {
      applicationEligibilityMessage.hidden = true;
      applicationEligibilityMessage.innerHTML = "";
    }
  }

  if (applicationRequestFields) {
    applicationRequestFields.hidden = requestIssues.length > 0;
  }

  lastFocusedElement =
    document.activeElement;

  modal.classList.add("open");

  modal.setAttribute(
    "aria-hidden",
    "false"
  );

  const firstField = form.querySelector(
    "textarea, input:not([type='hidden']), select"
  );

  firstField?.focus();
}

function closeApplicationModal() {
  if (!modal || !form) {
    return;
  }

  modal.classList.remove("open");

  modal.setAttribute(
    "aria-hidden",
    "true"
  );

  form.reset();

  setEarliestTravelMinimumDate();

  if (applicationMessage) {
    applicationMessage.textContent = "";
  }

  if (applicationEligibilityMessage) {
    applicationEligibilityMessage.hidden = true;
    applicationEligibilityMessage.innerHTML = "";
  }

  if (applicationRequestFields) {
    applicationRequestFields.hidden = false;
  }

  if (
    lastFocusedElement instanceof HTMLElement
  ) {
    lastFocusedElement.focus();
  }

  lastFocusedElement = null;
}

/* =========================================================
   OPEN AN OPPORTUNITY REQUEST
========================================================= */

gate?.addEventListener(
  "click",
  (event) => {
    const requestButton =
      event.target.closest(
        "[data-request-opportunity]"
      );

    if (
      !requestButton ||
      requestButton.disabled
    ) {
      return;
    }

    const opportunityId =
      requestButton.dataset
        .requestOpportunity;

    if (!opportunityId) {
      return;
    }

    const currentData = ensureCollections(loadData());
    const player = getCurrentPlayer(currentData);
    const requestIssues = player ? getOpportunityRequestIssues(player) : ["Player profile not found."];

    openApplicationModal(
      opportunityId,
      requestIssues
    );
  }
);

/* =========================================================
   CLOSE THE REQUEST MODAL
========================================================= */

closeApplicationButton?.addEventListener(
  "click",
  closeApplicationModal
);

modal?.addEventListener(
  "click",
  (event) => {
    if (event.target === modal) {
      closeApplicationModal();
    }
  }
);

document.addEventListener(
  "keydown",
  (event) => {
    if (
      event.key === "Escape" &&
      modal?.classList.contains("open")
    ) {
      closeApplicationModal();
    }
  }
);

/* =========================================================
   SUBMIT AN OPPORTUNITY REQUEST
========================================================= */

form?.addEventListener(
  "submit",
  (event) => {
    event.preventDefault();

    const formData =
      new FormData(form);

    const currentData =
      ensureCollections(
        loadData()
      );

    const player =
      getCurrentPlayer(currentData);

    const opportunityId = String(
      formData.get("opportunityId") ||
        ""
    ).trim();

    const visaTravelDetails = String(
      formData.get(
        "visaTravelDetails"
      ) || ""
    ).trim();

    const earliestTravelDate = String(
      formData.get(
        "earliestTravelDate"
      ) || ""
    ).trim();

    if (!applicationMessage) {
      return;
    }

    if (!player) {
      applicationMessage.textContent =
        "Player profile not found.";

      return;
    }

    if (isPlayerSigned(player)) {
      applicationMessage.textContent =
        "Your player profile has already been marked as signed.";

      return;
    }

    const requestIssues = getOpportunityRequestIssues(player);
    if (requestIssues.length) {
      applicationMessage.textContent =
        "Before requesting an opportunity, settle your balance and complete your CV and Video Highlights.";

      return;
    }

    if (!opportunityId) {
      applicationMessage.textContent =
        "The selected opportunity could not be found.";

      return;
    }

    const opportunity =
      currentData.opportunities.find(
        (item) =>
          item.id === opportunityId
      );

    if (
      !opportunity ||
      !isOpportunityOpen(opportunity)
    ) {
      applicationMessage.textContent =
        "This opportunity is no longer available.";

      return;
    }

    if (
      !visaTravelDetails ||
      !earliestTravelDate
    ) {
      applicationMessage.textContent =
        "Please complete all required fields.";

      return;
    }

    const duplicate =
      currentData.applications.some(
        (request) =>
          request.playerId ===
            player.id &&
          request.opportunityId ===
            opportunityId
      );

    if (duplicate) {
      applicationMessage.textContent =
        "You have already requested this opportunity.";

      return;
    }

    currentData.applications.push({
      id: `a${Date.now()}`,

      playerId: player.id,

      opportunityId,

      /*
       * Save the opportunity name so the request can still
       * be identified if the opportunity is later deleted.
       */
      opportunityName:
        `${opportunity.country} · ${opportunity.division}`,

      wantsToApply: "Yes",

      visaTravelDetails,

      earliestTravelDate,

      status: "Pending review",

      requestedAt:
        new Date().toISOString(),

      adminDecision: "",

      adminMessage: "",

      reminderOpen: false
    });

    saveData(currentData);

    applicationMessage.textContent =
      "Your request has been sent to the Futxperform team.";

    window.setTimeout(() => {
      closeApplicationModal();
      render();

      /*
       * Open Opportunity Requests after a successful request.
       */
      playerRequestsTab?.click();
    }, 900);
  }
);

/* =========================================================
   OPPORTUNITY SEARCH
========================================================= */

wireSearch({
  inputId:
    "playerOpportunitySearch",

  buttonId:
    "playerOpportunitySearchButton",

  clearId:
    "playerOpportunitySearchClear",

  onSearch: (value) => {
    searchTerm = String(
      value || ""
    ).trim();

    render();
  }
});

/* =========================================================
   REFRESH WHEN DATA CHANGES IN ANOTHER TAB
========================================================= */

window.addEventListener(
  "storage",
  () => {
    render();
  }
);

/* =========================================================
   INITIAL PAGE LOAD
========================================================= */

setEarliestTravelMinimumDate();
render();