import { requireRole, wireShell, escapeHtml } from "./common.js?v=4";

const bootstrap = await requireRole("team");
wireShell();

const addPlayerButton = document.querySelector("#paymentsAddPlayerButton");
const closeSearchButton = document.querySelector("#paymentsCloseSearchButton");
const searchCard = document.querySelector("#paymentsSearchCard");
const searchInput = document.querySelector("#paymentsGhlSearch");
const searchButton = document.querySelector("#paymentsGhlSearchButton");
const searchStatus = document.querySelector("#paymentsSearchStatus");
const searchResults = document.querySelector("#paymentsSearchResults");
const tableBody = document.querySelector("#paymentsTableBody");
const playerCount = document.querySelector("#paymentsPlayerCount");
const pageStatus = document.querySelector("#paymentsPageStatus");
const dueReminderButton = document.querySelector("#paymentsDueReminderButton");
const dueReminderPanel = document.querySelector("#paymentsDueReminderPanel");
const dueTodayNames = document.querySelector("#paymentsDueTodayNames");
const dueThreeDaysNames = document.querySelector("#paymentsDueThreeDaysNames");
const receiptReminderButton = document.querySelector("#paymentsReceiptReminderButton");
const receiptReminderPanel = document.querySelector("#paymentsReceiptReminderPanel");
const receiptReminderNames = document.querySelector("#paymentsReceiptReminderNames");
const listSearchInput = document.querySelector("#paymentsListSearchInput");
const listSearchButton = document.querySelector("#paymentsListSearchButton");
const tableWrap = document.querySelector("#paymentsTableWrap");
const paymentsTable = document.querySelector("#paymentsTable");
const topScrollbar = document.querySelector("#paymentsTableTopScrollbar");
const topScrollbarInner = document.querySelector("#paymentsTableTopScrollbarInner");

const state = {
  // Payments auto-populates only the current Onboarding workflow. Manual GHL
  // additions are supplied separately by the API and expire after 48 hours.
  portalPlayers: [
    ...(Array.isArray(bootstrap?.data?.players) ? bootstrap.data.players : []),
    ...(Array.isArray(bootstrap?.data?.completedPlayers) ? bootstrap.data.completedPlayers : [])
  ].filter((player) => player?.id && !player.shortlistComplete),
  entries: new Map(),
  manualContacts: new Map(),
  excludedContactIds: new Set(),
  shortlistCompletedContactIds: new Set(),
  searchContacts: [],
  searchTimer: null,
  searchRequestId: 0,
  listSearchTerm: "",
  savePromises: new Map(),
  fullyPaidExpiryTimer: null
};

function normalizeStatus(value) {
  return String(value || "").trim().toLowerCase();
}

function isFullyPaid(value) {
  return normalizeStatus(value).startsWith("full");
}

const FULLY_PAID_UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;

function fullyPaidMarkedAtMs(entry) {
  const value = Date.parse(String(entry?.fullyPaidAt || ""));
  return Number.isFinite(value) ? value : 0;
}

function canUndoFullyPaid(entry, nowMs = Date.now()) {
  const markedAt = fullyPaidMarkedAtMs(entry);
  return Boolean(markedAt && nowMs >= markedAt && nowMs - markedAt < FULLY_PAID_UNDO_WINDOW_MS);
}

function fullyPaidRetentionExpired(player, entry, nowMs = Date.now()) {
  if (!isFullyPaid(player?.paymentStatus)) return false;
  const markedAt = fullyPaidMarkedAtMs(entry);
  return Boolean(markedAt && nowMs - markedAt >= FULLY_PAID_UNDO_WINDOW_MS);
}

function paymentProgramLabel(value) {
  if (value === "pro_pathway") return "Pro-Pathway";
  if (value === "vhs") return "VHS";
  return "";
}

function paymentActionIcon(kind) {
  if (kind === "check") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.1 4.1L19 6.8"/></svg>';
  }
  if (kind === "undo") {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7H5v-4"/><path d="M5.4 7.1A8 8 0 1 1 4 14"/></svg>';
  }
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5"/></svg>';
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addLocalDays(date, days) {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  result.setDate(result.getDate() + days);
  return result;
}

function paymentWindowValue(entry) {
  return String(entry?.window || "").trim().toLowerCase() === "double" ? "double" : "single";
}

