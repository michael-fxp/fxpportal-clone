import { loadData, updatePlayer } from "./data-store.js?v=8";
import { requireRole, wireShell, getSession, escapeHtml, badge } from "./common.js?v=5";

await requireRole("player");
wireShell();

const gate = document.querySelector("#videoSubmissionGate");
const form = document.querySelector("#videoSubmissionForm");
const message = document.querySelector("#videoSubmissionMessage");
const driveInput = document.querySelector("#driveFolderUrl");

function ensureCollections(data) {
  const safeData = data && typeof data === "object" ? data : {};
  if (!Array.isArray(safeData.players)) safeData.players = [];
  if (!Array.isArray(safeData.completedPlayers)) safeData.completedPlayers = [];
  return safeData;
}

function getCurrentPlayer(data) {
  const sessionEmail = String(getSession()?.email || "").trim().toLowerCase();
  const players = [...data.players, ...data.completedPlayers];
  return players.find(
    (player) => String(player.email || "").trim().toLowerCase() === sessionEmail
  ) || players[0] || null;
}

function getSafeUrl(value) {
  const link = String(value || "").trim();
  if (!link) return "";

  try {
    const url = new URL(link);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.href;
  } catch {
    return "";
  }
}

function isCvSubmitted(player) {
  const status = String(player?.cvStatus || "").trim().toLowerCase();
  return status && !["not submitted", "not started"].includes(status);
}

function render() {
  const player = getCurrentPlayer(ensureCollections(loadData()));

  if (!player) {
    gate.innerHTML = '<div class="notice">Player profile not found.</div>';
    form.hidden = true;
    return;
  }

  if (!isCvSubmitted(player)) {
    gate.innerHTML = `
      <div class="notice">
        <strong>Complete the CV step first.</strong>
        <p>Return to onboarding, open the CV form and confirm it has been submitted before sharing video assets.</p>
        <a class="btn btn-gold btn-small" href="dashboard.html">Back to onboarding</a>
      </div>
    `;
    form.hidden = true;
    return;
  }

  const existingDrive = getSafeUrl(player.driveUrl);
  const alreadySubmitted = String(player.videoStatus || "").trim().toLowerCase() !== "not submitted" && existingDrive;

  gate.innerHTML = alreadySubmitted ? `
    <div class="notice video-assets-submitted-notice">
      <div class="payment-status-heading">
        <strong>Video assets already submitted</strong>
        ${badge(player.videoStatus || "Submitted")}
      </div>
      <p>You can replace the Drive folder link below if you need to update the files before editing is complete.</p>
      <a class="text-link" href="${escapeHtml(existingDrive)}" target="_blank" rel="noopener noreferrer">Open current Drive folder</a>
    </div>
  ` : `
    <div class="notice">
      After you submit the folder, the admin Video Highlights view will show your player record and Drive link.
    </div>
  `;

  form.hidden = false;
  driveInput.value = existingDrive || "";
}

form?.addEventListener("submit", (event) => {
  event.preventDefault();

  const player = getCurrentPlayer(ensureCollections(loadData()));
  if (!player) return;

  const formData = new FormData(form);
  const driveFolderUrl = getSafeUrl(formData.get("driveFolderUrl"));
  const accessConfirmed = formData.get("driveAccessConfirmed") === "on";

  if (!driveFolderUrl) {
    message.textContent = "Enter a valid Google Drive folder link beginning with https://.";
    driveInput.focus();
    return;
  }

  if (!accessConfirmed) {
    message.textContent = "Confirm that the folder contains the required files and is accessible.";
    return;
  }

  updatePlayer(player.id, {
    driveUrl: driveFolderUrl,
    sourceVideoUrl: driveFolderUrl,
    videoStatus: "Submitted",
    videoAssetsSubmittedAt: new Date().toISOString(),
    editorLink: "",
    revisionDecision: "",
    revisionNotes: ""
  });

  window.alert("Your Google Drive folder has been submitted to the Futxperform admin team.");
  window.location.href = "dashboard.html";
});

render();
