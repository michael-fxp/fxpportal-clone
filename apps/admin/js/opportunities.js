import { loadData, hydrateData } from "./data-store.js?v=5";

import {
  requireRole,
  wireShell,
  escapeHtml,
  badge,
  matchesSearch,
  wireSearch
} from "./common.js?v=4";

/* =========================================================
   PAGE ACCESS AND SHELL
========================================================= */

await requireRole("team");
wireShell();

/* =========================================================
   ADMIN RESPONSE OPTIONS
========================================================= */

const RESPONSE_OPTIONS = {
  "not-qualified": {
    status: "Not qualified",
    message:
      "Sorry, we've reviewed your profile, but you are not qualified for this opportunity."
  },

  "profile-submitted": {
    status: "Profile submitted",
    message:
      "We've already submitted your profile for this opportunity. We'll send you an update if we hear back from them."
  },

  discord: {
    status: "Discord discussion",
    message:
      "We'll contact you through Discord to discuss this further."
  }
};

/* =========================================================
   ELEMENTS
========================================================= */

const form = document.querySelector("#opportunityForm");

const opportunityList = document.querySelector(
  "#adminOpportunityList"
);

const requestList = document.querySelector(
  "#adminRequestList"
);

const requestTabCount = document.querySelector(
  "#requestTabCount"
);

const tabButtons = Array.from(
  document.querySelectorAll("[data-opportunity-tab]")
);

const postPanel = document.querySelector("#postPanel");
const livePanel = document.querySelector("#livePanel");
const requestsPanel = document.querySelector("#requestsPanel");

const searchInput = document.querySelector(
  "#adminOpportunitySearch"
);

const TAB_STORAGE_KEY =
  "team-opportunities-active-tab";

const VALID_TABS = new Set([
  "post",
  "live",
  "requests"
]);

const tabPanels = {
  post: postPanel,
  live: livePanel,
  requests: requestsPanel
};

let searchTerm = "";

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

  return safeData;
}

async function saveOpportunityData(data, { opportunities = false, applications = false } = {}) {
  const safeData = ensureCollections(data);
  const payload = {};
  if (opportunities) payload.opportunities = safeData.opportunities;
  if (applications) payload.applications = safeData.applications;
  const response = await fetch("/team/api/opportunities/sync", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.error || "Unable to save opportunity changes.");
  }
  hydrateData(safeData);
  return safeData;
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

/* =========================================================
   TAB MANAGEMENT
========================================================= */

function normalizeTabName(tabName) {
  const normalized = String(
    tabName || ""
  ).toLowerCase();

  return VALID_TABS.has(normalized)
    ? normalized
    : "post";
}

function getSavedTab() {
  try {
    const savedTab = sessionStorage.getItem(
      TAB_STORAGE_KEY
    );

    return VALID_TABS.has(savedTab)
      ? savedTab
      : null;
  } catch (error) {
    console.warn(
      "Unable to read the saved opportunity tab.",
      error
    );

    return null;
  }
}

function saveSelectedTab(tabName) {
  try {
    sessionStorage.setItem(
      TAB_STORAGE_KEY,
      tabName
    );
  } catch (error) {
    console.warn(
      "Unable to save the selected opportunity tab.",
      error
    );
  }
}

function updateTabUrl(tabName) {
  const url = new URL(window.location.href);

  if (tabName === "post") {
    url.hash = "";
  } else {
    url.hash = tabName;
  }

  window.history.replaceState(
    null,
    "",
    `${url.pathname}${url.search}${url.hash}`
  );
}

function setActiveTab(
  requestedTabName,
  options = {}
) {
  const {
    updateUrl = true,
    focusTab = false
  } = options;

  const tabName = normalizeTabName(
    requestedTabName
  );

  Object.entries(tabPanels).forEach(
    ([panelName, panel]) => {
      if (!panel) {
        return;
      }

      const isActive =
        panelName === tabName;

      panel.hidden = !isActive;

      panel.classList.toggle(
        "active",
        isActive
      );
    }
  );

  tabButtons.forEach((button) => {
    const isActive =
      button.dataset.opportunityTab ===
      tabName;

    button.classList.toggle(
      "active",
      isActive
    );

    button.setAttribute(
      "aria-selected",
      String(isActive)
    );

    button.tabIndex = isActive ? 0 : -1;

    if (isActive && focusTab) {
      button.focus();
    }
  });

  saveSelectedTab(tabName);

  if (updateUrl) {
    updateTabUrl(tabName);
  }

  /*
   * Refresh the information whenever its tab
   * is opened.
   */
  if (tabName === "live") {
    renderOpportunities();
  }

  if (tabName === "requests") {
    renderRequests();
  }
}

