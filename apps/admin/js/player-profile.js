import { loadData, saveData } from "./data-store.js?v=9";
import { getPortalFile } from "./file-store.js";
import {
  requireRole,
  wireShell,
  getSession,
  escapeHtml,
  linkOrDash,
  badge
} from "./common.js?v=5";

await requireRole("player");
wireShell();

const session = getSession();
let data = loadData();
let player = data.players.find((item) => item.email === session?.email)
  || data.completedPlayers?.find((item) => item.email === session?.email)
  || data.players[0];

const profileLinks = document.querySelector("#profileLinks");
const cvPreviewContainer = document.querySelector("#cvPreviewContainer");
const bestVideoForm = document.querySelector("#bestVideoForm");
const bestVideoList = document.querySelector("#bestVideoList");
const bestVideoMessage = document.querySelector("#bestVideoMessage");
let cvObjectUrl = "";

function clearCvObjectUrl() {
  if (cvObjectUrl) {
    URL.revokeObjectURL(cvObjectUrl);
    cvObjectUrl = "";
  }
}

function formatFileSize(bytes) {
  const size = Number(bytes || 0);
  if (!size) return "";
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function renderProfileLinks(cvMarkup) {
  const passport = String(player.passportCountry || "").trim();
  const positions = Array.isArray(player.positions)
    ? player.positions.filter(Boolean).join(", ")
    : String(player.positions || "").trim();
  const meta = [passport, positions].filter(Boolean).join(" · ");

  profileLinks.innerHTML = `
    <div class="player-profile-identity">
      <strong>${escapeHtml(player.name || "Player")}</strong>
      ${meta ? `<p>${escapeHtml(meta)}</p>` : ""}
    </div>

    <div class="profile-details-list">
      <div class="profile-detail-row">
        <span class="profile-detail-label">Drive folder</span>
        <span class="profile-detail-description">${linkOrDash(player.driveUrl, "Open Drive")}</span>
        <span class="profile-detail-state" aria-hidden="true"></span>
      </div>

      <div class="profile-detail-row">
        <span class="profile-detail-label">CV</span>
        <span class="profile-detail-description">${cvMarkup}</span>
        <span class="profile-detail-state">${badge(player.cvStatus || "Not submitted")}</span>
      </div>

      <div class="profile-detail-row">
        <span class="profile-detail-label">Video</span>
        <span class="profile-detail-description">${linkOrDash(player.videoUrl || player.ownVideoUrl || player.sourceVideoUrl, "View video")}</span>
        <span class="profile-detail-state">${badge(player.videoStatus || "Not submitted")}</span>
      </div>

      <div class="profile-detail-row">
        <span class="profile-detail-label">Payment Status</span>
        <span class="profile-detail-description profile-detail-plain-value">
          ${escapeHtml(player.paymentStatus || "Not recorded")}
          ${player.paymentStatus === "Partially paid" && player.paymentDate
            ? `<small class="muted profile-detail-note">Next payment: ${escapeHtml(player.paymentDate)}</small>`
            : ""}
        </span>
        <span class="profile-detail-state" aria-hidden="true"></span>
      </div>

      <div class="profile-detail-row">
        <span class="profile-detail-label">Status</span>
        <span class="profile-detail-description profile-detail-plain-value">${escapeHtml(player.playerStatus || "Active")}</span>
        <span class="profile-detail-state" aria-hidden="true"></span>
      </div>
    </div>
  `;
}

function renderCvPlaceholder(message) {
  cvPreviewContainer.innerHTML = `
    <div class="profile-cv-empty">
      <strong>CV preview</strong>
      <p class="muted">${escapeHtml(message)}</p>
    </div>
  `;
}

async function renderPlayerCv() {
  clearCvObjectUrl();

  if (player.shortlistComplete) {
    renderProfileLinks('<span class="muted">Archived after shortlist completion</span>');
    renderCvPlaceholder("Your shortlist is complete, so the portal no longer stores or loads your CV PDF.");
    return;
  }

  const profileCvFileKey = player.finalCvFileKey || player.ownCvFileKey;
  if (profileCvFileKey) {
    renderProfileLinks('<span class="muted">Loading PDF…</span>');
    cvPreviewContainer.innerHTML = '<div class="notice">Loading your CV PDF…</div>';

    try {
      const fileRecord = await getPortalFile(profileCvFileKey);

      if (fileRecord?.blob) {
        cvObjectUrl = URL.createObjectURL(fileRecord.blob);
        const usingOwnCv = profileCvFileKey === player.ownCvFileKey && !player.finalCvFileKey;
        const filename = usingOwnCv
          ? (player.ownCvFileName || fileRecord.name || "Player-CV.pdf")
          : (player.finalCvFileName || fileRecord.name || "Futxperform-CV.pdf");
        const fileSize = formatFileSize((usingOwnCv ? player.ownCvFileSize : player.finalCvFileSize) || fileRecord.size);
        const isImageCv = fileRecord.type === "image/jpeg" || /\.jpe?g$/i.test(filename);

        renderProfileLinks(`
          <a class="text-link" href="${escapeHtml(cvObjectUrl)}" target="_blank" rel="noopener noreferrer">Open CV</a>
          <a class="text-link" href="${escapeHtml(cvObjectUrl)}" download="${escapeHtml(filename)}">Download</a>
        `);

        cvPreviewContainer.innerHTML = `
          <div class="profile-cv-toolbar">
            <div>
              <strong>${escapeHtml(filename)}</strong>
              ${fileSize ? `<span class="muted">${escapeHtml(fileSize)}</span>` : ""}
            </div>
            <div class="workflow-actions">
              <a class="btn btn-gold btn-small" href="${escapeHtml(cvObjectUrl)}" target="_blank" rel="noopener noreferrer">Open CV</a>
              <a class="btn btn-small" href="${escapeHtml(cvObjectUrl)}" download="${escapeHtml(filename)}">Download</a>
            </div>
          </div>
          <div class="profile-cv-pdf-preview" aria-label="Player CV preview">
            ${isImageCv
              ? `<img class="cv-image-preview" src="${escapeHtml(cvObjectUrl)}" alt="${escapeHtml(filename)}">`
              : `<object
                  data="${escapeHtml(cvObjectUrl)}"
                  type="application/pdf"
                  aria-label="${escapeHtml(filename)}"
                >
                  <div class="notice">
                    PDF preview is not available in this browser. Use Open CV or Download above.
                  </div>
                </object>`}
          </div>
        `;
        return;
      }
    } catch (error) {
      console.error(error);
    }

    renderProfileLinks(`<span class="muted">${escapeHtml(player.finalCvFileName || player.ownCvFileName || "CV PDF")}</span>`);
    renderCvPlaceholder("Your CV PDF is linked to this profile but is not available right now. Please refresh or contact the Futxperform team.");
    return;
  }

  if (player.cvUrl && player.cvUrl !== "#") {
    renderProfileLinks(linkOrDash(player.cvUrl, "Open submitted CV"));
    cvPreviewContainer.innerHTML = `
      <div class="profile-cv-toolbar">
        <div>
          <strong>Your submitted CV</strong>
          <span class="muted">CV linked to your player profile</span>
        </div>
        <a class="btn btn-gold btn-small" href="${escapeHtml(player.cvUrl)}" target="_blank" rel="noopener noreferrer">Open CV</a>
      </div>
      <div class="profile-cv-remote-preview">
        <iframe src="${escapeHtml(player.cvUrl)}" title="Submitted CV preview"></iframe>
      </div>
    `;
    return;
  }

  renderProfileLinks('<span class="muted">Not available yet</span>');

  const status = String(player.cvStatus || "").trim().toLowerCase();
  if (status === "not submitted" || status === "not started" || !status) {
    renderCvPlaceholder("Your CV will appear here after it has been submitted and the Futxperform team sends the completed PDF.");
  } else if (status === "revision requested") {
    renderCvPlaceholder("Your CV revision is being prepared. The updated PDF will appear here as soon as the admin sends it.");
  } else {
    renderCvPlaceholder("Your CV has been submitted. The finished PDF will appear here as soon as the Futxperform admin uploads and sends it.");
  }
}



function refreshPlayerRecord() {
  data = loadData();
  player = data.players.find((item) => item.email === session?.email)
    || data.completedPlayers?.find((item) => item.email === session?.email)
    || data.players[0];
  return player;
}

function safeVideoUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function formatSubmittedAt(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(date);
}

function renderBestVideos() {
  if (!bestVideoList) return;
  const videos = Array.isArray(player?.bestVideos) ? [...player.bestVideos] : [];
  bestVideoList.innerHTML = videos.length ? videos
    .sort((a, b) => String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")))
    .map((video) => `
      <article class="best-video-item">
        <div>
          <strong>${escapeHtml(video.title || "Supporting video")}</strong>
          ${video.submittedAt ? `<p class="muted">Added ${escapeHtml(formatSubmittedAt(video.submittedAt))}</p>` : ""}
          ${video.notes ? `<p>${escapeHtml(video.notes)}</p>` : ""}
        </div>
        <div class="workflow-actions">
          <a class="btn btn-gold btn-small" href="${escapeHtml(video.url)}" target="_blank" rel="noopener noreferrer">Open video</a>
          <button class="btn btn-small" type="button" data-remove-best-video="${escapeHtml(video.id)}">Remove</button>
        </div>
      </article>
    `).join("") : '<div class="notice">You have not added any supporting videos yet.</div>';
}

bestVideoForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const current = refreshPlayerRecord();
  if (!current) {
    bestVideoMessage.textContent = "Player profile not found.";
    return;
  }

  const formData = new FormData(bestVideoForm);
  const url = safeVideoUrl(formData.get("url"));
  if (!url) {
    bestVideoMessage.textContent = "Please enter a valid YouTube, Vimeo or Google Drive video link.";
    return;
  }

  if (!Array.isArray(current.bestVideos)) current.bestVideos = [];
  if (current.bestVideos.length >= 12) {
    bestVideoMessage.textContent = "You can keep up to 12 supporting videos. Remove one before adding another.";
    return;
  }

  current.bestVideos.push({
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `best-video-${Date.now()}`,
    title: String(formData.get("title") || "").trim().slice(0, 160),
    url,
    notes: String(formData.get("notes") || "").trim().slice(0, 1200),
    submittedAt: new Date().toISOString()
  });
  saveData(data);
  player = current;
  bestVideoForm.reset();
  bestVideoMessage.textContent = "Video added to your profile.";
  renderBestVideos();
});

bestVideoList?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-best-video]");
  if (!button) return;
  const current = refreshPlayerRecord();
  if (!current) return;
  const id = String(button.dataset.removeBestVideo || "");
  current.bestVideos = (Array.isArray(current.bestVideos) ? current.bestVideos : []).filter((video) => video.id !== id);
  saveData(data);
  player = current;
  bestVideoMessage.textContent = "Video removed from your profile.";
  renderBestVideos();
});

window.addEventListener("beforeunload", clearCvObjectUrl);
renderPlayerCv();
renderBestVideos();
