import {
  getPlayerPassportCountries,
  getPassportRegion,
  formatPassportCountries
} from "./passport-region.js?v=3";

const STORAGE_KEY = "fxp_portal_cache_v1";

/* =========================================================
   EMPTY LOCAL CACHE SHAPE
========================================================= */

const seed = {
  partners: [],
  players: [],
  completedPlayers: [],
  opportunities: [],
  applications: [],
  messages: [],
  bossCallSlots: [],
  biweeklyConfig: {
    enabled: true,
    anchorDate: "2026-08-05",
    formUrl: ""
  }
};

/* =========================================================
   GENERAL HELPERS
========================================================= */

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/* =========================================================
   PLAYER NORMALIZATION
========================================================= */

function isCompletedPlayerRecord(player) {
  // Shortlist-completed customers stay in Active regardless of prior completion state.
  if (player?.shortlistComplete) return false;
  const status = String(player?.playerStatus || "").trim().toLowerCase();
  const portalStatus = String(player?.portalStatus || "").trim().toLowerCase();
  return Boolean(player?.programCompleted)
    || status.startsWith("completed")
    || portalStatus === "complete";
}

function normalizePlayer(player) {
  const safePlayer =
    player && typeof player === "object"
      ? player
      : {};

  if (!Array.isArray(safePlayer.positions)) {
    safePlayer.positions = [];
  }

  if (!Array.isArray(safePlayer.partners)) {
    safePlayer.partners = [];
  }

  if (typeof safePlayer.email !== "string") {
    safePlayer.email = "";
  }

  if (typeof safePlayer.phone !== "string") {
    safePlayer.phone = "";
  }

  const allowedPlayerStatuses = [
    "Active",
    "Pause",
    "Completed - Signed",
    "Completed - Unresponsive",
    "Extended"
  ];

  if (!allowedPlayerStatuses.includes(safePlayer.playerStatus)) {
    const legacyStatus = String(safePlayer.status || "").toLowerCase();
    const legacyPortalStatus = String(safePlayer.portalStatus || "").toLowerCase();

    safePlayer.playerStatus =
      legacyStatus === "complete" || legacyPortalStatus === "complete"
        ? "Completed - Signed"
        : "Active";
  }

  if (typeof safePlayer.playerStatusUpdatedAt !== "string") {
    safePlayer.playerStatusUpdatedAt = "";
  }

  if (typeof safePlayer.signedCountry !== "string") {
    safePlayer.signedCountry = "";
  }

  if (typeof safePlayer.signedDivision !== "string") {
    safePlayer.signedDivision = "";
  }

  if (typeof safePlayer.statusNotes !== "string") {
    safePlayer.statusNotes = "";
  }

  if (
    typeof safePlayer.opportunityStatus !==
    "string"
  ) {
    safePlayer.opportunityStatus = "";
  }

  if (
    typeof safePlayer.portalStatus !==
    "string"
  ) {
    safePlayer.portalStatus =
      safePlayer.opportunityStatus
        .trim()
        .toLowerCase() === "signed"
        ? "complete"
        : "active";
  }

  if (
    typeof safePlayer.opportunityUpdatedAt !==
    "string"
  ) {
    safePlayer.opportunityUpdatedAt = "";
  }

  if (
    typeof safePlayer.signedAt !== "string"
  ) {
    safePlayer.signedAt = "";
  }

  if (
    typeof safePlayer.completedAt !== "string"
  ) {
    safePlayer.completedAt = "";
  }

  /*
   * Read passportCountries first.
   *
   * For older records that only contain passportCountry,
   * getPlayerPassportCountries() converts the old value into
   * the new array format.
   */
  const passportCountries =
    getPlayerPassportCountries(safePlayer);

  safePlayer.passportCountries =
    passportCountries;

  /*
   * Display multiple passports as:
   * Ghana, Ireland
   */
  safePlayer.passportCountry =
    passportCountries.length
      ? formatPassportCountries(
          passportCountries
        )
      : "";

  /*
   * If any passport is from an EU member country,
   * the player is classified as EU.
   */
  const ghlPassportRegion = String(
    safePlayer.passportRegion || ""
  ).trim();

  /*
   * Passport Region is derived from Passport Country/Countries.
   * If a player has multiple passports and at least one is EU,
   * EU takes priority. Only fall back to the GHL Passport Region
   * field when no passport country is recorded.
   */
  safePlayer.passportRegion = passportCountries.length
    ? getPassportRegion(passportCountries)
    : (ghlPassportRegion || "Not recorded");

      if (
  typeof safePlayer.editorLink !==
  "string"
) {
  safePlayer.editorLink = "";
}

if (typeof safePlayer.videoEditorName !== "string") {
  safePlayer.videoEditorName = "";
}

if (typeof safePlayer.rawVideoNotes !== "string") {
  safePlayer.rawVideoNotes = "";
}

if (!Array.isArray(safePlayer.videoWorkflowTags)) {
  safePlayer.videoWorkflowTags = [];
}

safePlayer.videoWorkflowTags = safePlayer.videoWorkflowTags
  .map((tag) => String(tag || "").trim().toLowerCase())
  .filter(Boolean);

if (
  typeof safePlayer.revisionDecision !==
  "string"
) {
  safePlayer.revisionDecision = "";
}

if (
  typeof safePlayer.revisionNotes !==
  "string"
) {
  safePlayer.revisionNotes = "";
}

if (
  typeof safePlayer.videoSentAt !==
  "string"
) {
  safePlayer.videoSentAt = "";
}

if (
  typeof safePlayer.playerVideoRespondedAt !==
  "string"
) {
  safePlayer.playerVideoRespondedAt = "";
}

if (
  typeof safePlayer.revisionRequestedAt !==
  "string"
) {
  safePlayer.revisionRequestedAt = "";
}

if (typeof safePlayer.cvSubmittedAt !== "string") {
  safePlayer.cvSubmittedAt = "";
}

if (typeof safePlayer.finalCvFileKey !== "string") {
  safePlayer.finalCvFileKey = "";
}

if (typeof safePlayer.finalCvFileName !== "string") {
  safePlayer.finalCvFileName = "";
}

if (typeof safePlayer.finalCvFileSize !== "number") {
  safePlayer.finalCvFileSize = 0;
}

if (typeof safePlayer.finalCvUploadedAt !== "string") {
  safePlayer.finalCvUploadedAt = "";
}

if (typeof safePlayer.ownCvFileKey !== "string") safePlayer.ownCvFileKey = "";
if (typeof safePlayer.ownCvFileName !== "string") safePlayer.ownCvFileName = "";
if (typeof safePlayer.ownCvFileSize !== "number") safePlayer.ownCvFileSize = 0;
if (typeof safePlayer.ownCvUploadedAt !== "string") safePlayer.ownCvUploadedAt = "";
if (!["", "assessment", "profile"].includes(safePlayer.ownCvMode)) safePlayer.ownCvMode = "";
if (typeof safePlayer.ownCvAssessmentStatus !== "string") safePlayer.ownCvAssessmentStatus = "";
if (typeof safePlayer.gmailCvUrl !== "string") safePlayer.gmailCvUrl = "";
if (typeof safePlayer.gmailCvMessageId !== "string") safePlayer.gmailCvMessageId = "";
if (typeof safePlayer.gmailCvSubject !== "string") safePlayer.gmailCvSubject = "";
if (typeof safePlayer.gmailCvEmailDate !== "string") safePlayer.gmailCvEmailDate = "";
if (typeof safePlayer.gmailCvImportedAt !== "string") safePlayer.gmailCvImportedAt = "";
if (typeof safePlayer.gmailCvMatchedBy !== "string") safePlayer.gmailCvMatchedBy = "";

if (typeof safePlayer.cvRevisionDecision !== "string") {
  safePlayer.cvRevisionDecision = "";
}

if (typeof safePlayer.cvRevisionNotes !== "string") {
  safePlayer.cvRevisionNotes = "";
}

if (typeof safePlayer.cvRevisionRequestedAt !== "string") {
  safePlayer.cvRevisionRequestedAt = "";
}

if (typeof safePlayer.cvRevisionResolvedAt !== "string") {
  safePlayer.cvRevisionResolvedAt = "";
}

if (typeof safePlayer.videoAssetsSubmittedAt !== "string") {
  safePlayer.videoAssetsSubmittedAt = "";
}

if (typeof safePlayer.ownVideoUrl !== "string") safePlayer.ownVideoUrl = "";
if (!["", "assessment", "profile"].includes(safePlayer.ownVideoMode)) safePlayer.ownVideoMode = "";
if (typeof safePlayer.ownVideoAssessmentStatus !== "string") safePlayer.ownVideoAssessmentStatus = "";
if (typeof safePlayer.ownVideoSubmittedAt !== "string") safePlayer.ownVideoSubmittedAt = "";

if (typeof safePlayer.shortlistSubmittedAt !== "string") {
  safePlayer.shortlistSubmittedAt = "";
}

if (typeof safePlayer.paymentDate !== "string") {
  safePlayer.paymentDate = "";
}

if (typeof safePlayer.paymentReceiptFileKey !== "string") safePlayer.paymentReceiptFileKey = "";
if (typeof safePlayer.paymentReceiptFileName !== "string") safePlayer.paymentReceiptFileName = "";
if (typeof safePlayer.paymentReceiptFileSize !== "number") safePlayer.paymentReceiptFileSize = 0;
if (typeof safePlayer.paymentReceiptSubmittedAt !== "string") safePlayer.paymentReceiptSubmittedAt = "";
if (typeof safePlayer.paymentReceiptStatus !== "string") safePlayer.paymentReceiptStatus = "";
if (typeof safePlayer.paymentReceiptReviewedAt !== "string") safePlayer.paymentReceiptReviewedAt = "";

const normalizedWindow = String(safePlayer.window || "").trim().toLowerCase();
safePlayer.window = normalizedWindow === "single" || normalizedWindow === "double" ? normalizedWindow : "";

if (typeof safePlayer.driveUrl !== "string") {
  safePlayer.driveUrl = "";
}

if (typeof safePlayer.programStartDate !== "string") {
  safePlayer.programStartDate = "";
}

if (typeof safePlayer.extensionDate !== "string") {
  safePlayer.extensionDate = "";
}

if (typeof safePlayer.pauseReason !== "string") {
  safePlayer.pauseReason = "";
}

if (typeof safePlayer.pauseStartedAt !== "string") {
  safePlayer.pauseStartedAt = "";
}

if (typeof safePlayer.pausePreviousStatus !== "string") {
  safePlayer.pausePreviousStatus = "";
}

if (!Array.isArray(safePlayer.pauseHistory)) {
  safePlayer.pauseHistory = [];
}

safePlayer.pauseHistory = safePlayer.pauseHistory
  .filter((item) => item && typeof item === "object")
  .map((item) => ({
    startedAt: typeof item.startedAt === "string" ? item.startedAt : "",
    resumedAt: typeof item.resumedAt === "string" ? item.resumedAt : "",
    reason: typeof item.reason === "string" ? item.reason : ""
  }));

if (typeof safePlayer.sixthWeekCallScheduledAt !== "string") {
  safePlayer.sixthWeekCallScheduledAt = "";
}

if (typeof safePlayer.sixthWeekCallSlotId !== "string") {
  safePlayer.sixthWeekCallSlotId = "";
}

if (typeof safePlayer.sixthWeekCallBookedAt !== "string") {
  safePlayer.sixthWeekCallBookedAt = "";
}

if (typeof safePlayer.sixthWeekCallCompletedAt !== "string") {
  safePlayer.sixthWeekCallCompletedAt = "";
}

if (!Array.isArray(safePlayer.biweeklyResponses)) {
  safePlayer.biweeklyResponses = [];
}

safePlayer.biweeklyResponses = safePlayer.biweeklyResponses
  .filter((item) => item && typeof item === "object")
  .map((item) => ({
    dueDate: typeof item.dueDate === "string" ? item.dueDate : "",
    respondedAt: typeof item.respondedAt === "string" ? item.respondedAt : "",
    notes: typeof item.notes === "string" ? item.notes : "",
    source: typeof item.source === "string" ? item.source : "player",
    physicalRating: Number.isFinite(Number(item.physicalRating)) ? Math.min(10, Math.max(0, Number(item.physicalRating))) : 0,
    motivationRating: Number.isFinite(Number(item.motivationRating)) ? Math.min(10, Math.max(0, Number(item.motivationRating))) : 0,
    injuryStatus: typeof item.injuryStatus === "string" ? item.injuryStatus : "",
    injuryDetails: typeof item.injuryDetails === "string" ? item.injuryDetails : "",
    playedMatches: typeof item.playedMatches === "string" ? item.playedMatches : "",
    matchSummary: typeof item.matchSummary === "string" ? item.matchSummary : "",
    positiveUpdates: typeof item.positiveUpdates === "string" ? item.positiveUpdates : "",
    newMedia: typeof item.newMedia === "string" ? item.newMedia : "",
    mediaDriveUrl: typeof item.mediaDriveUrl === "string" ? item.mediaDriveUrl : "",
    mediaConsent: Boolean(item.mediaConsent),
    needsSupport: typeof item.needsSupport === "string" ? item.needsSupport : "",
    supportDetails: typeof item.supportDetails === "string" ? item.supportDetails : "",
    additionalUpdates: typeof item.additionalUpdates === "string" ? item.additionalUpdates : ""
  }));

if (isCompletedPlayerRecord(safePlayer)) {
  // Check-in responses are only retained while a player is active. Once the
  // programme is completed, remove them from the browser cache as well as the
  // Cloudflare overlay so completed players do not keep consuming storage.
  safePlayer.biweeklyResponses = [];
}

if (!Array.isArray(safePlayer.bestVideos)) {
  safePlayer.bestVideos = [];
}

safePlayer.bestVideos = safePlayer.bestVideos
  .filter((item) => item && typeof item === "object")
  .map((item, index) => ({
    id: typeof item.id === "string" && item.id ? item.id : `best-video-${index + 1}`,
    title: typeof item.title === "string" ? item.title : "",
    url: typeof item.url === "string" ? item.url : "",
    notes: typeof item.notes === "string" ? item.notes : "",
    submittedAt: typeof item.submittedAt === "string" ? item.submittedAt : ""
  }))
  .filter((item) => item.url)
  .slice(0, 12);

if (typeof safePlayer.hadTrial !== "boolean") {
  safePlayer.hadTrial = false;
}

if (typeof safePlayer.trialCountry !== "string") {
  safePlayer.trialCountry = "";
}

if (typeof safePlayer.trialDivision !== "string") {
  safePlayer.trialDivision = "";
}

if (typeof safePlayer.trialNotes !== "string") {
  safePlayer.trialNotes = "";
}

  return safePlayer;
}

