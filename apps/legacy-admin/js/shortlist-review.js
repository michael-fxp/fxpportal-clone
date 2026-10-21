import {
  loadData,
  updatePlayer
} from "./data-store.js";

import {
  requireRole,
  wireShell,
  escapeHtml,
  linkOrDash,
  badge,
  matchesSearch,
  wireSearch
} from "./common.js?v=4";

/* =========================================================
   PAGE ACCESS
========================================================= */

await requireRole("team");
wireShell();

/* =========================================================
   PAGE ELEMENTS AND STATE
========================================================= */

const table = document.querySelector(
  "#shortlistTable"
);

const copyMessage = document.querySelector(
  "#shortlistCopyMessage"
);

let searchTerm = "";

/* =========================================================
   DATA HELPERS
========================================================= */

function ensureCollections(data) {
  const safeData =
    data && typeof data === "object"
      ? data
      : {};

  if (!Array.isArray(safeData.players)) {
    safeData.players = [];
  }

  return safeData;
}

function formatPositions(positions) {
  if (Array.isArray(positions)) {
    return positions.length
      ? positions.join(", ")
      : "—";
  }

  const value = String(
    positions || ""
  ).trim();

  return value || "—";
}

/* =========================================================
   LINK AND COPY BUTTONS
========================================================= */

function linkWithCopyButton(
  url,
  linkLabel,
  copyLabel
) {
  const cleanUrl = String(
    url || ""
  ).trim();

  if (!cleanUrl) {
    return "—";
  }

  /*
   * Encode the URL before putting it into a data attribute.
   * It will be decoded when the Copy button is clicked.
   */
  const encodedUrl =
    encodeURIComponent(cleanUrl);

  return `
    <div class="shortlist-link-actions">
      ${linkOrDash(cleanUrl, linkLabel)}

      <button
        class="btn btn-small shortlist-copy-button"
        type="button"
        data-copy-link="${escapeHtml(encodedUrl)}"
        data-copy-label="${escapeHtml(copyLabel)}"
        aria-label="Copy ${escapeHtml(copyLabel)} link"
      >
        Copy
      </button>
    </div>
  `;
}

/* =========================================================
   RENDER SHORTLIST TABLE
========================================================= */

function render() {
  if (!table) {
    return;
  }

  const data = ensureCollections(
    loadData()
  );

  const players = data.players.filter(
    (player) =>
      ["Submitted", "Approved"].includes(
        player.shortlistStatus
      ) &&
      matchesSearch(
        [
          player.name,
          player.passportCountry,
          player.passportRegion,
          player.visa,
          player.positions,
          player.shortlistStatus
        ],
        searchTerm
      )
  );

  table.innerHTML = players.length
    ? players
        .map(
          (player) => `
            <tr>
              <td>
                ${escapeHtml(
                  player.name ||
                    "Unnamed player"
                )}
              </td>

              <td>
                ${escapeHtml(
                  player.passportCountry ||
                    "Not recorded"
                )}
                (${escapeHtml(
                  player.passportRegion ||
                    "Not recorded"
                )})
              </td>

              <td>
                ${escapeHtml(
                  player.visa ||
                    "Not recorded"
                )}
              </td>

              <td>
                ${escapeHtml(
                  formatPositions(
                    player.positions
                  )
                )}
              </td>

              <td>
                ${linkWithCopyButton(
                  player.cvUrl,
                  "View CV",
                  "CV"
                )}
              </td>

              <td>
                ${linkWithCopyButton(
                  player.videoUrl,
                  "View video",
                  "video"
                )}
              </td>

              <td>
                ${linkWithCopyButton(
                  player.tmUrl,
                  "View TM",
                  "Transfermarkt"
                )}
              </td>

              <td>
                ${badge(
                  player.shortlistApproved
                    ? "Approved"
                    : player.shortlistStatus
                )}
              </td>

              <td>
                <button
                  class="btn btn-gold btn-small"
                  type="button"
                  data-approve="${escapeHtml(
                    player.id
                  )}"
                  ${
                    player.shortlistApproved
                      ? "disabled"
                      : ""
                  }
                >
                  ${
                    player.shortlistApproved
                      ? "Approved"
                      : "Approve"
                  }
                </button>
              </td>
            </tr>
          `
        )
        .join("")
    : `
        <tr>
          <td colspan="9">
            No matching shortlist submissions.
          </td>
        </tr>
      `;
}