function teamFileHref(key) {
  return key ? `/team/api/files/${encodeURIComponent(key)}` : "";
}

function formatReceiptDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function isReceiptPending(player) {
  return Boolean(player?.paymentReceiptFileKey) && normalizeStatus(player?.paymentReceiptStatus) === "pending approval";
}

function updateReceiptReminderSummary() {
  if (!receiptReminderButton || !receiptReminderPanel || !receiptReminderNames) return;
  const pending = allPaymentPlayers()
    .filter(isReceiptPending)
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  receiptReminderButton.textContent = `Receipt sent for approval ${pending.length}`;
  receiptReminderNames.textContent = pending.length
    ? pending.map((player) => String(player.name || player.email || "Player").trim()).filter(Boolean).join(", ")
    : "None";
}

function updateDueReminderSummary() {
  if (!dueReminderButton || !dueReminderPanel || !dueTodayNames || !dueThreeDaysNames) return;

  const now = new Date();
  const today = localDateKey(now);
  const inThreeDays = localDateKey(addLocalDays(now, 3));
  const scheduled = allPaymentPlayers()
    .map((player) => ({
      player,
      followUpDate: String(state.entries.get(player.id)?.followUpDate || "").trim()
    }))
    .filter((item) => /^\d{4}-\d{2}-\d{2}$/.test(item.followUpDate));

  const namesForDate = (dateKey) => scheduled
    .filter((item) => item.followUpDate === dateKey)
    .sort((a, b) => String(a.player.name || "").localeCompare(String(b.player.name || "")))
    .map(({ player }) => String(player.name || player.email || "Player").trim())
    .filter(Boolean);

  const dueToday = namesForDate(today);
  const dueInThreeDays = namesForDate(inThreeDays);
  dueReminderButton.textContent = `Due Today ${dueToday.length} · Due in 3 Days ${dueInThreeDays.length}`;
  dueTodayNames.textContent = dueToday.length ? dueToday.join(", ") : "None";
  dueThreeDaysNames.textContent = dueInThreeDays.length ? dueInThreeDays.join(", ") : "None";
}

async function verifyPortalOnboardingPlayers() {
  const ids = [...new Set(state.portalPlayers.map((player) => String(player?.id || "")).filter(Boolean))];
  if (!ids.length) return true;

  const verifiedOnboardingIds = new Set();
  const verifiedShortlistCompletedIds = new Set();

  for (let index = 0; index < ids.length; index += 20) {
    const contactIds = ids.slice(index, index + 20);
    let response;
    try {
      response = await fetch("/team/api/payments/verify-onboarding", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ contactIds })
      });
    } catch {
      state.portalPlayers = [];
      return false;
    }

    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      state.portalPlayers = [];
      return false;
    }

    (result.contacts || []).forEach((contact) => {
      const id = String(contact?.id || "");
      if (!id) return;
      if (contact.shortlistComplete) verifiedShortlistCompletedIds.add(id);
      if (contact.onboarding) verifiedOnboardingIds.add(id);
    });
  }

  verifiedShortlistCompletedIds.forEach((id) => state.shortlistCompletedContactIds.add(id));
  state.portalPlayers = state.portalPlayers.filter((player) => verifiedOnboardingIds.has(String(player.id)));
  return true;
}