/* =========================================================
   APPLICATION NORMALIZATION
========================================================= */

function normalizeApplication(application) {
  const safeApplication =
    application &&
    typeof application === "object"
      ? application
      : {};

  if (
    typeof safeApplication.status !==
    "string"
  ) {
    safeApplication.status =
      "Pending review";
  }

  if (
    typeof safeApplication.adminDecision !==
    "string"
  ) {
    safeApplication.adminDecision = "";
  }

  if (
    typeof safeApplication.adminMessage !==
    "string"
  ) {
    safeApplication.adminMessage = "";
  }

  if (
    typeof safeApplication.reminderOpen !==
    "boolean"
  ) {
    safeApplication.reminderOpen = false;
  }

  return safeApplication;
}

/* =========================================================
   PLAYER MESSAGE NORMALIZATION
========================================================= */

function normalizeMessage(message) {
  const safeMessage = message && typeof message === "object" ? message : {};

  if (typeof safeMessage.id !== "string") safeMessage.id = "";
  if (typeof safeMessage.playerId !== "string") safeMessage.playerId = "";
  if (!["team", "player"].includes(safeMessage.senderRole)) safeMessage.senderRole = "player";
  if (typeof safeMessage.senderName !== "string") safeMessage.senderName = "";
  if (typeof safeMessage.text !== "string") safeMessage.text = "";
  if (typeof safeMessage.sentAt !== "string") safeMessage.sentAt = "";

  // Read receipts are tracked separately for Admin and the player.
  if (typeof safeMessage.readByTeam !== "boolean") {
    safeMessage.readByTeam = safeMessage.senderRole === "team";
  }
  if (typeof safeMessage.readByPlayer !== "boolean") {
    safeMessage.readByPlayer = safeMessage.senderRole === "player";
  }

  return safeMessage;
}