/* =========================================================
   COPY TO CLIPBOARD
========================================================= */

async function copyTextToClipboard(text) {
  /*
   * Clipboard API normally works on HTTPS sites and
   * localhost.
   */
  if (
    navigator.clipboard &&
    window.isSecureContext
  ) {
    await navigator.clipboard.writeText(
      text
    );

    return;
  }

  /*
   * Fallback for browsers where navigator.clipboard
   * is unavailable.
   */
  const temporaryInput =
    document.createElement("textarea");

  temporaryInput.value = text;
  temporaryInput.setAttribute(
    "readonly",
    ""
  );

  temporaryInput.style.position =
    "fixed";
  temporaryInput.style.opacity = "0";
  temporaryInput.style.pointerEvents =
    "none";

  document.body.appendChild(
    temporaryInput
  );

  temporaryInput.select();
  temporaryInput.setSelectionRange(
    0,
    temporaryInput.value.length
  );

  const copied =
    document.execCommand("copy");

  temporaryInput.remove();

  if (!copied) {
    throw new Error(
      "The link could not be copied."
    );
  }
}

function showCopySuccess(
  button,
  label
) {
  const originalText =
    button.textContent;

  button.textContent = "Copied";
  button.disabled = true;

  if (copyMessage) {
    copyMessage.textContent =
      `${label} link copied to the clipboard.`;
  }

  window.setTimeout(() => {
    button.textContent =
      originalText || "Copy";

    button.disabled = false;
  }, 1500);
}

function showCopyError(
  button,
  label
) {
  button.textContent = "Try again";

  if (copyMessage) {
    copyMessage.textContent =
      `${label} link could not be copied.`;
  }

  window.setTimeout(() => {
    button.textContent = "Copy";
  }, 1800);
}

/* =========================================================
   TABLE BUTTON ACTIONS
========================================================= */

table?.addEventListener(
  "click",
  async (event) => {
    const copyButton =
      event.target.closest(
        "[data-copy-link]"
      );

    if (copyButton) {
      const encodedUrl =
        copyButton.dataset.copyLink || "";

      const copyLabel =
        copyButton.dataset.copyLabel ||
        "File";

      let url = "";

      try {
        url = decodeURIComponent(
          encodedUrl
        );
      } catch {
        url = encodedUrl;
      }

      if (!url) {
        showCopyError(
          copyButton,
          copyLabel
        );

        return;
      }

      try {
        await copyTextToClipboard(
          url
        );

        showCopySuccess(
          copyButton,
          copyLabel
        );
      } catch (error) {
        console.error(
          "Unable to copy shortlist link.",
          error
        );

        showCopyError(
          copyButton,
          copyLabel
        );
      }

      return;
    }

    const approveButton =
      event.target.closest(
        "[data-approve]"
      );

    if (!approveButton) {
      return;
    }

    const playerId =
      approveButton.dataset.approve;

    if (!playerId) {
      return;
    }

    updatePlayer(playerId, {
      shortlistStatus: "Approved",
      shortlistApproved: true
    });

    render();
  }
);

/* =========================================================
   SEARCH
========================================================= */

wireSearch({
  inputId: "shortlistSearch",

  buttonId:
    "shortlistSearchButton",

  clearId:
    "shortlistSearchClear",

  onSearch: (value) => {
    searchTerm = String(
      value || ""
    ).trim();

    render();
  }
});

/* =========================================================
   INITIAL RENDER
========================================================= */

render();