import {
  loadData,
  updatePlayer
} from "./data-store.js?v=8";

import {
  requireRole,
  wireShell,
  escapeHtml,
  linkOrDash,
  badge,
  matchesSearch,
  wireSearch
} from "./common.js?v=4";

await requireRole("team");
wireShell();

const table = document.querySelector(
  "#videoReviewTable"
);

let searchTerm = "";

/* =========================================================
   HELPERS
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

function getSafeUrl(value) {
  const link = String(value || "").trim();

  if (!link || link === "#") {
    return "";
  }

  try {
    const url = new URL(
      link,
      window.location.href
    );

    if (
      url.protocol !== "https:" &&
      url.protocol !== "http:"
    ) {
      return "";
    }

    return url.href;
  } catch {
    return "";
  }
}

function hasFinishedShortlist(player) {
  const status = String(player.shortlistStatus || "").trim().toLowerCase();
  return Boolean(player.shortlistComplete) ||
    Boolean(player.shortlistApproved) ||
    ["submitted", "approved", "complete", "completed"].includes(status);
}

function getPlayerResponse(player) {
  const decision = String(
    player.revisionDecision || ""
  ).trim();

  return decision || "Awaiting response";
}

/* =========================================================
   RENDER
========================================================= */

function render() {
  if (!table) {
    return;
  }

  const data = ensureCollections(
    loadData()
  );

  const players = data.players.filter(
    (player) => {
      const hasEnteredVideoWorkflow =
        Boolean(getSafeUrl(player.ownVideoUrl || player.driveUrl || player.sourceVideoUrl || player.videoUrl)) ||
        !["", "not submitted", "not started"].includes(
          String(player.videoStatus || "").trim().toLowerCase()
        );

      return !hasFinishedShortlist(player) && hasEnteredVideoWorkflow && matchesSearch(
        [
          player.name,
          player.email,
          player.videoStatus,
          player.revisionDecision,
          player.revisionNotes,
          player.ownVideoMode,
          player.ownVideoAssessmentStatus
        ],
        searchTerm
      );
    }
  );

  table.innerHTML = players.length
    ? players
        .map((player) => {
          const sourceVideo =
            getSafeUrl(
              player.ownVideoUrl ||
                player.driveUrl ||
                player.sourceVideoUrl ||
                player.videoUrl
            );

          const finishedVideo =
            getSafeUrl(player.editorLink);

          const playerResponse =
            getPlayerResponse(player);

          return `
            <tr>
              <td>
                <strong>
                  ${escapeHtml(
                    player.name ||
                      "Unnamed player"
                  )}
                </strong>

                <div class="muted">
                  ${escapeHtml(
                    player.email || ""
                  )}
                </div>
              </td>

              <td>
                ${linkOrDash(
                  sourceVideo,
                  player.ownVideoUrl ? "Open video" : "Open Drive"
                )}
                ${player.ownVideoMode === "assessment" ? `<div class="muted table-subline">${escapeHtml(player.ownVideoAssessmentStatus || "Pending assessment")}</div>` : ""}
              </td>

              <td>
                <div class="video-link-editor">
                  <input
                    type="url"
                    value="${escapeHtml(
                      finishedVideo
                    )}"
                    placeholder="https://..."
                    data-editor-link="${escapeHtml(
                      player.id
                    )}"
                    aria-label="Finished video link for ${escapeHtml(
                      player.name
                    )}"
                  >

                  ${
                    finishedVideo
                      ? `
                          <a
                            class="text-link"
                            href="${escapeHtml(
                              finishedVideo
                            )}"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            View current
                          </a>
                        `
                      : ""
                  }
                </div>
              </td>

              <td>
                ${badge(
                  player.videoStatus ||
                    "Not started"
                )}
              </td>

              <td>
                <div class="video-review-response">
                  ${badge(playerResponse)}
                </div>
              </td>

              <td>
                ${
                  player.revisionNotes
                    ? `
                        <div class="revision-notes-preview">
                          ${escapeHtml(
                            player.revisionNotes
                          )}
                        </div>
                      `
                    : '<span class="muted">—</span>'
                }
              </td>

              <td>
                <div class="workflow-actions">
                  ${player.ownVideoMode === "assessment" && String(player.ownVideoAssessmentStatus || "").toLowerCase() !== "approved" ? `
                    <button class="btn btn-gold btn-small" type="button" data-approve-own-video="${escapeHtml(player.id)}">Approve own video</button>
                  ` : ""}
                  <button
                    class="btn btn-gold btn-small"
                    type="button"
                    data-save-finished-video="${escapeHtml(player.id)}"
                  >${finishedVideo ? "Send updated video" : "Send to player"}</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join("")
    : `
        <tr>
          <td colspan="7">
            No matching players found.
          </td>
        </tr>
      `;
}

/* =========================================================
   SAVE FINISHED VIDEO
========================================================= */

table?.addEventListener(
  "click",
  (event) => {
    const approveOwnButton = event.target.closest("[data-approve-own-video]");
    if (approveOwnButton) {
      const playerId = approveOwnButton.dataset.approveOwnVideo;
      const player = ensureCollections(loadData()).players.find((item) => item.id === playerId);
      const ownVideoUrl = getSafeUrl(player?.ownVideoUrl || player?.sourceVideoUrl);
      if (!player || !ownVideoUrl) {
        window.alert("The player's submitted video link could not be found.");
        return;
      }
      if (!window.confirm("Approve this video for the player's profile and opportunities?")) return;
      updatePlayer(playerId, {
        videoStatus: "Approved",
        videoUrl: ownVideoUrl,
        ownVideoAssessmentStatus: "Approved",
        revisionDecision: "Approved",
        playerVideoRespondedAt: new Date().toISOString()
      });
      render();
      window.alert("The player's own video has been approved and added to their profile.");
      return;
    }

    const button = event.target.closest(
      "[data-save-finished-video]"
    );

    if (!button) {
      return;
    }

    const playerId =
      button.dataset.saveFinishedVideo;

    const input = table.querySelector(
      `[data-editor-link="${CSS.escape(
        playerId
      )}"]`
    );

    const enteredLink = String(
      input?.value || ""
    ).trim();

    if (!enteredLink) {
      window.alert(
        "Enter the finished-video link before sending it."
      );

      input?.focus();
      return;
    }

    const finishedVideo =
      getSafeUrl(enteredLink);

    if (!finishedVideo) {
      window.alert(
        "Enter a valid link beginning with https:// or http://."
      );

      input?.focus();
      return;
    }

    const data = ensureCollections(
      loadData()
    );

    const player = data.players.find(
      (item) => item.id === playerId
    );

    if (!player) {
      window.alert(
        "This player could not be found."
      );

      return;
    }

    const actionText =
      player.revisionDecision ===
      "Revision requested"
        ? "Send the revised video to this player?"
        : "Send this finished video to the player?";

    const confirmed =
      window.confirm(actionText);

    if (!confirmed) {
      return;
    }

    updatePlayer(playerId, {
      editorLink: finishedVideo,
      videoStatus:
        "Ready for player review",
      revisionDecision: "",
      revisionNotes: "",
      revisionRequestedAt: "",
      playerVideoRespondedAt: "",
      videoSentAt:
        new Date().toISOString()
    });

    render();

    window.alert(
      "The finished-video link is now available in the player's portal."
    );
  }
);

/* =========================================================
   SEARCH
========================================================= */

wireSearch({
  inputId: "videoReviewSearch",

  buttonId:
    "videoReviewSearchButton",

  clearId:
    "videoReviewSearchClear",

  onSearch: (value) => {
    searchTerm = String(
      value || ""
    ).trim();

    render();
  }
});

window.addEventListener(
  "storage",
  render
);

render();