/* =========================================================
   DATA MIGRATION

   This updates older localStorage data without deleting it.
========================================================= */

function normalizeData(data) {
  const safeData =
    data && typeof data === "object"
      ? data
      : {};

  if (!Array.isArray(safeData.partners)) {
    safeData.partners = [];
  }

  if (!Array.isArray(safeData.players)) {
    safeData.players = [];
  }

  if (
    !Array.isArray(
      safeData.completedPlayers
    )
  ) {
    safeData.completedPlayers = [];
  }

  if (
    !Array.isArray(safeData.opportunities)
  ) {
    safeData.opportunities = [];
  }

  if (!Array.isArray(safeData.applications)) {
    safeData.applications = [];
  }

  if (!Array.isArray(safeData.messages)) {
    safeData.messages = [];
  }

  if (!Array.isArray(safeData.bossCallSlots)) {
    safeData.bossCallSlots = [];
  }

  safeData.bossCallSlots = safeData.bossCallSlots
    .filter((slot) => slot && typeof slot === "object")
    .map((slot) => ({
      id: typeof slot.id === "string" ? slot.id : "",
      startAt: typeof slot.startAt === "string" ? slot.startAt : "",
      bookedByPlayerId: typeof slot.bookedByPlayerId === "string" ? slot.bookedByPlayerId : "",
      createdAt: typeof slot.createdAt === "string" ? slot.createdAt : ""
    }));

  if (!safeData.biweeklyConfig || typeof safeData.biweeklyConfig !== "object") {
    safeData.biweeklyConfig = {};
  }

  safeData.biweeklyConfig = {
    enabled: safeData.biweeklyConfig.enabled !== false,
    anchorDate: typeof safeData.biweeklyConfig.anchorDate === "string"
      ? safeData.biweeklyConfig.anchorDate
      : "2026-08-05",
    formUrl: typeof safeData.biweeklyConfig.formUrl === "string"
      ? safeData.biweeklyConfig.formUrl
      : ""
  };

  safeData.players =
    safeData.players.map(normalizePlayer);

  safeData.completedPlayers =
    safeData.completedPlayers.map(
      (player) => ({
        ...normalizePlayer(player),
        opportunityStatus: "signed",
        portalStatus: "complete"
      })
    );

  safeData.applications =
    safeData.applications.map(
      normalizeApplication
    );

  safeData.messages =
    safeData.messages.map(normalizeMessage);

  return safeData;
}

