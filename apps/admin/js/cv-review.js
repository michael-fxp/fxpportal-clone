import { loadData, updatePlayer } from "./data-store.js";
import { savePortalFile } from "./file-store.js";
import {
  requireRole,
  wireShell,
  escapeHtml,
  badge,
  matchesSearch,
  wireSearch
} from "./common.js?v=4";

await requireRole("team");
wireShell();

const table = document.querySelector("#cvReviewTable");
const pageMessage = document.querySelector("#cvReviewMessage");
const gmailStatus = document.querySelector("#gmailCvStatus");
const gmailConnect = document.querySelector("#gmailCvConnect");
const gmailSync = document.querySelector("#gmailCvSync");
const gmailDisconnect = document.querySelector("#gmailCvDisconnect");
let searchTerm = "";

const MAX_PDF_SIZE = 15 * 1024 * 1024;

function hasFinishedShortlist(player) {
  const status = String(player.shortlistStatus || "").trim().toLowerCase();
  return Boolean(player.shortlistComplete) ||
    Boolean(player.shortlistApproved) ||
    ["submitted", "approved", "complete", "completed"].includes(status);
}

function formatFileSize(bytes) {
  const size = Number(bytes || 0);
  if (!size) return "";
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function setMessage(text, kind = "") {
  if (!pageMessage) return;
  pageMessage.textContent = text;
  pageMessage.className = `message ${kind}`.trim();
}

function teamFileHref(key) {
  return key ? `/team/api/files/${encodeURIComponent(key)}` : "";
}

function statusKey(value) {
  return String(value || "").trim().toLowerCase();
}

function cvReviewStatus(player) {
  const ownAssessment = player.ownCvMode === "assessment" && player.ownCvFileKey;
  const ownAssessmentStatus = statusKey(player.ownCvAssessmentStatus);
  if (ownAssessment && ownAssessmentStatus !== "approved") return "For assessment";
  if (ownAssessment && ownAssessmentStatus === "approved") return "Approved";

  const current = statusKey(player.cvStatus);
  if (
    (player.cvFormSubmitted || player.gmailCvUrl || (player.cvSubmittedAt && !player.ownCvFileKey)) &&
    ["", "not submitted", "not started", "submitted", "form filled"].includes(current)
  ) return "Form Filled";

  if (player.ownCvMode === "profile" && player.ownCvFileKey && ["", "not submitted", "not started", "submitted", "own cv"].includes(current)) {
    return "Using own CV";
  }

  return player.cvStatus || "Not submitted";
}

function cvSubmissionMarkup(player) {
  const revisionRequested = statusKey(player.cvStatus) === "revision requested";

  if (revisionRequested) {
    return `
      <div class="cv-revision-admin-alert">
        <strong>Player requested a revision</strong>
        <p>${escapeHtml(player.cvRevisionNotes || "No revision notes provided.")}</p>
        ${player.cvRevisionRequestedAt ? `<span class="muted">Requested ${escapeHtml(new Date(player.cvRevisionRequestedAt).toLocaleString())}</span>` : ""}
      </div>
    `;
  }

  if (player.ownCvFileKey) {
    return `
      <div class="workflow-actions cv-submission-open-row">
        <a class="btn btn-gold btn-small" href="${escapeHtml(teamFileHref(player.ownCvFileKey))}" target="_blank" rel="noopener noreferrer">Open CV</a>
        <span class="muted">${escapeHtml(player.ownCvFileName || "Player CV")}</span>
      </div>
    `;
  }

  if (player.gmailCvUrl) {
    const imported = player.gmailCvEmailDate || player.gmailCvImportedAt;
    return `
      <div class="workflow-actions cv-submission-open-row">
        <a class="btn btn-gold btn-small" href="${escapeHtml(player.gmailCvUrl)}" target="_blank" rel="noopener noreferrer">Open CV</a>
        <span class="muted">${imported ? `Imported from Gmail · ${escapeHtml(new Date(imported).toLocaleString())}` : "Imported from Gmail"}</span>
      </div>
    `;
  }

  if (player.cvFormSubmitted) {
    return `<span class="muted">Form filled. Sync Gmail to import the CV link.</span>`;
  }

  return player.cvSubmittedAt
    ? `<span class="muted">Player confirmed submission</span>`
    : `<span class="muted">Submission recorded</span>`;
}

function finalCvMarkup(player) {
  const hasFinalPdf = Boolean(player.finalCvFileKey && player.finalCvFileName);

  if (player.ownCvFileKey && !hasFinalPdf) {
    const assessment = player.ownCvMode === "assessment";
    const approved = statusKey(player.ownCvAssessmentStatus) === "approved";
    return `
      <div class="cv-admin-file-sent own-cv-admin-result">
        ${badge(assessment ? (approved ? "Approved" : "Assessment pending") : "Using own CV")}
        <strong>${escapeHtml(player.ownCvFileName || "Player CV")}</strong>
        <span class="muted">${assessment
          ? (approved ? "This player-uploaded CV is approved. No replacement PDF is required." : "Review the uploaded file and approve it from Actions if suitable.")
          : "The player chose to use this uploaded CV directly on their profile."}</span>
      </div>
    `;
  }

  return `
    <div class="cv-admin-upload" data-cv-upload-panel="${escapeHtml(player.id)}">
      ${hasFinalPdf ? `
        <div class="cv-admin-file-sent">
          ${badge(statusKey(player.cvStatus) === "revision requested" ? "Revision requested" : "Sent to player")}
          <strong>${escapeHtml(player.finalCvFileName)}</strong>
          ${player.finalCvFileSize ? `<span class="muted">${escapeHtml(formatFileSize(player.finalCvFileSize))}</span>` : ""}
        </div>
      ` : `
        <span class="muted">No finished PDF sent yet.</span>
      `}
      <label class="file-picker-label">
        <span>${hasFinalPdf ? "Replace finished PDF" : "Choose finished PDF"}</span>
        <input
          type="file"
          accept="application/pdf,.pdf"
          data-cv-file="${escapeHtml(player.id)}"
        >
      </label>
      <button class="btn btn-gold btn-small" type="button" data-send-cv-pdf="${escapeHtml(player.id)}">
        ${hasFinalPdf ? "Replace & send PDF" : "Upload & send PDF"}
      </button>
    </div>
  `;
}

function render() {
  const players = loadData().players.filter((player) => {
    const reviewStatus = cvReviewStatus(player);
    const hasSubmission = Boolean(
      player.cvFormSubmitted ||
      player.gmailCvUrl ||
      player.ownCvFileKey ||
      player.cvSubmittedAt ||
      !["", "Not submitted", "Not started"].includes(String(player.cvStatus || ""))
    );
    return !hasFinishedShortlist(player) &&
      hasSubmission &&
      matchesSearch(
        [player.name, reviewStatus, player.passportCountry, player.positions, player.finalCvFileName, player.ownCvFileName, player.ownCvAssessmentStatus, player.cvRevisionNotes, player.gmailCvSubject],
        searchTerm
      );
  });

  table.innerHTML = players.length ? players.map((player) => {
    const reviewStatus = cvReviewStatus(player);
    const canStartReview = ["form filled", "submitted"].includes(statusKey(reviewStatus));
    return `
      <tr>
        <td>
          <strong>${escapeHtml(player.name)}</strong>
          <div class="muted table-subline">${escapeHtml(player.email || "")}</div>
        </td>
        <td>${badge(reviewStatus)}</td>
        <td>${cvSubmissionMarkup(player)}</td>
        <td>${finalCvMarkup(player)}</td>
        <td>
          <div class="cv-admin-actions">
            ${player.ownCvMode === "assessment" && statusKey(player.ownCvAssessmentStatus) !== "approved" ? `
              <button class="btn btn-gold btn-small" type="button" data-approve-own-cv="${escapeHtml(player.id)}">Approve own CV</button>
            ` : ""}
            ${canStartReview ? `
              <button class="btn btn-small" type="button" data-review="${escapeHtml(player.id)}">Start review</button>
            ` : ""}
            <button class="btn btn-small" type="button" data-changes="${escapeHtml(player.id)}">Request changes</button>
          </div>
        </td>
      </tr>
    `;
  }).join("") : '<tr><td colspan="5">No matching CV submissions yet.</td></tr>';
}

async function loadGmailStatus() {
  if (!gmailStatus) return;
  gmailStatus.textContent = "Checking Gmail connection…";
  try {
    const response = await fetch("/team/api/cv/gmail/status", { credentials: "same-origin", cache: "no-store" });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || "Unable to read Gmail status.");

    gmailConnect?.classList.toggle("hidden", Boolean(result.connected) || !result.configured);
    gmailSync?.classList.toggle("hidden", !result.connected || !result.configured);
    gmailDisconnect?.classList.toggle("hidden", !result.connected || !result.configured || result.source === "secret");

    if (!result.configured) {
      gmailStatus.textContent = "Gmail OAuth is not configured yet. Add the Google OAuth client secrets in Cloudflare first.";
      return;
    }
    if (!result.connected) {
      gmailStatus.textContent = "Gmail is ready to connect. Connect the mailbox that receives the CV form emails.";
      return;
    }

    const lastSync = result.lastSync?.syncedAt ? new Date(result.lastSync.syncedAt).toLocaleString() : "Not synced yet";
    gmailStatus.textContent = `Gmail connected · Last import: ${lastSync}`;
  } catch (error) {
    gmailStatus.textContent = error?.message || "Unable to check Gmail connection.";
  }
}