function getInitialTab() {
  const hashTab = window.location.hash
    .replace("#", "")
    .trim()
    .toLowerCase();

  if (VALID_TABS.has(hashTab)) {
    return hashTab;
  }

  return getSavedTab() || "post";
}

function wireOpportunityTabs() {
  tabButtons.forEach(
    (button, buttonIndex) => {
      button.addEventListener(
        "click",
        () => {
          setActiveTab(
            button.dataset.opportunityTab
          );
        }
      );

      button.addEventListener(
        "keydown",
        (event) => {
          let nextIndex = buttonIndex;

          if (
            event.key === "ArrowRight" ||
            event.key === "ArrowDown"
          ) {
            nextIndex =
              (buttonIndex + 1) %
              tabButtons.length;
          } else if (
            event.key === "ArrowLeft" ||
            event.key === "ArrowUp"
          ) {
            nextIndex =
              (
                buttonIndex -
                1 +
                tabButtons.length
              ) % tabButtons.length;
          } else if (event.key === "Home") {
            nextIndex = 0;
          } else if (event.key === "End") {
            nextIndex =
              tabButtons.length - 1;
          } else {
            return;
          }

          event.preventDefault();

          const nextButton =
            tabButtons[nextIndex];

          if (!nextButton) {
            return;
          }

          setActiveTab(
            nextButton.dataset.opportunityTab,
            {
              focusTab: true
            }
          );
        }
      );
    }
  );
}

/* =========================================================
   LIVE OPPORTUNITIES
========================================================= */

function renderOpportunities() {
  if (!opportunityList) {
    return;
  }

  const data = ensureCollections(
    loadData()
  );

  const opportunities =
    data.opportunities.filter((item) =>
      matchesSearch(
        [
          item.country,
          item.division,
          item.offer,
          item.requirements,
          item.status
        ],
        searchTerm
      )
    );

  opportunityList.innerHTML =
    opportunities.length
      ? opportunities
          .map(
            (item) => `
              <article class="opportunity-card">
                <div class="toolbar">
                  <div>
                    <h3>
                      ${escapeHtml(item.country)}
                      ·
                      ${escapeHtml(item.division)}
                    </h3>

                    ${badge(
                      item.status || "Open"
                    )}
                  </div>

                  <button
                    class="btn btn-danger btn-small"
                    type="button"
                    data-delete="${escapeHtml(
                      item.id
                    )}"
                  >
                    Delete
                  </button>
                </div>

                <p>
                  <strong>Offer:</strong>
                  ${escapeHtml(
                    item.offer ||
                      "Not provided"
                  )}
                </p>

                <p>
                  <strong>Requirements:</strong>
                  ${escapeHtml(
                    item.requirements ||
                      "Not provided"
                  )}
                </p>
              </article>
            `
          )
          .join("")
      : `
          <p class="muted">
            No matching live opportunities found.
          </p>
        `;
}

/* =========================================================
   OPPORTUNITY REQUESTS
========================================================= */

function updateRequestCount(requests) {
  if (!requestTabCount) {
    return;
  }

  const pendingCount = requests.filter(
    (request) =>
      !request.adminDecision
  ).length;

  requestTabCount.textContent =
    String(pendingCount);

  requestTabCount.classList.toggle(
    "has-pending",
    pendingCount > 0
  );

  requestTabCount.setAttribute(
    "aria-label",
    `${pendingCount} pending opportunity ${
      pendingCount === 1
        ? "request"
        : "requests"
    }`
  );
}