/* =========================================================
   PROGRAMME CLOCK / PAUSE HELPERS
========================================================= */

function parseDateOnlyValue(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;

  if (raw.includes("T")) {
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return null;
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  const match = raw.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDate(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addCalendarDays(date, days) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + Number(days || 0));
  return next;
}

function calendarDayDiff(later, earlier) {
  const a = startOfDate(later);
  const b = startOfDate(earlier);
  if (!a || !b) return 0;
  return Math.round((a.getTime() - b.getTime()) / (24 * 60 * 60 * 1000));
}

export function toDateOnlyString(date) {
  const value = startOfDate(date);
  if (!value) return "";
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

export function getPlayerPausedDays(player, asOf = new Date()) {
  const through = startOfDate(asOf) || startOfDate(new Date());
  if (!through) return 0;
  let total = 0;

  const history = Array.isArray(player?.pauseHistory) ? player.pauseHistory : [];
  history.forEach((pause) => {
    const start = parseDateOnlyValue(pause.startedAt);
    const end = parseDateOnlyValue(pause.resumedAt);
    if (!start || !end || end <= start) return;
    total += Math.max(0, calendarDayDiff(end, start));
  });

  if (String(player?.playerStatus || "") === "Pause" && player?.pauseStartedAt) {
    const currentStart = parseDateOnlyValue(player.pauseStartedAt);
    if (currentStart && through > currentStart) {
      total += Math.max(0, calendarDayDiff(through, currentStart));
    }
  }

  return total;
}

export function getProgramTimeline(player, asOf = new Date()) {
  const start = parseDateOnlyValue(player?.programStartDate);
  const today = startOfDate(asOf) || startOfDate(new Date());
  if (!start || !today) {
    return {
      startDate: null,
      standardEndDate: null,
      baseEndDate: null,
      effectiveEndDate: null,
      pausedDays: 0,
      activeDaysElapsed: 0,
      daysRemaining: null,
      isPaused: String(player?.playerStatus || "") === "Pause"
    };
  }

  const standardEndDate = addCalendarDays(start, 30);
  const extension = parseDateOnlyValue(player?.extensionDate);
  const baseEndDate = extension || standardEndDate;
  const pausedDays = getPlayerPausedDays(player, today);
  const effectiveEndDate = addCalendarDays(baseEndDate, pausedDays);
  const activeDaysElapsed = Math.max(0, calendarDayDiff(today, start) - pausedDays);
  const daysRemaining = effectiveEndDate ? calendarDayDiff(effectiveEndDate, today) : null;

  return {
    startDate: start,
    standardEndDate,
    baseEndDate,
    effectiveEndDate,
    pausedDays,
    activeDaysElapsed,
    daysRemaining,
    isPaused: String(player?.playerStatus || "") === "Pause"
  };
}

export function getSixthWeekEligibility(player, asOf = new Date()) {
  const timeline = getProgramTimeline(player, asOf);
  const start = timeline.startDate;
  const estimatedEligibleDate = start
    ? addCalendarDays(start, 35 + timeline.pausedDays)
    : null;
  return {
    eligible: Boolean(start && timeline.activeDaysElapsed >= 35),
    activeDaysElapsed: timeline.activeDaysElapsed,
    estimatedEligibleDate
  };
}

export function isPlayerPausedOnDate(player, dateValue) {
  const target = startOfDate(dateValue);
  if (!target) return false;

  const history = Array.isArray(player?.pauseHistory) ? player.pauseHistory : [];
  const inHistory = history.some((pause) => {
    const start = parseDateOnlyValue(pause.startedAt);
    const end = parseDateOnlyValue(pause.resumedAt);
    return Boolean(start && end && target >= start && target < end);
  });
  if (inHistory) return true;

  if (String(player?.playerStatus || "") === "Pause" && player?.pauseStartedAt) {
    const start = parseDateOnlyValue(player.pauseStartedAt);
    return Boolean(start && target >= start);
  }

  return false;
}

function nextEligibleBiweeklyDueAfter(player, dueDate) {
  let next = addCalendarDays(dueDate, 14);
  let guard = 0;
  while (next && guard < 200) {
    guard += 1;
    if (!isPlayerPausedOnDate(player, next)) return next;
    next = addCalendarDays(next, 14);
  }
  return null;
}

export function getBiweeklyOccurrenceState(player, config, occurrence, asOf = new Date()) {
  const today = startOfDate(asOf);
  const due = parseDateOnlyValue(occurrence?.dueDate || occurrence?.due);
  const response = occurrence?.response || null;

  if (!today || !due) {
    return {
      status: "unknown",
      canSubmit: false,
      missed: false,
      overdue: false,
      openDate: null,
      closeDate: null
    };
  }

  const openDate = addCalendarDays(due, -1);
  const nextDue = nextEligibleBiweeklyDueAfter(player, due);
  // The previous check-in closes exactly one day before the next eligible
  // bi-weekly due date. On that same day the next check-in window opens.
  const closeDate = nextDue ? addCalendarDays(nextDue, -1) : addCalendarDays(due, 13);

  if (response?.respondedAt) {
    return {
      status: "fulfilled",
      canSubmit: false,
      missed: false,
      overdue: false,
      openDate,
      closeDate
    };
  }

  if (today < openDate) {
    return {
      status: "upcoming",
      canSubmit: false,
      missed: false,
      overdue: false,
      openDate,
      closeDate
    };
  }

  if (closeDate && today >= closeDate) {
    return {
      status: "missed",
      canSubmit: false,
      missed: true,
      overdue: true,
      openDate,
      closeDate
    };
  }

  const overdue = today > due;
  return {
    status: overdue ? "overdue" : "ready",
    canSubmit: true,
    missed: false,
    overdue,
    openDate,
    closeDate
  };
}

export function getBiweeklyOccurrences(player, config, asOf = new Date()) {
  if (config?.enabled === false || isCompletedPlayerRecord(player)) return [];
  const anchor = parseDateOnlyValue(config?.anchorDate);
  const programmeStart = parseDateOnlyValue(player?.programStartDate);
  const through = startOfDate(asOf);
  if (!anchor || !programmeStart || !through) return [];

  const responses = Array.isArray(player?.biweeklyResponses) ? player.biweeklyResponses : [];
  const results = [];

  let due = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  while (due < programmeStart) due = addCalendarDays(due, 14);

  let guard = 0;
  while (due && due <= through && guard < 200) {
    guard += 1;
    if (!isPlayerPausedOnDate(player, due)) {
      const dueDate = toDateOnlyString(due);
      const response = responses.find((item) => item.dueDate === dueDate) || null;
      results.push({ dueDate, due: new Date(due), response });
    }
    due = addCalendarDays(due, 14);
  }

  return results;
}

export function getPendingBiweeklyOccurrences(player, config, asOf = new Date()) {
  const today = startOfDate(asOf);
  if (!today) return [];

  // Include tomorrow so the next form becomes available one calendar day
  // before its scheduled bi-weekly date.
  const through = addCalendarDays(today, 1);
  return getBiweeklyOccurrences(player, config, through)
    .map((item) => ({
      ...item,
      checkinState: getBiweeklyOccurrenceState(player, config, item, today)
    }))
    .filter((item) => !item.response?.respondedAt && item.checkinState.canSubmit)
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
}

export function getNextBiweeklyDueDate(player, config, asOf = new Date()) {
  if (config?.enabled === false || isCompletedPlayerRecord(player)) return null;
  const anchor = parseDateOnlyValue(config?.anchorDate);
  const programmeStart = parseDateOnlyValue(player?.programStartDate);
  const today = startOfDate(asOf);
  if (!anchor || !programmeStart || !today) return null;
  const responses = Array.isArray(player?.biweeklyResponses) ? player.biweeklyResponses : [];

  let due = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  while (due < programmeStart || due < today) due = addCalendarDays(due, 14);

  let guard = 0;
  while (due && guard < 50) {
    guard += 1;
    if (!isPlayerPausedOnDate(player, due)) {
      const dueDate = toDateOnlyString(due);
      const answered = responses.some((item) => item?.dueDate === dueDate && item?.respondedAt);
      if (!answered) return due;
    }
    due = addCalendarDays(due, 14);
  }
  return null;
}

export function recordBiweeklyResponse(playerId, dueDate, notes = "", source = "player") {
  const data = loadData();
  const player = data.players.find((item) => item.id === playerId)
    || data.completedPlayers.find((item) => item.id === playerId);
  if (!player || !dueDate) return null;
  if (!Array.isArray(player.biweeklyResponses)) player.biweeklyResponses = [];

  let response = player.biweeklyResponses.find((item) => item.dueDate === dueDate);
  if (!response) {
    response = { dueDate, respondedAt: "", notes: "", source: "" };
    player.biweeklyResponses.push(response);
  }
  response.respondedAt = new Date().toISOString();
  response.notes = String(notes || "").trim();
  response.source = String(source || "player");
  saveData(data);
  return response;
}

export function recordBiweeklyCheckin(playerId, dueDate, payload = {}) {
  const data = loadData();
  const player = data.players.find((item) => item.id === playerId)
    || data.completedPlayers.find((item) => item.id === playerId);
  if (!player || !dueDate || isCompletedPlayerRecord(player)) return null;
  if (!Array.isArray(player.biweeklyResponses)) player.biweeklyResponses = [];

  let response = player.biweeklyResponses.find((item) => item.dueDate === dueDate);
  const checkinState = getBiweeklyOccurrenceState(
    player,
    data.biweeklyConfig || {},
    { dueDate, response: response || null },
    new Date()
  );
  if (!response?.respondedAt && !checkinState.canSubmit) return null;

  if (!response) {
    response = { dueDate, respondedAt: "", notes: "", source: "player" };
    player.biweeklyResponses.push(response);
  }

  const cleanText = (value, max = 2000) => String(value || "").trim().slice(0, max);
  const cleanRating = (value) => {
    const rating = Number(value);
    return Number.isFinite(rating) ? Math.min(10, Math.max(1, Math.round(rating))) : 0;
  };

  Object.assign(response, {
    dueDate: String(dueDate),
    respondedAt: new Date().toISOString(),
    source: "player",
    notes: cleanText(payload.notes, 1500),
    physicalRating: cleanRating(payload.physicalRating),
    motivationRating: cleanRating(payload.motivationRating),
    injuryStatus: cleanText(payload.injuryStatus, 80),
    injuryDetails: cleanText(payload.injuryDetails, 1200),
    playedMatches: cleanText(payload.playedMatches, 20),
    matchSummary: cleanText(payload.matchSummary, 1500),
    positiveUpdates: cleanText(payload.positiveUpdates, 2000),
    newMedia: cleanText(payload.newMedia, 40),
    mediaDriveUrl: cleanText(payload.mediaDriveUrl, 1200),
    mediaConsent: Boolean(payload.mediaConsent),
    needsSupport: cleanText(payload.needsSupport, 20),
    supportDetails: cleanText(payload.supportDetails, 2000),
    additionalUpdates: cleanText(payload.additionalUpdates, 2000)
  });

  saveData(data);
  return response;
}

export function pausePlayerProgram(playerId, reason) {
  const data = loadData();
  const player = data.players.find((item) => item.id === playerId)
    || data.completedPlayers.find((item) => item.id === playerId);
  const cleanReason = String(reason || "").trim();
  if (!player || !cleanReason) return null;
  if (String(player.playerStatus || "") === "Pause" && player.pauseStartedAt) return player;

  player.pausePreviousStatus = ["Active", "Extended"].includes(player.playerStatus)
    ? player.playerStatus
    : (player.extensionDate ? "Extended" : "Active");
  player.pauseReason = cleanReason;
  player.pauseStartedAt = new Date().toISOString();
  player.playerStatus = "Pause";
  player.playerStatusUpdatedAt = new Date().toISOString();
  saveData(data);
  return player;
}

export function resumePlayerProgram(playerId, requestedStatus = "") {
  const data = loadData();
  const player = data.players.find((item) => item.id === playerId)
    || data.completedPlayers.find((item) => item.id === playerId);
  if (!player) return null;

  if (player.pauseStartedAt) {
    if (!Array.isArray(player.pauseHistory)) player.pauseHistory = [];
    player.pauseHistory.push({
      startedAt: player.pauseStartedAt,
      resumedAt: new Date().toISOString(),
      reason: player.pauseReason || ""
    });
  }

  const fallback = player.pausePreviousStatus === "Extended" || player.extensionDate
    ? "Extended"
    : "Active";
  const nextStatus = ["Active", "Extended"].includes(requestedStatus)
    ? requestedStatus
    : fallback;

  player.playerStatus = nextStatus;
  player.playerStatusUpdatedAt = new Date().toISOString();
  player.pauseStartedAt = "";
  player.pauseReason = "";
  player.pausePreviousStatus = "";
  player.portalStatus = "active";
  saveData(data);
  return player;
}

/* =========================================================
   SERVER HYDRATION
========================================================= */

export function hydrateData(data) {
  const normalizedData = normalizeData(data && typeof data === "object" ? data : {});
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizedData));
  return normalizedData;
}