gmailSync?.addEventListener("click", async () => {
  gmailSync.disabled = true;
  gmailSync.textContent = "Importing…";
  setMessage("Checking Gmail for CV form submissions…");
  try {
    const response = await fetch("/team/api/cv/gmail/import", {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || "Gmail import failed.");
    const imported = Number(result.result?.imported || 0);
    setMessage(`Gmail import complete. ${imported} CV submission${imported === 1 ? "" : "s"} imported. Reloading…`, "ok");
    window.setTimeout(() => window.location.reload(), 500);
  } catch (error) {
    setMessage(error?.message || "Unable to import CV submissions from Gmail.");
    gmailSync.disabled = false;
    gmailSync.textContent = "Import Gmail CVs";
  }
});

gmailDisconnect?.addEventListener("click", async () => {
  if (!window.confirm("Disconnect the Gmail mailbox from CV Review?")) return;
  const response = await fetch("/team/api/cv/gmail/disconnect", { method: "POST", credentials: "same-origin" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    setMessage(result.error || "Unable to disconnect Gmail.");
    return;
  }
  setMessage("Gmail disconnected.", "ok");
  await loadGmailStatus();
});

table.addEventListener("click", async (event) => {
  const sendButton = event.target.closest("[data-send-cv-pdf]");
  const reviewButton = event.target.closest("[data-review]");
  const changesButton = event.target.closest("[data-changes]");
  const approveOwnButton = event.target.closest("[data-approve-own-cv]");

  if (approveOwnButton) {
    const playerId = approveOwnButton.dataset.approveOwnCv;
    if (!window.confirm("Approve this player's uploaded CV for their profile and opportunities?")) return;
    updatePlayer(playerId, {
      cvStatus: "Approved",
      ownCvAssessmentStatus: "Approved",
      cvRevisionDecision: "",
      cvRevisionNotes: "",
      cvRevisionResolvedAt: new Date().toISOString()
    });
    setMessage("The player's own CV has been approved.", "ok");
    render();
    return;
  }

  if (reviewButton) {
    updatePlayer(reviewButton.dataset.review, { cvStatus: "Under review" });
    setMessage("CV marked as under review.", "ok");
    render();
    return;
  }

  if (changesButton) {
    const playerId = changesButton.dataset.changes;
    const confirmed = window.confirm("Mark this CV as changes required?");
    if (!confirmed) return;
    updatePlayer(playerId, { cvStatus: "Changes required" });
    setMessage("Player CV marked as changes required.");
    render();
    return;
  }

  if (!sendButton) return;

  const playerId = sendButton.dataset.sendCvPdf;
  const uploadPanel = sendButton.closest("[data-cv-upload-panel]");
  const input = uploadPanel?.querySelector("input[type='file']");
  const file = input?.files?.[0];

  if (!file) {
    setMessage("Choose the finished CV PDF before sending it to the player.");
    input?.focus();
    return;
  }

  const looksLikePdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!looksLikePdf) {
    setMessage("Please upload a PDF file for the finished CV.");
    input.value = "";
    return;
  }

  if (file.size > MAX_PDF_SIZE) {
    setMessage("The PDF is too large. Please use a file smaller than 15 MB.");
    return;
  }

  sendButton.disabled = true;
  sendButton.textContent = "Uploading…";
  setMessage("Saving the finished CV PDF…");

  try {
    const fileKey = `finished-cv:${playerId}`;
    await savePortalFile(fileKey, file);

    updatePlayer(playerId, {
      cvStatus: "Approved",
      finalCvFileKey: fileKey,
      finalCvFileName: file.name,
      finalCvFileSize: file.size,
      finalCvUploadedAt: new Date().toISOString(),
      cvRevisionDecision: "",
      cvRevisionNotes: "",
      cvRevisionResolvedAt: new Date().toISOString()
    });

    setMessage(`Finished CV sent to the player: ${file.name}`, "ok");
    render();
  } catch (error) {
    console.error(error);
    setMessage("The PDF could not be saved. Please try again in this browser.");
    sendButton.disabled = false;
    sendButton.textContent = "Upload & send PDF";
  }
});

wireSearch({
  inputId: "cvReviewSearch",
  buttonId: "cvReviewSearchButton",
  clearId: "cvReviewSearchClear",
  onSearch: (value) => {
    searchTerm = value;
    render();
  }
});

const gmailResult = new URLSearchParams(window.location.search).get("gmail");
if (gmailResult === "connected") setMessage("Gmail connected. You can now import CV form submissions.", "ok");
else if (gmailResult && gmailResult !== "connected") setMessage(`Gmail connection was not completed (${gmailResult.replace(/-/g, " ")}).`);

render();
await loadGmailStatus();
