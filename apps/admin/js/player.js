import {
  loadData,
  saveData,
  updatePlayer,
  getProgramTimeline,
  getSixthWeekEligibility,
  getPendingBiweeklyOccurrences,
  getNextBiweeklyDueDate,
  toDateOnlyString
} from "./data-store.js?v=9";

import { CONFIG } from "./config.js";
import { getPortalFile, savePortalFile } from "./file-store.js";

import {
  requireRole,
  wireShell,
  getSession,
  escapeHtml,
  badge
} from "./common.js?v=5";

await requireRole("player");
wireShell();

const onboardingSteps = document.querySelector("#onboardingSteps");
const paymentPanel = document.querySelector("#paymentPanel");
const signedPlayerPanel = document.querySelector("#signedPlayerPanel");
const signedPlayerDate = document.querySelector("#signedPlayerDate");
const activePlayerDashboard = document.querySelector("#activePlayerDashboard");
const finishedVideoPanel = document.querySelector("#finishedVideoPanel");
const finishedCvPanel = document.querySelector("#finishedCvPanel");
const programClockPanel = document.querySelector("#programClockPanel");
const sixthWeekCallPanel = document.querySelector("#sixthWeekCallPanel");
const biweeklyPanel = document.querySelector("#biweeklyPanel");

let revisionFormOpen = false;
let cvRevisionFormOpen = false;
let finishedCvObjectUrl = "";

const MAX_OWN_CV_SIZE = 15 * 1024 * 1024;
const MAX_RECEIPT_SIZE = 15 * 1024 * 1024;

/* =========================================================
   DATA HELPERS
========================================================= */

function ensureCollections(data) {
  const safeData = data && typeof data === "object" ? data : {};
  if (!Array.isArray(safeData.players)) safeData.players = [];
  if (!Array.isArray(safeData.completedPlayers)) safeData.completedPlayers = [];
  return safeData;
}

function getCurrentPlayer(data) {
  const session = getSession();
  const sessionEmail = String(session?.email || "").trim().toLowerCase();
  const allPlayers = [...data.players, ...data.completedPlayers];

  if (sessionEmail) {
    const matchingPlayer = allPlayers.find(
      (player) => String(player.email || "").trim().toLowerCase() === sessionEmail
    );
    if (matchingPlayer) return matchingPlayer;
  }

  return allPlayers[0] || null;
}

function isPlayerSigned(player) {
  if (!player) return false;

  const opportunityStatus = String(player.opportunityStatus || "").trim().toLowerCase();
  const portalStatus = String(player.portalStatus || "").trim().toLowerCase();
  const playerStatus = String(player.status || "").trim().toLowerCase();

  return (
    opportunityStatus === "signed" ||
    portalStatus === "complete" ||
    playerStatus === "signed" ||
    playerStatus === "complete"
  );
}