function manualPaymentAddedAtMs(player) {
  const entry = state.entries.get(player?.id) || {};
  const manualContact = state.manualContacts.get(player?.id) || null;

  // Only an explicit Add Player action should affect Payments ordering.
  // Editing notes, amounts, programme, window or follow-up creates/updates a
  // ledger entry too, so entry.addedAt must not be treated as a new player.
  const candidates = [
    entry.manualAddedAt,
    manualContact?.manualAddedAt,
    // Compatibility for older manual additions created before manualAddedAt
    // existed. Only use addedAt when we still have a manual-contact snapshot.
    manualContact ? entry.addedAt : ""
  ];

  for (const value of candidates) {
    const parsed = Date.parse(String(value || ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function allPaymentPlayers() {
  const merged = new Map();

  state.portalPlayers.forEach((player) => {
    if (!player?.id || player.shortlistComplete || state.shortlistCompletedContactIds.has(player.id) || state.excludedContactIds.has(player.id)) return;
    merged.set(player.id, { ...player, paymentSource: "Onboarding" });
  });

  state.manualContacts.forEach((contact, id) => {
    if (merged.has(id) || contact.shortlistComplete || state.shortlistCompletedContactIds.has(id) || state.excludedContactIds.has(id)) return;
    merged.set(id, { ...contact, paymentSource: "GHL" });
  });

  return [...merged.values()]
    .filter((player) => !fullyPaidRetentionExpired(player, state.entries.get(player.id) || {}))
    .sort((a, b) => {
      const aManualAddedAt = manualPaymentAddedAtMs(a);
      const bManualAddedAt = manualPaymentAddedAtMs(b);

      // Explicitly/manual-added players stay at the top, newest first.
      if (aManualAddedAt || bManualAddedAt) {
        if (!aManualAddedAt) return 1;
        if (!bManualAddedAt) return -1;
        if (aManualAddedAt !== bManualAddedAt) return bManualAddedAt - aManualAddedAt;
      }

      // Return 0 so the browser's stable sort preserves the existing portal
      // order for every other player. Field edits must never move a row.
      return 0;
    });
}

function paymentSearchText(player) {
  const entry = state.entries.get(player.id) || {};
  return [
    player.name,
    player.email,
    player.phone,
    player.paymentStatus,
    entry.program,
    paymentProgramLabel(entry.program),
    paymentWindowValue(entry),
    entry.paid,
    entry.remaining,
    entry.notes,
    entry.followUpDate,
    player.paymentReceiptStatus,
    player.paymentReceiptFileName
  ].map((value) => String(value || "").toLowerCase()).join(" ");
}

function scheduleFullyPaidExpiryRefresh() {
  if (state.fullyPaidExpiryTimer) {
    window.clearTimeout(state.fullyPaidExpiryTimer);
    state.fullyPaidExpiryTimer = null;
  }
  const now = Date.now();
  const delays = [...state.entries.values()]
    .map((entry) => fullyPaidMarkedAtMs(entry))
    .filter(Boolean)
    .map((markedAt) => markedAt + FULLY_PAID_UNDO_WINDOW_MS - now)
    .filter((delay) => delay > 0);
  if (!delays.length) return;
  const delay = Math.max(250, Math.min(...delays) + 100);
  state.fullyPaidExpiryTimer = window.setTimeout(() => {
    state.fullyPaidExpiryTimer = null;
    renderPayments();
  }, delay);
}

function visiblePaymentPlayers() {
  const players = allPaymentPlayers();
  const term = String(state.listSearchTerm || "").trim().toLowerCase();
  if (!term) return players;
  return players.filter((player) => paymentSearchText(player).includes(term));
}

function syncPaymentsTableScrollbar() {
  if (!tableWrap || !paymentsTable || !topScrollbar || !topScrollbarInner) return;
  const scrollWidth = Math.max(paymentsTable.scrollWidth, tableWrap.scrollWidth);
  topScrollbarInner.style.width = `${scrollWidth}px`;
  const needsHorizontalScroll = scrollWidth > tableWrap.clientWidth + 2;
  topScrollbar.hidden = !needsHorizontalScroll;
  if (!needsHorizontalScroll) {
    topScrollbar.scrollLeft = 0;
    tableWrap.scrollLeft = 0;
  }
}

function renderPayments() {
  scheduleFullyPaidExpiryRefresh();
  const allPlayers = allPaymentPlayers();
  updateDueReminderSummary();
  updateReceiptReminderSummary();
  const players = visiblePaymentPlayers();
  playerCount.textContent = state.listSearchTerm
    ? `${players.length} of ${allPlayers.length} players`
    : `${allPlayers.length} player${allPlayers.length === 1 ? "" : "s"}`;

  if (!players.length) {
    const message = state.listSearchTerm
      ? "No players match your Payments search."
      : "No players found. Current Onboarding players appear automatically, and manually added GHL contacts remain here for 2 days.";
    tableBody.innerHTML = `<tr><td colspan="9"><div class="payments-empty-state">${message}</div></td></tr>`;
    window.requestAnimationFrame(syncPaymentsTableScrollbar);
    return;
  }

  tableBody.innerHTML = players.map((player) => {
    const entry = state.entries.get(player.id) || {};
    const fullyPaid = isFullyPaid(player.paymentStatus);
    const undoAvailable = fullyPaid && canUndoFullyPaid(entry);
    const subtitle = [player.email, player.phone].filter(Boolean).join(" · ");
    return `
      <tr data-payment-row="${escapeHtml(player.id)}">
        <td>
          <div class="payments-player-name">${escapeHtml(player.name || player.email || "Player")}</div>
          <div class="payments-player-meta">${escapeHtml(subtitle)}</div>
        </td>
        <td>
          <input
            class="payments-amount-input"
            type="text"
            maxlength="40"
            placeholder="e.g. USD 500"
            value="${escapeHtml(entry.paid || "")}"
            data-payment-field="paid"
            data-player-id="${escapeHtml(player.id)}"
            aria-label="Paid amount for ${escapeHtml(player.name || "player")}"
          >
        </td>
        <td>
          <input
            class="payments-amount-input"
            type="text"
            maxlength="40"
            placeholder="e.g. USD 250"
            value="${escapeHtml(entry.remaining || "")}"
            data-payment-field="remaining"
            data-player-id="${escapeHtml(player.id)}"
            aria-label="Remaining amount for ${escapeHtml(player.name || "player")}"
          >
        </td>
        <td>
          <textarea
            class="payments-notes-input"
            rows="2"
            maxlength="700"
            placeholder="Add notes"
            data-payment-field="notes"
            data-player-id="${escapeHtml(player.id)}"
            aria-label="Payment notes for ${escapeHtml(player.name || "player")}"
          >${escapeHtml(entry.notes || "")}</textarea>
        </td>
        <td>
          <select
            class="payments-program-select"
            data-payment-field="program"
            data-player-id="${escapeHtml(player.id)}"
            aria-label="Program for ${escapeHtml(player.name || "player")}"
          >
            <option value="" ${!entry.program ? "selected" : ""}>Select program</option>
            <option value="pro_pathway" ${entry.program === "pro_pathway" ? "selected" : ""}>Pro-Pathway</option>
            <option value="vhs" ${entry.program === "vhs" ? "selected" : ""}>VHS</option>
          </select>
        </td>
        <td>
          <select
            class="payments-window-select"
            data-payment-field="window"
            data-player-id="${escapeHtml(player.id)}"
            aria-label="Window for ${escapeHtml(player.name || "player")}"
          >
            <option value="single" ${paymentWindowValue(entry) === "single" ? "selected" : ""}>Single</option>
            <option value="double" ${paymentWindowValue(entry) === "double" ? "selected" : ""}>Double</option>
          </select>
        </td>
        <td>
          <input
            class="payments-follow-up-input"
            type="date"
            value="${escapeHtml(entry.followUpDate || "")}"
            data-payment-field="followUpDate"
            data-player-id="${escapeHtml(player.id)}"
            aria-label="Follow-up reminder date for ${escapeHtml(player.name || "player")}"
          >
        </td>
        <td>
          ${player.paymentReceiptFileKey ? `
            <div class="payments-receipt-cell">
              <a class="btn btn-small" href="${escapeHtml(teamFileHref(player.paymentReceiptFileKey))}" target="_blank" rel="noopener noreferrer">View proof</a>
              <span class="status">${escapeHtml(player.paymentReceiptStatus || "Pending approval")}</span>
              ${isReceiptPending(player) ? `
                <button class="btn btn-gold btn-small" type="button" data-mark-receipt-received="${escapeHtml(player.id)}">Mark received</button>
              ` : ""}
              ${player.paymentReceiptReviewedAt ? `<span class="muted payments-receipt-date">Checked ${escapeHtml(formatReceiptDate(player.paymentReceiptReviewedAt))}</span>` : ""}
            </div>
          ` : '<span class="muted">—</span>'}
        </td>
        <td>
          <div class="payments-actions">
            ${undoAvailable ? `
              <button
                class="btn btn-small payments-undo-paid-button"
                type="button"
                data-undo-fully-paid="${escapeHtml(player.id)}"
                title="Undo"
                aria-label="Undo fully paid for ${escapeHtml(player.name || "player")}"
              >${paymentActionIcon("undo")}</button>
            ` : `
              <button
                class="btn btn-gold btn-small player-video-review-action payments-mark-paid-button ${fullyPaid ? "is-complete" : ""}"
                type="button"
                data-mark-fully-paid="${escapeHtml(player.id)}"
                title="${fullyPaid ? "Fully paid" : "Mark as fully paid"}"
                aria-label="${fullyPaid ? "Fully paid" : "Mark " + escapeHtml(player.name || "player") + " as fully paid"}"
                ${fullyPaid ? "disabled" : ""}
              >${paymentActionIcon("check")}</button>
            `}
            <button
              class="btn btn-gold btn-small player-video-review-action payments-remove-button"
              type="button"
              data-remove-payment-player="${escapeHtml(player.id)}"
              title="Remove"
              aria-label="Remove ${escapeHtml(player.name || "player")} from Payments"
            >${paymentActionIcon("remove")}</button>
            <span class="payments-row-save-status" data-payment-save-status="${escapeHtml(player.id)}" aria-live="polite"></span>
          </div>
        </td>
      </tr>
    `;
  }).join("");
  window.requestAnimationFrame(syncPaymentsTableScrollbar);
}

function setPageStatus(message, isError = false) {
  pageStatus.textContent = message || "";
  pageStatus.classList.toggle("is-error", Boolean(isError));
}

async function loadPaymentsLedger() {
  const response = await fetch("/team/api/payments", {
    credentials: "same-origin",
    headers: { Accept: "application/json" }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) throw new Error(result.error || "Unable to load payments.");

  state.entries = new Map((result.entries || []).filter((item) => item?.id).map((item) => [item.id, item]));
  state.manualContacts = new Map((result.manualContacts || []).filter((item) => item?.id).map((item) => [item.id, item]));
  state.excludedContactIds = new Set(Array.isArray(result.excludedContactIds) ? result.excludedContactIds : []);
  state.shortlistCompletedContactIds = new Set(Array.isArray(result.shortlistCompletedContactIds) ? result.shortlistCompletedContactIds : []);
  const verified = await verifyPortalOnboardingPlayers();
  if (!verified) {
    setPageStatus("Unable to verify current Onboarding players from Go High Level. Showing recent manual additions only.", true);
  }
  renderPayments();
}

function renderSearchResults() {
  if (!state.searchContacts.length) {
    searchResults.innerHTML = "";
    return;
  }

  const listedIds = new Set(allPaymentPlayers().map((player) => player.id));
  searchResults.innerHTML = state.searchContacts.map((contact) => {
    const listed = listedIds.has(contact.id) || contact.alreadyAdded;
    const details = [contact.email, contact.phone, contact.contactType].filter(Boolean).join(" · ");
    return `
      <div class="payments-search-result">
        <div>
          <strong>${escapeHtml(contact.name || contact.email || "GHL Contact")}</strong>
          <span>${escapeHtml(details || "Go High Level contact")}</span>
        </div>
        <button class="btn btn-small ${listed ? "" : "btn-gold"}" type="button" data-add-ghl-contact="${escapeHtml(contact.id)}" ${listed ? "disabled" : ""}>
          ${listed ? "Already Listed" : "Add"}
        </button>
      </div>
    `;
  }).join("");
}

async function runSearch() {
  const query = String(searchInput.value || "").trim();
  const requestId = ++state.searchRequestId;

  if (query.length < 3) {
    state.searchContacts = [];
    renderSearchResults();
    searchStatus.textContent = query ? "Type at least 3 characters to search Go High Level." : "";
    return;
  }

  searchStatus.textContent = "Searching Go High Level…";
  searchButton.disabled = true;
  try {
    const response = await fetch(`/team/api/payments/search?q=${encodeURIComponent(query)}`, {
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.error || "Unable to search Go High Level.");
    if (requestId !== state.searchRequestId) return;

    state.searchContacts = Array.isArray(result.contacts) ? result.contacts : [];
    renderSearchResults();
    searchStatus.textContent = state.searchContacts.length
      ? `${state.searchContacts.length} result${state.searchContacts.length === 1 ? "" : "s"} found.`
      : "No matching Go High Level contacts found.";
  } catch (error) {
    if (requestId !== state.searchRequestId) return;
    state.searchContacts = [];
    renderSearchResults();
    searchStatus.textContent = error.message || "Unable to search Go High Level.";
  } finally {
    if (requestId === state.searchRequestId) searchButton.disabled = false;
  }
}

async function addGhlContact(contactId, button) {
  button.disabled = true;
  const originalText = button.textContent;
  button.textContent = "Adding…";
  try {
    const response = await fetch("/team/api/payments", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ contactId })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.error || "Unable to add this player.");

    if (result.entry?.id) state.entries.set(result.entry.id, result.entry);
    state.excludedContactIds.delete(contactId);
    const isPortalPlayer = state.portalPlayers.some((player) => player.id === contactId);
    if (!isPortalPlayer && result.contact?.id) state.manualContacts.set(result.contact.id, result.contact);
    renderPayments();
    renderSearchResults();
    searchStatus.textContent = `${result.contact?.name || "Player"} was added to Payments and Player Portal > Onboarding.`;
  } catch (error) {
    button.disabled = false;
    button.textContent = originalText;
    searchStatus.textContent = error.message || "Unable to add this player.";
  }
}

async function savePaymentField(input) {
  const playerId = String(input.dataset.playerId || "");
  const field = String(input.dataset.paymentField || "");
  if (!playerId || !["paid", "remaining", "notes", "program", "window", "followUpDate"].includes(field)) return;

  const saveKey = `${playerId}:${field}`;
  if (state.savePromises.has(saveKey)) return state.savePromises.get(saveKey);

  const task = (async () => {
    const status = document.querySelector(`[data-payment-save-status="${CSS.escape(playerId)}"]`);
    if (status) status.textContent = "Saving…";
    input.disabled = true;
    try {
      const response = await fetch(`/team/api/payments/${encodeURIComponent(playerId)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ [field]: input.value })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || "Unable to save payment details.");
      state.entries.set(playerId, result.entry);
      input.value = result.entry[field] || "";
      updateDueReminderSummary();
      if (status) {
        status.textContent = result.addedToOnboarding ? "Saved · Added to Onboarding" : "Saved";
        const savedMessage = status.textContent;
        window.setTimeout(() => { if (status.textContent === savedMessage) status.textContent = ""; }, 1600);
      }
      return result.entry;
    } catch (error) {
      if (status) status.textContent = error.message || "Save failed";
      throw error;
    } finally {
      input.disabled = false;
    }
  })();

  state.savePromises.set(saveKey, task);
  try {
    return await task;
  } finally {
    if (state.savePromises.get(saveKey) === task) state.savePromises.delete(saveKey);
  }
}

async function removePaymentPlayer(playerId, button) {
  const player = allPaymentPlayers().find((item) => item.id === playerId);
  const name = player?.name || "this player";
  if (!window.confirm(`Remove ${name} from Payments? This will not remove them from Player Portal or Go High Level.`)) return;

  button.disabled = true;
  button.textContent = "…";
  button.setAttribute("aria-label", "Removing player from Payments");
  setPageStatus("");
  try {
    const response = await fetch(`/team/api/payments/${encodeURIComponent(playerId)}`, {
      method: "DELETE",
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.error || "Unable to remove this player from Payments.");

    state.entries.delete(playerId);
    state.manualContacts.delete(playerId);
    if (result.excluded) state.excludedContactIds.add(playerId);
    renderPayments();
    renderSearchResults();
    setPageStatus(`${name} was removed from Payments only.`);
  } catch (error) {
    button.disabled = false;
    button.innerHTML = paymentActionIcon("remove");
    button.setAttribute("aria-label", `Remove ${name} from Payments`);
    setPageStatus(error.message || "Unable to remove this player from Payments.", true);
  }
}

async function markFullyPaid(playerId, button) {
  const player = allPaymentPlayers().find((item) => item.id === playerId);
  const name = player?.name || "this player";
  const row = button.closest("[data-payment-row]");
  const programSelect = row?.querySelector('[data-payment-field="program"]');
  const program = String(programSelect?.value || "").trim();
  if (!program) {
    setPageStatus("Program needs to be selected before marking the player as fully paid.", true);
    programSelect?.focus();
    return;
  }
  if (!window.confirm(`Mark ${name} as fully paid? This will update Player Portal and Go High Level. The player will remain under Payments for the next 24 hours so you can undo this action if needed.`)) return;

  button.disabled = true;
  button.textContent = "…";
  button.setAttribute("aria-label", "Updating payment status");
  setPageStatus("");
  try {
    const paymentInputs = Array.from(row?.querySelectorAll("[data-payment-field]") || []);
    for (const input of paymentInputs) await savePaymentField(input);

    const response = await fetch(`/team/api/payments/${encodeURIComponent(playerId)}/fully-paid`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ program })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.error || "Unable to mark this player as fully paid.");

    const portalPlayer = state.portalPlayers.find((item) => item.id === playerId);
    if (portalPlayer) portalPlayer.paymentStatus = result.paymentStatus;
    const manualPlayer = state.manualContacts.get(playerId);
    if (manualPlayer) state.manualContacts.set(playerId, { ...manualPlayer, paymentStatus: result.paymentStatus });
    if (result.entry?.id) state.entries.set(result.entry.id, result.entry);

    renderPayments();
    setPageStatus(`${name} is now marked as fully paid. Player Portal and Go High Level have been updated. The player will remain under Payments for the next 24 hours, and you can use Undo during that time.`);
  } catch (error) {
    button.disabled = false;
    button.innerHTML = paymentActionIcon("check");
    button.setAttribute("aria-label", `Mark ${name} as fully paid`);
    setPageStatus(error.message || "Unable to mark this player as fully paid.", true);
  }
}

async function undoFullyPaid(playerId, button) {
  const player = allPaymentPlayers().find((item) => item.id === playerId);
  const name = player?.name || "this player";
  if (!window.confirm(`Undo the fully paid status for ${name}? This will restore the previous payment status in Player Portal and Go High Level.`)) return;

  button.disabled = true;
  button.textContent = "Undoing…";
  setPageStatus("");
  try {
    const response = await fetch(`/team/api/payments/${encodeURIComponent(playerId)}/undo-fully-paid`, {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.error || "Unable to undo the fully paid status.");

    const portalPlayer = state.portalPlayers.find((item) => item.id === playerId);
    if (portalPlayer) portalPlayer.paymentStatus = result.paymentStatus;
    const manualPlayer = state.manualContacts.get(playerId);
    if (manualPlayer) state.manualContacts.set(playerId, { ...manualPlayer, paymentStatus: result.paymentStatus });
    if (result.entry?.id) state.entries.set(result.entry.id, result.entry);

    renderPayments();
    setPageStatus(`${name}'s previous payment status has been restored in Player Portal and Go High Level.`);
  } catch (error) {
    button.disabled = false;
    button.innerHTML = paymentActionIcon("undo");
    setPageStatus(error.message || "Unable to undo the fully paid status.", true);
  }
}

async function markReceiptReceived(playerId, button) {
  const player = allPaymentPlayers().find((item) => item.id === playerId);
  if (!player?.paymentReceiptFileKey) return;
  if (!window.confirm(`Confirm that you manually checked ${player.name || "this player"}'s payment proof and received the payment?`)) return;

  button.disabled = true;
  setPageStatus("");
  try {
    const reviewedAt = new Date().toISOString();
    const response = await fetch(`/team/api/player/${encodeURIComponent(playerId)}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ patch: { paymentReceiptStatus: "Received", paymentReceiptReviewedAt: reviewedAt } })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.error || "Unable to update the receipt status.");

    const portalPlayer = state.portalPlayers.find((item) => item.id === playerId);
    if (portalPlayer) {
      portalPlayer.paymentReceiptStatus = "Received";
      portalPlayer.paymentReceiptReviewedAt = reviewedAt;
    }
    const manualPlayer = state.manualContacts.get(playerId);
    if (manualPlayer) state.manualContacts.set(playerId, { ...manualPlayer, paymentReceiptStatus: "Received", paymentReceiptReviewedAt: reviewedAt });

    renderPayments();
    setPageStatus(`${player.name || "Player"}'s receipt was checked and marked as received.`);
  } catch (error) {
    button.disabled = false;
    setPageStatus(error.message || "Unable to update the receipt status.", true);
  }
}

function applyListSearch() {
  state.listSearchTerm = String(listSearchInput?.value || "").trim();
  renderPayments();
}

listSearchButton?.addEventListener("click", applyListSearch);
listSearchInput?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  applyListSearch();
});
listSearchInput?.addEventListener("input", () => {
  if (!String(listSearchInput.value || "").trim() && state.listSearchTerm) {
    state.listSearchTerm = "";
    renderPayments();
  }
});

addPlayerButton?.addEventListener("click", () => {
  searchCard.hidden = false;
  searchInput.focus();
});

closeSearchButton?.addEventListener("click", () => {
  searchCard.hidden = true;
});

searchButton?.addEventListener("click", runSearch);
searchInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    void runSearch();
  }
});
searchInput?.addEventListener("input", () => {
  window.clearTimeout(state.searchTimer);
  state.searchTimer = window.setTimeout(() => void runSearch(), 350);
});

searchResults?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-add-ghl-contact]");
  if (!button) return;
  void addGhlContact(String(button.dataset.addGhlContact || ""), button);
});