function syncPlayerPatch(playerId, patch) {
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem("fxp_session") || "null"); } catch {}
  if (session?.role !== "team" || !playerId || !patch || typeof patch !== "object") return;
  fetch(`/team/api/player/${encodeURIComponent(playerId)}`, {
    method: "PATCH",
    credentials: "same-origin",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ patch })
  }).then(async (response) => {
    if (!response.ok) {
      let message = `Player update failed (${response.status})`;
      try { message = (await response.json()).error || message; } catch {}
      console.error(message);
    }
  }).catch((error) => console.error("Player update failed:", error));
}

async function syncData(normalizedData) {
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem("fxp_session") || "null"); } catch {}
  const endpoint = session?.role === "team"
    ? "/team/api/sync"
    : session?.role === "player"
      ? "/api/player/sync"
      : "";
  if (!endpoint) return;

  const response = await fetch(endpoint, {
    method: "POST",
    credentials: "same-origin",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: normalizedData })
  });

  if (!response.ok) {
    let message = `Portal sync failed (${response.status})`;
    try { message = (await response.json()).error || message; } catch {}
    throw new Error(message);
  }
}

/* =========================================================
   LOAD DATA
========================================================= */

export function loadData() {
  const saved =
    localStorage.getItem(STORAGE_KEY);

  if (!saved) {
    const initialData = normalizeData(
      clone(seed)
    );

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(initialData)
    );

    return initialData;
  }

  try {
    const parsedData =
      JSON.parse(saved);

    const normalizedData =
      normalizeData(parsedData);

    /*
     * Save the migrated version so old records receive
     * passportCountries, passportRegion and new workflow fields.
     */
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(normalizedData)
    );

    return normalizedData;
  } catch (error) {
    console.error(
      "Unable to load saved portal data. Resetting the local portal cache.",
      error
    );

    const initialData = normalizeData(
      clone(seed)
    );

    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(initialData)
    );

    return initialData;
  }
}