function getStatusValue(value, fallback = "Not started") {
  const status = String(value || "").trim();
  return status || fallback;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return date.toLocaleDateString([], {
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

function formatDateTime(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString([], {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function startOfToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function daysBetween(dateA, dateB) {
  const a = new Date(dateA.getFullYear(), dateA.getMonth(), dateA.getDate());
  const b = new Date(dateB.getFullYear(), dateB.getMonth(), dateB.getDate());
  return Math.round((a.getTime() - b.getTime()) / (24 * 60 * 60 * 1000));
}

function getSafeUrl(value) {
  const link = String(value || "").trim();
  if (!link || link === "#") return "";

  try {
    const url = new URL(link, window.location.href);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.href;
  } catch {
    return "";
  }
}

function isStatus(value, ...statuses) {
  const current = String(value || "").trim().toLowerCase();
  return statuses.some((status) => current === String(status).toLowerCase());
}

function isCvSubmitted(player) {
  return !isStatus(player.cvStatus, "", "Not submitted", "Not started");
}

function isCvApproved(player) {
  return isStatus(player.cvStatus, "Approved", "Own CV", "Complete", "Completed");
}

function isVideoSubmitted(player) {
  return !isStatus(player.videoStatus, "", "Not submitted", "Not started");
}

function isVideoApproved(player) {
  return isStatus(player.videoStatus, "Approved", "Complete", "Completed");
}

function isFullyPaid(player) {
  return isStatus(player.paymentStatus, "Fully paid");
}

function isPartiallyPaid(player) {
  return isStatus(player.paymentStatus, "Partially paid");
}

function isShortlistSubmitted(player) {
  return Boolean(player.shortlistApproved) ||
    isStatus(player.shortlistStatus, "Submitted", "Approved");
}

function playerFileHref(key) {
  return key ? `/api/player/files/${encodeURIComponent(key)}` : "";
}

function videoEditPolicyMarkup() {
  return `
    <div class="notice video-edit-policy-note">
      <strong>Video edit allowance</strong>
      <p>Your programme includes one video edit. Once a video is marked complete, any later revision request is treated as a new video edit and will be charged separately.</p>
    </div>
  `;
}

/* =========================================================
   SIGNED PLAYER
========================================================= */

function renderSignedPlayer(player) {
  signedPlayerPanel.hidden = false;
  activePlayerDashboard.hidden = true;

  const signedDate =
    player.signedAt ||
    player.completedAt ||
    player.opportunityUpdatedAt;

  if (signedDate) {
    signedPlayerDate.textContent = `Signed on ${formatDate(signedDate)}`;
    signedPlayerDate.hidden = false;
  } else {
    signedPlayerDate.textContent = "";
    signedPlayerDate.hidden = true;
  }
}

/* =========================================================
   ONBOARDING STEPS
========================================================= */

function renderOnboardingSteps(player) {
  if (!onboardingSteps) return;

  const cvStatus = getStatusValue(player.cvStatus);
  const videoStatus = getStatusValue(player.videoStatus);
  const paymentStatus = getStatusValue(player.paymentStatus);
  const shortlistStatus = getStatusValue(player.shortlistStatus);

  const steps = [
    {
      name: "CV",
      complete: isCvApproved(player),
      status: cvStatus
    },
    {
      name: "Video Highlights",
      complete: isVideoApproved(player),
      status: videoStatus
    },
    {
      name: "Payment",
      complete: isStatus(paymentStatus, "Fully paid"),
      status: paymentStatus
    },
    {
      name: "Shortlist",
      complete: Boolean(player.shortlistApproved) || isStatus(shortlistStatus, "Approved"),
      status: shortlistStatus
    }
  ];

  onboardingSteps.innerHTML = steps.map((step) => `
    <div class="step ${step.complete ? "complete" : ""}">
      <span class="step-icon" aria-hidden="true">
        ${step.complete ? "✓" : "•"}
      </span>
      <div>
        <strong>${escapeHtml(step.name)}</strong>
        <div>${badge(step.status)}</div>
      </div>
    </div>
  `).join("");
}

/* =========================================================
   PAYMENT REMINDER
========================================================= */

function paymentReminderMarkup(player) {
  if (!isPartiallyPaid(player)) return "";

  const savedDate = player.paymentDate
    ? `<p class="workflow-saved-note">Next payment date saved: <strong>${escapeHtml(formatDate(player.paymentDate))}</strong></p>`
    : "";

  return `
    <div class="workflow-payment-box">
      <div class="payment-status-heading">
        <strong>Partial payment received</strong>
        ${badge(player.paymentStatus)}
      </div>
      <p>
        Your CV and video workflow can continue while the remaining balance is outstanding.
        Please tell us when you expect to make your next payment.
      </p>
      <form id="paymentDateForm" class="workflow-inline-form">
        <div class="field">
          <label for="playerPaymentDate">Next payment date</label>
          <input
            id="playerPaymentDate"
            name="paymentDate"
            type="date"
            value="${escapeHtml(player.paymentDate || "")}"
            required
          >
        </div>
        <button class="btn btn-small" type="submit">Save payment date</button>
        <p class="message" id="paymentDateMessage" aria-live="polite"></p>
      </form>
      ${savedDate}
    </div>
  `;
}


function paymentReceiptMarkup(player) {
  if (isFullyPaid(player)) return "";

  const receiptKey = String(player.paymentReceiptFileKey || "").trim();
  const receiptStatus = String(player.paymentReceiptStatus || "").trim();
  const hasReceipt = Boolean(receiptKey);
  const statusLabel = receiptStatus || (hasReceipt ? "Pending approval" : "No receipt sent");

  return `
    <div class="workflow-payment-box payment-receipt-box">
      <div class="payment-status-heading">
        <strong>Payment receipt / proof</strong>
        ${badge(statusLabel)}
      </div>
      <p>After you send a payment, upload the receipt or proof here. The Futxperform team will manually check it before updating your payment status.</p>
      ${hasReceipt ? `
        <div class="workflow-actions">
          <a class="btn btn-small" href="${escapeHtml(playerFileHref(receiptKey))}" target="_blank" rel="noopener noreferrer">View latest receipt</a>
          <span class="muted">${escapeHtml(player.paymentReceiptFileName || "Receipt submitted")}</span>
        </div>
      ` : ""}
      <form id="paymentReceiptForm" class="workflow-upload-form">
        <div class="field">
          <label for="paymentReceiptFile">${hasReceipt ? "Replace receipt / proof" : "Upload receipt / proof"}</label>
          <input id="paymentReceiptFile" name="receipt" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp" required>
        </div>
        <div class="workflow-actions">
          <button class="btn btn-gold btn-small" type="submit">Send for approval</button>
          <p class="message" id="paymentReceiptMessage" aria-live="polite"></p>
        </div>
      </form>
    </div>
  `;
}

/* =========================================================
   NEXT STEP / PAYMENT PANEL
========================================================= */

function renderPaymentPanel(player) {
  if (!paymentPanel) return;

  let primaryStep = "";

  if (!isCvSubmitted(player)) {
    primaryStep = `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">Step 1</span>
        <h3>Choose how you want to handle your CV</h3>
        <p>You can use the Futxperform CV service, or upload a CV you already have.</p>
        <div class="workflow-choice-grid">
          <div class="workflow-choice-card">
            <strong>Use the Futxperform CV service</strong>
            <p class="muted">Complete our CV form and the team will prepare your finished CV.</p>
            <div class="workflow-actions">
              <a class="btn btn-gold" href="${escapeHtml(CONFIG.cvFormUrl)}" target="_blank" rel="noopener noreferrer">Open CV form</a>
              <button class="btn" type="button" data-cv-submitted>I completed the CV form</button>
            </div>
          </div>
          <div class="workflow-choice-card">
            <strong>Upload your own CV</strong>
            <p class="muted">Upload a PDF or JPG, then either ask the team to assess it or use it directly on your player profile.</p>
            <form id="ownCvForm" class="workflow-upload-form">
              <div class="field">
                <label for="ownCvFile">CV file (PDF or JPG)</label>
                <input id="ownCvFile" name="cvFile" type="file" accept="application/pdf,image/jpeg,.pdf,.jpg,.jpeg" required>
              </div>
              <div class="field">
                <label for="ownCvMode">What would you like us to do?</label>
                <select id="ownCvMode" name="mode" required>
                  <option value="assessment">Assess my CV first</option>
                  <option value="profile">Use this CV on my profile</option>
                </select>
              </div>
              <div class="workflow-actions">
                <button class="btn btn-gold btn-small" type="submit">Upload CV</button>
                <p class="message" id="ownCvMessage" aria-live="polite"></p>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;
  } else if (!isCvApproved(player)) {
    const cvRevisionRequested = isStatus(player.cvStatus, "Revision requested");
    const ownAssessment = player.ownCvMode === "assessment" && player.ownCvFileKey;
    primaryStep = ownAssessment ? `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">Own CV assessment</span>
        <h3>Your CV is with the team for assessment</h3>
        <p>We received your uploaded CV. The team will review it before it is marked complete.</p>
        <div class="workflow-actions">
          <a class="btn btn-small" href="${escapeHtml(playerFileHref(player.ownCvFileKey))}" target="_blank" rel="noopener noreferrer">Open your CV</a>
          ${badge(player.ownCvAssessmentStatus || "Pending assessment")}
        </div>
      </div>
    ` : cvRevisionRequested ? `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">CV revision</span>
        <h3>Your CV revision request is with the team</h3>
        <p>We received your requested changes. The Video Highlights submission step is paused until the revised CV PDF is uploaded and sent back to you.</p>
        ${badge(player.cvStatus)}
      </div>
    ` : `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">CV submitted</span>
        <h3>Your finished CV is being prepared</h3>
        <p>Your CV submission is now with the Futxperform team. Once the admin uploads the finished PDF, it will appear in <strong>Your finished CV</strong> below and the Video Highlights submission step will unlock.</p>
        ${badge(player.cvStatus)}
      </div>
    `;
  } else if (!isVideoSubmitted(player)) {
    primaryStep = `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">Step 2</span>
        <h3>Choose how you want to handle Video Highlights</h3>
        ${videoEditPolicyMarkup()}
        <div class="workflow-choice-grid">
          <div class="workflow-choice-card">
            <strong>Use the included Futxperform video edit</strong>
            <p>Prepare one Google Drive folder containing your football clips, finished CV and 2–3 game photos.</p>
            <div class="workflow-actions">
              <a class="btn btn-gold" href="#finishedCvPanel">View / download finished CV</a>
              <a class="btn" href="video-submission.html">Submit Google Drive folder</a>
            </div>
          </div>
          <div class="workflow-choice-card">
            <strong>Use a video you already have</strong>
            <p class="muted">Send a YouTube, Vimeo or Google Drive link, then either ask the team to assess it or use it directly on your profile.</p>
            <form id="ownVideoForm" class="workflow-upload-form">
              <div class="field">
                <label for="ownVideoUrl">Video link</label>
                <input id="ownVideoUrl" name="videoUrl" type="url" inputmode="url" placeholder="https://..." required>
              </div>
              <div class="field">
                <label for="ownVideoMode">What would you like us to do?</label>
                <select id="ownVideoMode" name="mode" required>
                  <option value="assessment">Assess my video first</option>
                  <option value="profile">Use this video on my profile</option>
                </select>
              </div>
              <div class="workflow-actions">
                <button class="btn btn-gold btn-small" type="submit">Submit video</button>
                <p class="message" id="ownVideoMessage" aria-live="polite"></p>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;
  } else if (!isVideoApproved(player)) {
    const ownAssessment = player.ownVideoMode === "assessment" && getSafeUrl(player.ownVideoUrl || player.sourceVideoUrl);
    const driveUrl = getSafeUrl(player.driveUrl);
    const finishedVideoUrl = getSafeUrl(player.editorLink);
    primaryStep = ownAssessment ? `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">Own video assessment</span>
        <h3>Your video is with the team for assessment</h3>
        <p>The team will review your submitted video before it is marked complete for your profile.</p>
        <div class="workflow-actions">
          <a class="btn btn-small" href="${escapeHtml(getSafeUrl(player.ownVideoUrl || player.sourceVideoUrl))}" target="_blank" rel="noopener noreferrer">Open submitted video</a>
          ${badge(player.ownVideoAssessmentStatus || "Pending assessment")}
        </div>
        ${videoEditPolicyMarkup()}
      </div>
    ` : `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">Step 3</span>
        <h3>${finishedVideoUrl ? "Review your finished video" : "Video assets received"}</h3>
        <p>${finishedVideoUrl ? "The Futxperform team has sent your finished video. Review it below and approve it or request a revision." : "Your Google Drive folder has been submitted to the admin team. They can now process your clips and send the finished video back to this portal."}</p>
        ${videoEditPolicyMarkup()}
        <div class="workflow-actions">
          ${driveUrl ? `<a class="btn btn-small" href="${escapeHtml(driveUrl)}" target="_blank" rel="noopener noreferrer">View submitted Drive folder</a>` : ""}
          ${finishedVideoUrl ? `<a class="btn btn-gold btn-small" href="#finishedVideoPanel">Review finished video</a>` : ""}
        </div>
      </div>
    `;
  } else if (!isFullyPaid(player)) {
    primaryStep = `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">Step 4</span>
        <h3>Complete the remaining payment</h3>
        <p>Your video is approved. The shortlist step unlocks once your programme payment is marked as fully paid by the Futxperform team.</p>
      </div>
    `;
  } else if (!isShortlistSubmitted(player)) {
    primaryStep = `
      <div class="workflow-step-card workflow-step-success">
        <span class="workflow-eyebrow">Final onboarding step</span>
        <h3>Complete your shortlist form</h3>
        <p>Your video is approved and your account is fully paid. Complete the Futxperform shortlist form to move into opportunities.</p>
        <div class="workflow-actions">
          <a class="btn btn-gold" href="${escapeHtml(CONFIG.shortlistUrl)}" target="_blank" rel="noopener noreferrer">Open shortlist form</a>
          <button class="btn" type="button" data-shortlist-submitted>I completed the shortlist form</button>
        </div>
      </div>
    `;
  } else if (!player.shortlistApproved) {
    primaryStep = `
      <div class="workflow-step-card">
        <span class="workflow-eyebrow">Submitted</span>
        <h3>Shortlist sent for review</h3>
        <p>Your shortlist submission is now visible to the Futxperform admin team. You will be able to access opportunities after it is approved.</p>
      </div>
    `;
  } else {
    primaryStep = `
      <div class="workflow-step-card workflow-step-success">
        <span class="workflow-eyebrow">Onboarding complete</span>
        <h3>You are ready for opportunities</h3>
        <p>Your CV, video, payment and shortlist steps are complete.</p>
        <a class="btn btn-gold" href="opportunities.html">View opportunities</a>
      </div>
    `;
  }

  const paymentReminder = paymentReminderMarkup(player);
  const receiptUpload = paymentReceiptMarkup(player);
  const fullPaymentNote = isFullyPaid(player)
    ? `<div class="workflow-payment-box workflow-paid-box"><div class="payment-status-heading"><strong>Payment complete</strong>${badge("Fully paid")}</div></div>`
    : "";

  paymentPanel.innerHTML = `
    <div class="workflow-panel-stack">
      ${primaryStep}
      ${paymentReminder || fullPaymentNote}
      ${receiptUpload}
    </div>
  `;
}

/* =========================================================
   FINISHED CV
========================================================= */

function clearFinishedCvObjectUrl() {
  if (finishedCvObjectUrl) {
    URL.revokeObjectURL(finishedCvObjectUrl);
    finishedCvObjectUrl = "";
  }
}

async function renderFinishedCv(player) {
  if (!finishedCvPanel) return;
  clearFinishedCvObjectUrl();

  const finalKey = String(player.finalCvFileKey || "").trim();
  const ownKey = String(player.ownCvFileKey || "").trim();
  const fileKey = finalKey || ownKey;
  const isOwnCv = Boolean(ownKey && fileKey === ownKey && !finalKey);
  const cvRevisionRequested = isStatus(player.cvStatus, "Revision requested");

  if (player.shortlistComplete && !isOwnCv) {
    finishedCvPanel.innerHTML = `<div class="notice"><strong>Shortlist complete.</strong> Your Futxperform-produced CV PDF has been removed from portal storage because it is no longer needed.</div>`;
    return;
  }

  if (!fileKey) {
    if (!isCvSubmitted(player)) {
      finishedCvPanel.innerHTML = `<div class="notice">Choose your CV route above. Your CV will appear here after you upload your own PDF or the Futxperform team sends a finished version.</div>`;
      return;
    }
    if (!isCvApproved(player) && !cvRevisionRequested) {
      finishedCvPanel.innerHTML = `<div class="notice cv-processing-notice"><strong>CV received.</strong> The Futxperform team is reviewing or preparing your CV. It will appear here as soon as a PDF is available.</div>`;
      return;
    }
    finishedCvPanel.innerHTML = `<div class="notice">${cvRevisionRequested ? "Your CV revision request has been sent. The revised PDF will appear here when the admin uploads it." : "Your CV is marked as complete. The PDF will appear here once it is attached."}</div>`;
    return;
  }

  finishedCvPanel.innerHTML = `<div class="notice">Loading your CV PDF…</div>`;

  try {
    const fileRecord = await getPortalFile(fileKey);
    if (!fileRecord?.blob) {
      finishedCvPanel.innerHTML = `<div class="notice">Your CV PDF is not available right now. Please refresh or contact the Futxperform team.</div>`;
      return;
    }

    finishedCvObjectUrl = URL.createObjectURL(fileRecord.blob);
    const filename = isOwnCv
      ? (player.ownCvFileName || fileRecord.name || "Player-CV.pdf")
      : (player.finalCvFileName || fileRecord.name || "Futxperform-CV.pdf");
    const isImageCv = fileRecord.type === "image/jpeg" || /\.jpe?g$/i.test(filename);

    let revisionMarkup = "";
    if (!isOwnCv) {
      revisionMarkup = cvRevisionRequested ? `
        <div class="notice cv-revision-requested-notice">
          <strong>Revision requested.</strong>
          Your feedback has been sent to the Futxperform team. They will upload a revised PDF here.
        </div>
        <div class="response-preview">
          <strong>Your requested CV changes:</strong>
          <p>${escapeHtml(player.cvRevisionNotes || "No notes provided.")}</p>
        </div>
      ` : `
        <div class="cv-revision-controls">
          <p class="muted">Need something changed before you use this CV?</p>
          <button class="btn" type="button" data-cv-action="request-revision">Request CV revision</button>
        </div>
        ${cvRevisionFormOpen ? `
          <form id="cvRevisionForm" class="revision-form cv-revision-form">
            <div class="field">
              <label for="cvRevisionNotes">What would you like changed in your CV?</label>
              <textarea id="cvRevisionNotes" name="cvRevisionNotes" placeholder="For example: correct a club, update a position, change a date, replace a photo, or edit specific wording." required></textarea>
            </div>
            <div class="workflow-actions">
              <button class="btn btn-gold" type="submit">Send CV revision request</button>
              <button class="btn" type="button" data-cv-action="cancel-revision">Cancel</button>
            </div>
            <p class="message" id="cvRevisionMessage" aria-live="polite"></p>
          </form>
        ` : ""}
      `;
    }

    const ownAssessment = isOwnCv && player.ownCvMode === "assessment" && !isCvApproved(player);
    const heading = isOwnCv
      ? (ownAssessment ? "Your own CV is awaiting assessment" : "Your own CV is being used on your profile")
      : (cvRevisionRequested ? "Your current CV is still available while we revise it" : "Your finished CV has been sent by Futxperform");
    const badgeLabel = isOwnCv
      ? (ownAssessment ? (player.ownCvAssessmentStatus || "Pending assessment") : "Own CV")
      : (cvRevisionRequested ? "Revision requested" : "Approved");

    finishedCvPanel.innerHTML = `
      <div class="finished-cv-ready">
        <div class="finished-cv-heading">
          <div>
            <span class="workflow-eyebrow">${isOwnCv ? "Uploaded CV" : (cvRevisionRequested ? "CV revision requested" : "CV ready")}</span>
            <h3>${escapeHtml(heading)}</h3>
            <p class="muted">${isOwnCv ? "You can open or download the CV you uploaded at any time." : "Preview the PDF below or download a copy for your records and Video Highlights folder."}</p>
          </div>
          ${badge(badgeLabel)}
        </div>
        <div class="workflow-actions finished-cv-actions">
          <a class="btn btn-gold" href="${escapeHtml(finishedCvObjectUrl)}" target="_blank" rel="noopener noreferrer">Open CV</a>
          <a class="btn" href="${escapeHtml(finishedCvObjectUrl)}" download="${escapeHtml(filename)}">Download CV</a>
          <span class="muted">${escapeHtml(filename)}</span>
        </div>
        ${revisionMarkup}
        <div class="cv-pdf-preview" aria-label="CV preview">
          ${isImageCv
            ? `<img class="cv-image-preview" src="${escapeHtml(finishedCvObjectUrl)}" alt="${escapeHtml(filename)}">`
            : `<object data="${escapeHtml(finishedCvObjectUrl)}" type="application/pdf" aria-label="${escapeHtml(filename)}">
                <div class="notice">PDF preview is not available in this browser. Use Open CV or Download CV above.</div>
              </object>`}
        </div>
      </div>
    `;
  } catch (error) {
    console.error(error);
    finishedCvPanel.innerHTML = `<div class="notice">We could not load your CV PDF. Please refresh and try again.</div>`;
  }
}

/* =========================================================
   FINISHED VIDEO
========================================================= */

function renderFinishedVideo(player) {
  if (!finishedVideoPanel) return;

  const finishedVideoUrl = getSafeUrl(player.editorLink);
  const ownVideoUrl = getSafeUrl(player.ownVideoUrl || player.sourceVideoUrl);
  const revisionDecision = String(player.revisionDecision || "").trim().toLowerCase();
  const videoStatus = String(player.videoStatus || "").trim().toLowerCase();

  if (!finishedVideoUrl && ownVideoUrl && player.ownVideoMode) {
    const awaitingAssessment = player.ownVideoMode === "assessment" && !isVideoApproved(player);
    finishedVideoPanel.innerHTML = `
      <div class="finished-video-review">
        <div class="finished-video-actions">
          <a class="btn btn-gold" href="${escapeHtml(ownVideoUrl)}" target="_blank" rel="noopener noreferrer">View your video</a>
          ${badge(awaitingAssessment ? (player.ownVideoAssessmentStatus || "Pending assessment") : "Using on profile")}
        </div>
        <div class="notice">
          ${awaitingAssessment ? "Your video has been sent to the Futxperform team for assessment." : "This is the video currently being used on your player profile."}
        </div>
      </div>
    `;
    return;
  }

  if (!finishedVideoUrl) {
    finishedVideoPanel.innerHTML = `
      <div class="notice">
        ${videoStatus === "submitted" || videoStatus === "sent to editor"
          ? "Your Google Drive folder has been received. The Futxperform team is preparing your highlights and will place the finished video link here when it is ready."
          : "Your finished video has not been uploaded yet. Complete the Video Highlights step first, then the Futxperform team will send the finished link here."}
      </div>
      ${videoEditPolicyMarkup()}
    `;
    return;
  }

  if (revisionDecision === "good to go" || revisionDecision === "approved") {
    finishedVideoPanel.innerHTML = `
      <div class="finished-video-review">
        <div class="finished-video-actions">
          <a class="btn btn-gold" href="${escapeHtml(finishedVideoUrl)}" target="_blank" rel="noopener noreferrer">View finished video</a>
          ${badge("Approved")}
        </div>
        <div class="notice video-approved-notice">Thank you. You approved the finished video and marked it as good to go.</div>
        ${videoEditPolicyMarkup()}
      </div>
    `;
    return;
  }

  if (revisionDecision === "revision requested") {
    finishedVideoPanel.innerHTML = `
      <div class="finished-video-review">
        <div class="finished-video-actions">
          <a class="btn btn-gold" href="${escapeHtml(finishedVideoUrl)}" target="_blank" rel="noopener noreferrer">View finished video</a>
          ${badge("Revision requested")}
        </div>
        <div class="response-preview"><strong>Your requested changes:</strong><p>${escapeHtml(player.revisionNotes || "No notes provided.")}</p></div>
        <div class="notice">Your revision request has been sent to the Futxperform team.</div>
        ${videoEditPolicyMarkup()}
      </div>
    `;
    return;
  }

  finishedVideoPanel.innerHTML = `
    <div class="finished-video-review">
      <div class="finished-video-actions">
        <a class="btn btn-gold" href="${escapeHtml(finishedVideoUrl)}" target="_blank" rel="noopener noreferrer">View finished video</a>
        <button class="btn btn-gold" type="button" data-video-action="approve">Good to go</button>
        <button class="btn" type="button" data-video-action="request-revision">Request revision</button>
      </div>
      ${videoEditPolicyMarkup()}
      ${revisionFormOpen ? `
        <form id="videoRevisionForm" class="revision-form">
          <div class="field">
            <label for="videoRevisionNotes">What would you like changed?</label>
            <textarea id="videoRevisionNotes" name="revisionNotes" placeholder="Describe the sections, text, clips or other details you want changed." required></textarea>
          </div>
          <div class="finished-video-actions">
            <button class="btn btn-gold" type="submit">Send revision request</button>
            <button class="btn" type="button" data-video-action="cancel-revision">Cancel</button>
          </div>
          <p class="message" id="videoRevisionMessage" aria-live="polite"></p>
        </form>
      ` : ""}
    </div>
  `;
}

/* =========================================================
   PROGRAMME CLOCK / 6TH-WEEK CALL / BI-WEEKLY CHECK-IN
========================================================= */

function renderProgramClock(player) {
  if (!programClockPanel) return;
  const timeline = getProgramTimeline(player);
  if (!timeline.startDate) {
    programClockPanel.innerHTML = '<div class="notice">Your programme start date has not been set yet.</div>';
    return;
  }

  const remaining = timeline.daysRemaining === null ? "—" : Math.max(0, timeline.daysRemaining);
  const endLabel = timeline.effectiveEndDate ? formatDate(toDateOnlyString(timeline.effectiveEndDate)) : "Not available";

  if (timeline.isPaused) {
    programClockPanel.innerHTML = `
      <div class="programme-clock paused">
        <div class="toolbar">
          <div>
            <strong>Programme paused</strong>
            <p class="muted">Your programme days are currently frozen.</p>
          </div>
          ${badge("Pause")}
        </div>
        <div class="notice programme-paused-notice">
          <strong>Reason:</strong>
          <p>${escapeHtml(player.pauseReason || "Your Futxperform admin has paused the programme.")}</p>
        </div>
        <div class="programme-clock-stats">
          <div><small>Active days completed</small><strong>${escapeHtml(String(timeline.activeDaysElapsed))}</strong></div>
          <div><small>Days remaining</small><strong>${escapeHtml(String(remaining))}</strong></div>
          <div><small>Current end date</small><strong>${escapeHtml(endLabel)}</strong></div>
        </div>
        <p class="muted">Your remaining days will continue automatically when Admin resumes your programme.</p>
      </div>
    `;
    return;
  }

  programClockPanel.innerHTML = `
    <div class="programme-clock">
      <div class="programme-clock-stats">
        <div><small>Active days completed</small><strong>${escapeHtml(String(timeline.activeDaysElapsed))}</strong></div>
        <div><small>Days remaining</small><strong>${escapeHtml(String(remaining))}</strong></div>
        <div><small>Current end date</small><strong>${escapeHtml(endLabel)}</strong></div>
      </div>
      ${timeline.pausedDays ? `<p class="muted">${escapeHtml(String(timeline.pausedDays))} paused day${timeline.pausedDays === 1 ? "" : "s"} have been protected and added back to your timeline.</p>` : ""}
    </div>
  `;
}

function renderSixthWeekCall(player, data) {
  if (!sixthWeekCallPanel) return;
  if (player.sixthWeekCallScheduledAt) {
    sixthWeekCallPanel.innerHTML = `
      <div class="sixth-week-call-booked">
        ${badge(player.sixthWeekCallCompletedAt ? "Completed" : "Scheduled")}
        <h3>${escapeHtml(formatDateTime(player.sixthWeekCallScheduledAt))}</h3>
        <p class="muted">${player.sixthWeekCallCompletedAt ? "Your 6th-week call has been completed." : "Your call with the Futxperform team is booked."}</p>
      </div>
    `;
    return;
  }

  const eligibility = getSixthWeekEligibility(player);
  if (!eligibility.eligible) {
    sixthWeekCallPanel.innerHTML = `
      <div class="notice">
        Your call scheduling will unlock during your 6th active programme week.
        ${eligibility.estimatedEligibleDate ? `<p class="muted">Estimated scheduling point: ${escapeHtml(formatDate(toDateOnlyString(eligibility.estimatedEligibleDate)))}</p>` : ""}
      </div>
    `;
    return;
  }

  if (String(player.playerStatus || "") === "Pause") {
    sixthWeekCallPanel.innerHTML = '<div class="notice">Call scheduling is paused with your programme and will continue when the programme resumes.</div>';
    return;
  }

  const now = new Date();
  const slots = (Array.isArray(data.bossCallSlots) ? data.bossCallSlots : [])
    .filter((slot) => !slot.bookedByPlayerId && slot.startAt && new Date(slot.startAt) > now)
    .sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)));

  sixthWeekCallPanel.innerHTML = slots.length ? `
    <div class="sixth-week-call-ready">
      <span class="workflow-eyebrow">6th-week milestone</span>
      <h3>Schedule your programme call</h3>
      <p>Choose one of the times currently opened by the Futxperform team.</p>
      <form id="sixthWeekCallForm" class="workflow-inline-form">
        <div class="field">
          <label for="sixthWeekCallSlot">Available call times</label>
          <select id="sixthWeekCallSlot" name="slotId" required>
            <option value="">Select a time</option>
            ${slots.map((slot) => `<option value="${escapeHtml(slot.id)}">${escapeHtml(formatDateTime(slot.startAt))}</option>`).join("")}
          </select>
        </div>
        <button class="btn btn-gold" type="submit">Schedule call</button>
        <p class="message" id="sixthWeekCallMessage" aria-live="polite"></p>
      </form>
    </div>
  ` : `
    <div class="notice">
      You are ready to schedule your 6th-week call, but no appointment times are open yet. The Futxperform team will add availability soon.
    </div>
  `;
}

function renderBiweeklyCheckin(player, data) {
  if (!biweeklyPanel) return;
  const config = data.biweeklyConfig || {};
  if (config.enabled === false || String(player.playerStatus || "").trim().toLowerCase() === "pause") {
    biweeklyPanel.innerHTML = "";
    return;
  }

  const pending = getPendingBiweeklyOccurrences(player, config, new Date())
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
  const current = pending[0] || null;
  if (!current) {
    biweeklyPanel.innerHTML = "";
    return;
  }

  const overdue = Boolean(current.checkinState?.overdue);
  biweeklyPanel.innerHTML = `
    <div class="notice ${overdue ? "checkin-overdue-notice" : ""}">
      <div>
        <strong>${overdue ? "Bi-Weekly Check-In overdue" : "Bi-Weekly Check-In due"}</strong>
        <p>Please complete your ${escapeHtml(formatDate(current.dueDate))} update under the <strong>Bi-Weekly Check-In</strong> tab.</p>
      </div>
      <a class="btn btn-gold btn-small" href="check-in.html">Open check-in</a>
    </div>
  `;
}

/* =========================================================
   ACTIVE PLAYER / NOT FOUND / MAIN RENDER
========================================================= */

function renderActivePlayer(player) {
  signedPlayerPanel.hidden = true;
  activePlayerDashboard.hidden = false;
  renderOnboardingSteps(player);
  renderPaymentPanel(player);
  const data = ensureCollections(loadData());
  renderProgramClock(player);
  renderSixthWeekCall(player, data);
  renderBiweeklyCheckin(player, data);
  renderFinishedCv(player);
  renderFinishedVideo(player);
}

function renderPlayerNotFound() {
  signedPlayerPanel.hidden = true;
  activePlayerDashboard.hidden = false;
  onboardingSteps.innerHTML = '<div class="notice">Player profile not found.</div>';
  paymentPanel.innerHTML = '<div class="notice">We could not locate a player profile for this account.</div>';
  if (programClockPanel) programClockPanel.innerHTML = '<div class="notice">Programme information is unavailable.</div>';
  if (sixthWeekCallPanel) sixthWeekCallPanel.innerHTML = '<div class="notice">Call scheduling information is unavailable.</div>';
  if (biweeklyPanel) biweeklyPanel.innerHTML = '<div class="notice">Bi-weekly check-in information is unavailable.</div>';
  if (finishedCvPanel) finishedCvPanel.innerHTML = '<div class="notice">Finished-CV information is unavailable.</div>';
  finishedVideoPanel.innerHTML = '<div class="notice">Finished-video information is unavailable.</div>';
}

function render() {
  const data = ensureCollections(loadData());
  const player = getCurrentPlayer(data);

  if (!player) {
    renderPlayerNotFound();
    return;
  }

  if (isPlayerSigned(player)) {
    renderSignedPlayer(player);
    return;
  }

  renderActivePlayer(player);
}

/* =========================================================
   WORKFLOW ACTIONS
========================================================= */

paymentPanel?.addEventListener("click", (event) => {
  const cvButton = event.target.closest("[data-cv-submitted]");
  const shortlistButton = event.target.closest("[data-shortlist-submitted]");

  if (!cvButton && !shortlistButton) return;

  const data = ensureCollections(loadData());
  const player = getCurrentPlayer(data);
  if (!player) return;

  if (cvButton) {
    const confirmed = window.confirm(
      "Confirm that you completed and submitted the Futxperform CV form?"
    );
    if (!confirmed) return;

    updatePlayer(player.id, {
      cvStatus: "Submitted",
      cvSubmittedAt: new Date().toISOString(),
      cvRevisionDecision: "",
      cvRevisionNotes: "",
      cvRevisionRequestedAt: "",
      cvRevisionResolvedAt: ""
    });
    render();
    return;
  }

  const confirmed = window.confirm(
    "Confirm that you completed and submitted the Futxperform shortlist form?"
  );
  if (!confirmed) return;

  updatePlayer(player.id, {
    shortlistStatus: "Submitted",
    shortlistApproved: false,
    shortlistSubmittedAt: new Date().toISOString()
  });
  render();
});

paymentPanel?.addEventListener("submit", async (event) => {
  const form = event.target.closest("form");
  if (!form) return;

  const data = ensureCollections(loadData());
  const player = getCurrentPlayer(data);
  if (!player) return;

  if (form.id === "ownCvForm") {
    event.preventDefault();
    const file = form.querySelector('input[name="cvFile"]')?.files?.[0];
    const mode = String(new FormData(form).get("mode") || "assessment");
    const message = form.querySelector("#ownCvMessage");
    if (!file) { if (message) message.textContent = "Choose a CV file first."; return; }
    const ownCvTypeOk = file.type === "application/pdf" || file.type === "image/jpeg" || /\.(pdf|jpe?g)$/i.test(file.name);
    if (!ownCvTypeOk) { if (message) message.textContent = "Please upload a PDF or JPG file."; return; }
    if (file.size > MAX_OWN_CV_SIZE) { if (message) message.textContent = "Please use a file smaller than 15 MB."; return; }
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    if (message) message.textContent = "Uploading your CV…";
    try {
      const fileKey = `own-cv:${player.id}`;
      await savePortalFile(fileKey, file);
      updatePlayer(player.id, {
        ownCvFileKey: fileKey,
        ownCvFileName: file.name,
        ownCvFileSize: file.size,
        ownCvUploadedAt: new Date().toISOString(),
        ownCvMode: mode === "profile" ? "profile" : "assessment",
        ownCvAssessmentStatus: mode === "assessment" ? "Pending assessment" : "",
        cvStatus: mode === "profile" ? "Own CV" : "Submitted",
        cvSubmittedAt: new Date().toISOString()
      });
      render();
    } catch (error) {
      if (message) message.textContent = error?.message || "Unable to upload your CV.";
      if (submit) submit.disabled = false;
    }
    return;
  }

  if (form.id === "ownVideoForm") {
    event.preventDefault();
    const formData = new FormData(form);
    const url = getSafeUrl(formData.get("videoUrl"));
    const mode = String(formData.get("mode") || "assessment");
    const message = form.querySelector("#ownVideoMessage");
    if (!url) { if (message) message.textContent = "Enter a valid video link beginning with http:// or https://."; return; }
    updatePlayer(player.id, {
      ownVideoUrl: url,
      sourceVideoUrl: url,
      ownVideoMode: mode === "profile" ? "profile" : "assessment",
      ownVideoAssessmentStatus: mode === "assessment" ? "Pending assessment" : "",
      ownVideoSubmittedAt: new Date().toISOString(),
      videoStatus: mode === "profile" ? "Approved" : "Submitted"
    });
    render();
    return;
  }

  if (form.id === "paymentReceiptForm") {
    event.preventDefault();
    const file = form.querySelector('input[name="receipt"]')?.files?.[0];
    const message = form.querySelector("#paymentReceiptMessage");
    if (!file) { if (message) message.textContent = "Choose a receipt or proof file first."; return; }
    const allowed = file.type === "application/pdf" || ["image/jpeg", "image/png", "image/webp"].includes(file.type) || /\.(pdf|jpe?g|png|webp)$/i.test(file.name);
    if (!allowed) { if (message) message.textContent = "Use a PDF, JPG, PNG or WebP file."; return; }
    if (file.size > MAX_RECEIPT_SIZE) { if (message) message.textContent = "Please use a file smaller than 15 MB."; return; }
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    if (message) message.textContent = "Uploading receipt…";
    try {
      const fileKey = `payment-receipt:${player.id}`;
      await savePortalFile(fileKey, file);
      updatePlayer(player.id, {
        paymentReceiptFileKey: fileKey,
        paymentReceiptFileName: file.name,
        paymentReceiptFileSize: file.size,
        paymentReceiptSubmittedAt: new Date().toISOString(),
        paymentReceiptStatus: "Pending approval",
        paymentReceiptReviewedAt: ""
      });
      render();
    } catch (error) {
      if (message) message.textContent = error?.message || "Unable to upload the receipt.";
      if (submit) submit.disabled = false;
    }
    return;
  }

  if (form.id !== "paymentDateForm") return;
  event.preventDefault();
  const formData = new FormData(form);
  const paymentDate = String(formData.get("paymentDate") || "").trim();
  const message = form.querySelector("#paymentDateMessage");
  if (!paymentDate) {
    if (message) message.textContent = "Choose the date for your next payment.";
    return;
  }
  updatePlayer(player.id, { paymentDate });
  render();
});

sixthWeekCallPanel?.addEventListener("submit", (event) => {
  const form = event.target.closest("#sixthWeekCallForm");
  if (!form) return;
  event.preventDefault();

  const formData = new FormData(form);
  const slotId = String(formData.get("slotId") || "").trim();
  const message = form.querySelector("#sixthWeekCallMessage");
  if (!slotId) {
    if (message) message.textContent = "Choose an available call time.";
    return;
  }

  const data = ensureCollections(loadData());
  const player = getCurrentPlayer(data);
  const slot = (Array.isArray(data.bossCallSlots) ? data.bossCallSlots : []).find((item) => item.id === slotId);
  if (!player || !slot || slot.bookedByPlayerId) {
    if (message) message.textContent = "That time is no longer available. Please refresh and choose another.";
    return;
  }

  slot.bookedByPlayerId = player.id;
  player.sixthWeekCallScheduledAt = slot.startAt;
  player.sixthWeekCallSlotId = slot.id;
  player.sixthWeekCallBookedAt = new Date().toISOString();
  player.sixthWeekCallCompletedAt = "";
  saveData(data);
  render();
});

/* =========================================================
   CV REVISION ACTIONS
========================================================= */

finishedCvPanel?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-cv-action]");
  if (!button) return;

  const action = button.dataset.cvAction;
  const data = ensureCollections(loadData());
  const player = getCurrentPlayer(data);
  if (!player) return;

  if (action === "request-revision") {
    cvRevisionFormOpen = true;
    renderFinishedCv(player).then(() => {
      document.querySelector("#cvRevisionNotes")?.focus();
    });
    return;
  }

  if (action === "cancel-revision") {
    cvRevisionFormOpen = false;
    renderFinishedCv(player);
  }
});