function renderRequests() {
  if (!requestList) {
    return;
  }

  const data = ensureCollections(
    loadData()
  );

  const requests = [
    ...data.applications
  ].sort((requestA, requestB) =>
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

  updateRequestCount(requests);

  requestList.innerHTML =
    requests.length
      ? requests
          .map((request) => {
            const player =
              data.players.find(
                (item) =>
                  item.id ===
                  request.playerId
              );

            const opportunity =
              data.opportunities.find(
                (item) =>
                  item.id ===
                  request.opportunityId
              );

            const selectedDecision =
              request.adminDecision || "";

            const status =
              request.status ||
              "Pending review";

            const opportunityTitle =
              opportunity
                ? `${opportunity.country} · ${opportunity.division}`
                : "Deleted opportunity";

            return `
              <article class="opportunity-card request-card">
                <div class="toolbar">
                  <div>
                    <h3>
                      ${escapeHtml(
                        player?.name ||
                          "Unknown player"
                      )}
                    </h3>

                    <p class="request-email">
                      ${escapeHtml(
                        player?.email ||
                          "No email available"
                      )}
                    </p>
                  </div>

                  ${badge(status)}
                </div>

                <div class="request-meta-grid">
                  <div>
                    <span class="request-meta-label">
                      Opportunity
                    </span>

                    <strong>
                      ${escapeHtml(
                        opportunityTitle
                      )}
                    </strong>
                  </div>

                  <div>
                    <span class="request-meta-label">
                      Requested
                    </span>

                    <strong>
                      ${formatDate(
                        request.requestedAt
                      )}
                    </strong>
                  </div>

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
                </div>

                <p>
                  <strong>
                    Visa/travel details:
                  </strong>

                  ${escapeHtml(
                    request.visaTravelDetails ||
                      "Not provided"
                  )}
                </p>

                <div class="field">
                  <label
                    for="response-${escapeHtml(
                      request.id
                    )}"
                  >
                    Admin response
                  </label>

                  <select
                    id="response-${escapeHtml(
                      request.id
                    )}"
                    data-response-select="${escapeHtml(
                      request.id
                    )}"
                  >
                    <option value="">
                      Select a response
                    </option>

                    <option
                      value="not-qualified"
                      ${
                        selectedDecision ===
                        "not-qualified"
                          ? "selected"
                          : ""
                      }
                    >
                      Sorry, the player is not qualified
                    </option>

                    <option
                      value="profile-submitted"
                      ${
                        selectedDecision ===
                        "profile-submitted"
                          ? "selected"
                          : ""
                      }
                    >
                      Profile has already been submitted
                    </option>

                    <option
                      value="discord"
                      ${
                        selectedDecision ===
                        "discord"
                          ? "selected"
                          : ""
                      }
                    >
                      Contact through Discord
                    </option>
                  </select>
                </div>

                <div class="request-actions">
                  ${!request.adminDecision && request.status !== "In Review" ? `<button class="btn" type="button" data-mark-in-review="${escapeHtml(request.id)}">Mark In Review</button>` : ""}
                  <button
                    class="btn btn-gold"
                    type="button"
                    data-save-response="${escapeHtml(
                      request.id
                    )}"
                  >
                    Save response
                  </button>

                  ${
                    request.adminDecision ===
                      "profile-submitted" &&
                    request.reminderOpen !== false
                      ? `
                          <span class="status status-profile-submitted">
                            Dashboard reminder active
                          </span>
                        `
                      : ""
                  }
                </div>

                <p
                  class="message"
                  data-request-message="${escapeHtml(
                    request.id
                  )}"
                  aria-live="polite"
                ></p>

                ${
                  request.adminMessage
                    ? `
                        <div class="response-preview">
                          <strong>
                            Current player message:
                          </strong>

                          <p>
                            ${escapeHtml(
                              request.adminMessage
                            )}
                          </p>
                        </div>
                      `
                    : ""
                }
              </article>
            `;
          })
          .join("")
      : `
          <p class="muted">
            No player opportunity requests have been submitted yet.
          </p>
        `;
}

/* =========================================================
   POST A NEW OPPORTUNITY
========================================================= */

form?.addEventListener(
  "submit",
  async (event) => {
    event.preventDefault();

    const formData =
      new FormData(form);

    const country = String(
      formData.get("country") || ""
    ).trim();

    const division = String(
      formData.get("division") || ""
    ).trim();

    const offer = String(
      formData.get("offer") || ""
    ).trim();

    const requirements = String(
      formData.get("requirements") ||
        ""
    ).trim();

    if (
      !country ||
      !division ||
      !offer ||
      !requirements
    ) {
      window.alert(
        "Please complete all opportunity fields."
      );

      return;
    }

    const data = ensureCollections(
      loadData()
    );

    data.opportunities.unshift({
      id: `o${Date.now()}`,
      country,
      division,
      offer,
      requirements,
      status: "Open",
      createdAt:
        new Date().toISOString()
    });

    const submitButton = form.querySelector('[type="submit"]');
    const originalButtonText = submitButton?.textContent || "Post Opportunity";

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Posting...";
    }

    try {
      await saveOpportunityData(data, { opportunities: true });
    } catch (error) {
      console.error("Opportunity could not be saved:", error);
      window.alert(
        "The opportunity could not be saved. Please check your connection and try again."
      );

      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = originalButtonText;
      }

      return;
    }

    form.reset();

    /*
     * Clear an existing search so the newly
     * posted opportunity is visible.
     */
    searchTerm = "";

    if (searchInput) {
      searchInput.value = "";
    }

    renderOpportunities();

    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = originalButtonText;
    }

    /*
     * Automatically open Live Opportunities
     * after a new opportunity is posted.
     */
    setActiveTab("live");
  }
);