/* =========================================================
   SAVE DATA
========================================================= */

export function saveData(data) {
  const normalizedData =
    normalizeData(data);

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(normalizedData)
  );

  void syncData(normalizedData).catch((error) =>
    console.error("Portal sync failed:", error)
  );
  return normalizedData;
}

export async function saveDataAndWait(data) {
  const normalizedData = normalizeData(data);

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(normalizedData)
  );

  await syncData(normalizedData);
  return normalizedData;
}

/* =========================================================
   RESET LOCAL CACHE
========================================================= */

export function resetData() {
  const initialData = normalizeData(
    clone(seed)
  );

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(initialData)
  );

  return initialData;
}

/* =========================================================
   FIND A PLAYER

   Searches both active and completed players.
========================================================= */

export function findPlayer(playerId) {
  const data = loadData();

  return (
    data.players.find(
      (player) => player.id === playerId
    ) ||
    data.completedPlayers.find(
      (player) => player.id === playerId
    ) ||
    null
  );
}

/* =========================================================
   UPDATE A PLAYER

   Supports active and completed player records.
========================================================= */

export function updatePlayer(
  playerId,
  patch
) {
  const data = loadData();

  let player = data.players.find(
    (item) => item.id === playerId
  );

  if (!player) {
    player = data.completedPlayers.find(
      (item) => item.id === playerId
    );
  }

  if (!player) {
    return null;
  }

  Object.assign(
    player,
    patch &&
      typeof patch === "object"
      ? patch
      : {}
  );

  if (isCompletedPlayerRecord(player)) {
    player.biweeklyResponses = [];
  }

  saveData(data);
  syncPlayerPatch(playerId, patch && typeof patch === "object" ? patch : {});

  return player;
}