finishedCvPanel?.addEventListener("submit", (event) => {
  const form = event.target.closest("#cvRevisionForm");
  if (!form) return;

  event.preventDefault();

  const formData = new FormData(form);
  const notes = String(formData.get("cvRevisionNotes") || "").trim();
  const message = form.querySelector("#cvRevisionMessage");

  if (!notes) {
    if (message) message.textContent = "Please describe what you want changed in your CV.";
    return;
  }

  const data = ensureCollections(loadData());
  const player = getCurrentPlayer(data);
  if (!player) {
    if (message) message.textContent = "Player profile not found.";
    return;
  }

  updatePlayer(player.id, {
    cvStatus: "Revision requested",
    cvRevisionDecision: "Revision requested",
    cvRevisionNotes: notes,
    cvRevisionRequestedAt: new Date().toISOString(),
    cvRevisionResolvedAt: ""
  });

  cvRevisionFormOpen = false;
  render();
});

/* =========================================================
   VIDEO REVIEW ACTIONS
========================================================= */

finishedVideoPanel?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-video-action]");
  if (!button) return;

  const action = button.dataset.videoAction;
  const data = ensureCollections(loadData());
  const player = getCurrentPlayer(data);
  if (!player) return;

  if (action === "request-revision") {
    revisionFormOpen = true;
    renderFinishedVideo(player);
    document.querySelector("#videoRevisionNotes")?.focus();
    return;
  }

  if (action === "cancel-revision") {
    revisionFormOpen = false;
    renderFinishedVideo(player);
    return;
  }

  if (action === "approve") {
    const confirmed = window.confirm("Confirm that the finished video is good to go?");
    if (!confirmed) return;

    updatePlayer(player.id, {
      revisionDecision: "Good to go",
      revisionNotes: "",
      revisionRequestedAt: "",
      playerVideoRespondedAt: new Date().toISOString(),
      videoStatus: "Approved",
      videoUrl: getSafeUrl(player.editorLink) || player.videoUrl || ""
    });

    revisionFormOpen = false;
    render();
  }
});

finishedVideoPanel?.addEventListener("submit", (event) => {
  const revisionForm = event.target.closest("#videoRevisionForm");
  if (!revisionForm) return;

  event.preventDefault();
  const formData = new FormData(revisionForm);
  const revisionNotes = String(formData.get("revisionNotes") || "").trim();
  const message = revisionForm.querySelector("#videoRevisionMessage");

  if (!revisionNotes) {
    if (message) message.textContent = "Please describe what you want changed.";
    return;
  }

  const data = ensureCollections(loadData());
  const player = getCurrentPlayer(data);

  if (!player) {
    if (message) message.textContent = "Player profile not found.";
    return;
  }

  const now = new Date().toISOString();
  updatePlayer(player.id, {
    revisionDecision: "Revision requested",
    revisionNotes,
    revisionRequestedAt: now,
    playerVideoRespondedAt: now,
    videoStatus: "Revision requested"
  });

  revisionFormOpen = false;
  render();
});

window.addEventListener("storage", render);
window.addEventListener("pagehide", clearFinishedCvObjectUrl);
render();