/* =========================================================
   DELETE A LIVE OPPORTUNITY
========================================================= */

opportunityList?.addEventListener(
  "click",
  async (event) => {
    const deleteButton =
      event.target.closest(
        "[data-delete]"
      );

    if (!deleteButton) {
      return;
    }

    const opportunityId =
      deleteButton.dataset.delete;

    if (!opportunityId) {
      return;
    }

    const confirmed =
      window.confirm(
        "Delete this live opportunity? Player request history will be kept on each player profile."
      );

    if (!confirmed) {
      return;
    }

    const data = ensureCollections(
      loadData()
    );

    data.opportunities =
      data.opportunities.filter(
        (item) =>
          item.id !== opportunityId
      );

    try {
      await saveOpportunityData(data, { opportunities: true });
      renderOpportunities();
      renderRequests();
    } catch (error) {
      console.error("Opportunity could not be deleted:", error);
      window.alert(error.message || "The opportunity could not be deleted. Please try again.");
    }
  }
);

/* =========================================================
   SAVE AN ADMIN RESPONSE
========================================================= */

function findRequestElement(
  attributeName,
  requestId
) {
  if (!requestList) {
    return null;
  }

  return Array.from(
    requestList.querySelectorAll(
      `[${attributeName}]`
    )
  ).find(
    (element) =>
      element.getAttribute(
        attributeName
      ) === requestId
  );
}

requestList?.addEventListener(
  "click",
  async (event) => {
    const reviewButton = event.target.closest("[data-mark-in-review]");
    if (reviewButton) {
      const data = ensureCollections(loadData());
      const request = data.applications.find((item) => item.id === reviewButton.dataset.markInReview);
      if (!request || request.adminDecision) return;
      request.status = "In Review";
      request.reviewStartedAt = new Date().toISOString();
      reviewButton.disabled = true;
      try {
        await saveOpportunityData(data, { applications: true });
        renderRequests();
      } catch (error) {
        reviewButton.disabled = false;
        window.alert(error.message || "The request could not be updated. Please try again.");
      }
      return;
    }
    const saveButton =
      event.target.closest(
        "[data-save-response]"
      );

    if (!saveButton) {
      return;
    }

    const requestId =
      saveButton.dataset.saveResponse;

    if (!requestId) {
      return;
    }

    const select =
      findRequestElement(
        "data-response-select",
        requestId
      );

    const messageTarget =
      findRequestElement(
        "data-request-message",
        requestId
      );

    const decision =
      select?.value || "";

    if (
      !decision ||
      !RESPONSE_OPTIONS[decision]
    ) {
      if (messageTarget) {
        messageTarget.textContent =
          "Choose a response before saving.";
      }

      return;
    }

    const data = ensureCollections(
      loadData()
    );

    const request =
      data.applications.find(
        (item) =>
          item.id === requestId
      );

    if (!request) {
      if (messageTarget) {
        messageTarget.textContent =
          "This request could not be found.";
      }

      return;
    }

    const response =
      RESPONSE_OPTIONS[decision];

    request.adminDecision = decision;
    request.adminMessage =
      response.message;
    request.status = response.status;
    request.respondedAt =
      new Date().toISOString();

    request.reminderOpen =
      decision ===
      "profile-submitted";

    saveButton.disabled = true;
    if (messageTarget) messageTarget.textContent = "Saving…";
    try {
      await saveOpportunityData(data, { applications: true });
      renderRequests();
    } catch (error) {
      saveButton.disabled = false;
      if (messageTarget) messageTarget.textContent = error.message || "The response could not be saved. Please try again.";
    }
  }
);

/* =========================================================
   LIVE OPPORTUNITY SEARCH
========================================================= */

wireSearch({
  inputId: "adminOpportunitySearch",

  buttonId:
    "adminOpportunitySearchButton",

  clearId:
    "adminOpportunitySearchClear",

  onSearch: (value) => {
    searchTerm = String(
      value || ""
    ).trim();

    renderOpportunities();
  }
});

/* =========================================================
   INITIAL PAGE LOAD
========================================================= */

wireOpportunityTabs();

renderOpportunities();
renderRequests();

setActiveTab(
  getInitialTab(),
  {
    updateUrl: false
  }
);