/* =========================================================
   PLAYER MESSAGING
========================================================= */

export function getPlayerMessages(playerId) {
  const data = loadData();
  return (Array.isArray(data.messages) ? data.messages : [])
    .filter((message) => message.playerId === playerId)
    .sort((a, b) => String(a.sentAt || "").localeCompare(String(b.sentAt || "")));
}

export function addPlayerMessage(playerId, senderRole, text, senderName = "") {
  const cleanText = String(text || "").trim();
  if (!playerId || !cleanText || !["team", "player"].includes(senderRole)) {
    return null;
  }

  const data = loadData();
  if (!Array.isArray(data.messages)) data.messages = [];

  const id = typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  const message = normalizeMessage({
    id,
    playerId,
    senderRole,
    senderName: String(senderName || "").trim(),
    text: cleanText,
    sentAt: new Date().toISOString(),
    readByTeam: senderRole === "team",
    readByPlayer: senderRole === "player"
  });

  data.messages.push(message);
  saveData(data);
  return message;
}



/* =========================================================
   MESSAGE READ / UNREAD HELPERS
========================================================= */

export function getUnreadPlayerMessageCount(playerId, readerRole = "team") {
  const data = loadData();
  const flag = readerRole === "player" ? "readByPlayer" : "readByTeam";
  const incomingRole = readerRole === "player" ? "team" : "player";

  return (Array.isArray(data.messages) ? data.messages : []).filter((message) =>
    message.playerId === playerId &&
    message.senderRole === incomingRole &&
    message[flag] !== true
  ).length;
}

export function markPlayerMessagesRead(playerId, readerRole = "team") {
  const data = loadData();
  const flag = readerRole === "player" ? "readByPlayer" : "readByTeam";
  const incomingRole = readerRole === "player" ? "team" : "player";
  let changed = false;

  data.messages.forEach((message) => {
    if (message.playerId === playerId && message.senderRole === incomingRole && message[flag] !== true) {
      message[flag] = true;
      changed = true;
    }
  });

  if (changed) saveData(data);
  return changed;
}

export function markPlayerThreadUnread(playerId, readerRole = "team") {
  const data = loadData();
  const flag = readerRole === "player" ? "readByPlayer" : "readByTeam";
  const incomingRole = readerRole === "player" ? "team" : "player";

  const incoming = data.messages
    .filter((message) => message.playerId === playerId && message.senderRole === incomingRole)
    .sort((a, b) => String(a.sentAt || "").localeCompare(String(b.sentAt || "")));

  const latest = incoming[incoming.length - 1];
  if (!latest) return false;

  latest[flag] = false;
  saveData(data);
  return true;
}