tableBody?.addEventListener("change", (event) => {
  const input = event.target.closest("[data-payment-field]");
  if (!input) return;
  void savePaymentField(input);
});

tableBody?.addEventListener("click", (event) => {
  const receiptButton = event.target.closest("[data-mark-receipt-received]");
  if (receiptButton && !receiptButton.disabled) {
    void markReceiptReceived(String(receiptButton.dataset.markReceiptReceived || ""), receiptButton);
    return;
  }

  const undoFullyPaidButton = event.target.closest("[data-undo-fully-paid]");
  if (undoFullyPaidButton && !undoFullyPaidButton.disabled) {
    void undoFullyPaid(String(undoFullyPaidButton.dataset.undoFullyPaid || ""), undoFullyPaidButton);
    return;
  }

  const fullyPaidButton = event.target.closest("[data-mark-fully-paid]");
  if (fullyPaidButton && !fullyPaidButton.disabled) {
    void markFullyPaid(String(fullyPaidButton.dataset.markFullyPaid || ""), fullyPaidButton);
    return;
  }

  const removeButton = event.target.closest("[data-remove-payment-player]");
  if (!removeButton || removeButton.disabled) return;
  void removePaymentPlayer(String(removeButton.dataset.removePaymentPlayer || ""), removeButton);
});

let syncingPaymentScroll = false;
topScrollbar?.addEventListener("scroll", () => {
  if (!tableWrap || syncingPaymentScroll) return;
  syncingPaymentScroll = true;
  tableWrap.scrollLeft = topScrollbar.scrollLeft;
  window.requestAnimationFrame(() => { syncingPaymentScroll = false; });
});
tableWrap?.addEventListener("scroll", () => {
  if (!topScrollbar || syncingPaymentScroll) return;
  syncingPaymentScroll = true;
  topScrollbar.scrollLeft = tableWrap.scrollLeft;
  window.requestAnimationFrame(() => { syncingPaymentScroll = false; });
});
dueReminderButton?.addEventListener("click", () => {
  const isOpen = !dueReminderPanel.hidden;
  dueReminderPanel.hidden = isOpen;
  dueReminderButton.setAttribute("aria-expanded", String(!isOpen));
});

receiptReminderButton?.addEventListener("click", () => {
  const isOpen = !receiptReminderPanel.hidden;
  receiptReminderPanel.hidden = isOpen;
  receiptReminderButton.setAttribute("aria-expanded", String(!isOpen));
});

document.addEventListener("click", (event) => {
  if (dueReminderPanel && dueReminderButton && !dueReminderPanel.hidden && !dueReminderPanel.contains(event.target) && !dueReminderButton.contains(event.target)) {
    dueReminderPanel.hidden = true;
    dueReminderButton.setAttribute("aria-expanded", "false");
  }
  if (receiptReminderPanel && receiptReminderButton && !receiptReminderPanel.hidden && !receiptReminderPanel.contains(event.target) && !receiptReminderButton.contains(event.target)) {
    receiptReminderPanel.hidden = true;
    receiptReminderButton.setAttribute("aria-expanded", "false");
  }
});

window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (dueReminderPanel && dueReminderButton && !dueReminderPanel.hidden) {
    dueReminderPanel.hidden = true;
    dueReminderButton.setAttribute("aria-expanded", "false");
  }
  if (receiptReminderPanel && receiptReminderButton && !receiptReminderPanel.hidden) {
    receiptReminderPanel.hidden = true;
    receiptReminderButton.setAttribute("aria-expanded", "false");
  }
});

window.addEventListener("resize", () => window.requestAnimationFrame(syncPaymentsTableScrollbar));

try {
  await loadPaymentsLedger();
} catch (error) {
  setPageStatus(error.message || "Unable to load payments.", true);
  renderPayments();
}
