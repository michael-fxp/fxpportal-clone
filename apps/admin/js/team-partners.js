import { loadData, saveData } from "./data-store.js?v=8";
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

const tabs = document.querySelector("#partnerTabs");
const table = document.querySelector("#partnerAdminTable");
const showAddPartner = document.querySelector("#showAddPartner");
const partnerAddCard = document.querySelector("#partnerAddCard");
const addPartnerForm = document.querySelector("#addPartnerForm");
const cancelAddPartner = document.querySelector("#cancelAddPartner");
const partnerAddMessage = document.querySelector("#partnerAddMessage");
const newPartnerName = document.querySelector("#newPartnerName");
const newPartnerEmail = document.querySelector("#newPartnerEmail");
const newPartnerCountry = document.querySelector("#newPartnerCountry");
const partnerCountryCard = document.querySelector("#partnerCountryCard");
const partnerCountryEditor = document.querySelector("#partnerCountryEditor");
const savePartnerCountry = document.querySelector("#savePartnerCountry");
const partnerCountryMessage = document.querySelector("#partnerCountryMessage");

let activePartner = "";
let searchTerm = "";

function ensureCollections(data) {
  if (!Array.isArray(data.partners)) data.partners = [];
  if (!Array.isArray(data.players)) data.players = [];
  return data;
}

function slugifyPartnerId(name, existingPartners) {
  const base = String(name || "partner")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "partner";

  const existingIds = new Set(existingPartners.map((partner) => String(partner.id || "")));
  if (!existingIds.has(base)) return base;

  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function setAddPartnerOpen(open) {
  if (!partnerAddCard) return;
  partnerAddCard.hidden = !open;
  showAddPartner?.setAttribute("aria-expanded", String(open));

  if (open) {
    partnerAddMessage.textContent = "";
    window.setTimeout(() => newPartnerName?.focus(), 0);
  }
}

function adminCvUrl(player) {
  const fileKey = player?.finalCvFileKey || player?.ownCvFileKey || "";
  return player?.cvUrl || (fileKey ? `/team/api/files/${encodeURIComponent(fileKey)}` : "");
}

function adminVideoUrl(player) {
  return player?.videoUrl || player?.ownVideoUrl || player?.sourceVideoUrl || "";
}

function render() {
  const data = ensureCollections(loadData());

  if (!activePartner || !data.partners.some((partner) => partner.name === activePartner)) {
    activePartner = data.partners[0]?.name || "";
  }

  tabs.innerHTML = data.partners.length
    ? data.partners.map((partner) => `
        <button
          class="btn ${partner.name === activePartner ? "active" : ""}"
          type="button"
          data-partner="${escapeHtml(partner.name)}"
        >
          ${escapeHtml(partner.name)}${partner.country ? ` · ${escapeHtml(partner.country)}` : ""}
        </button>
      `).join("")
    : '<span class="muted">No partners have been added yet.</span>';

  const activePartnerRecord = data.partners.find((partner) => partner.name === activePartner);
  if (partnerCountryCard) partnerCountryCard.hidden = !activePartnerRecord;
  if (partnerCountryEditor) partnerCountryEditor.value = activePartnerRecord?.country || "";
  if (partnerCountryMessage) partnerCountryMessage.textContent = activePartnerRecord && !activePartnerRecord.country
    ? "Set a country before this partner is shown to players in messaging."
    : "";

  const rows = data.players.filter((player) =>
    Array.isArray(player.partners) &&
    player.partners.includes(activePartner) &&
    matchesSearch([
      player.name,
      player.passportRegion,
      player.passportCountry,
      player.visa,
      player.positions,
      player.availability
    ], searchTerm)
  );

  if (!activePartner) {
    table.innerHTML = '<tr><td colspan="8">Add a partner to begin assigning player visibility.</td></tr>';
    return;
  }

  table.innerHTML = rows.length
    ? rows.map((player) => `
      <tr>
        <td>${escapeHtml(player.name)}</td>
        <td>${escapeHtml(player.passportRegion)}</td>
        <td>${escapeHtml(player.passportCountry)}</td>
        <td>${escapeHtml(player.visa)}</td>
        <td>${escapeHtml(player.positions.join(", "))}</td>
        <td>${linkOrDash(adminCvUrl(player), "View CV")}</td>
        <td>${linkOrDash(adminVideoUrl(player), "View video")}</td>
        <td>${badge(player.availability)}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="8">No matching players assigned to ${escapeHtml(activePartner)}.</td></tr>`;
}

tabs.addEventListener("click", (event) => {
  const button = event.target.closest("[data-partner]");
  if (!button) return;
  activePartner = button.dataset.partner;
  render();
});

showAddPartner?.addEventListener("click", () => {
  setAddPartnerOpen(partnerAddCard?.hidden !== false);
});

cancelAddPartner?.addEventListener("click", () => {
  addPartnerForm?.reset();
  partnerAddMessage.textContent = "";
  setAddPartnerOpen(false);
});

addPartnerForm?.addEventListener("submit", (event) => {
  event.preventDefault();

  const name = String(newPartnerName?.value || "").trim();
  const email = String(newPartnerEmail?.value || "").trim().toLowerCase();
  const country = String(newPartnerCountry?.value || "").trim();

  if (!name || !email || !country) {
    partnerAddMessage.textContent = "Enter the partner name, login email, and country represented.";
    return;
  }

  const data = ensureCollections(loadData());
  const duplicateName = data.partners.some(
    (partner) => String(partner.name || "").trim().toLowerCase() === name.toLowerCase()
  );
  const duplicateEmail = data.partners.some(
    (partner) => String(partner.email || "").trim().toLowerCase() === email
  );

  if (duplicateName) {
    partnerAddMessage.textContent = "A partner with that name already exists.";
    return;
  }

  if (duplicateEmail) {
    partnerAddMessage.textContent = "A partner with that email already exists.";
    return;
  }

  const partner = {
    id: slugifyPartnerId(name, data.partners),
    name,
    email,
    country,
    createdAt: new Date().toISOString()
  };

  data.partners.push(partner);
  saveData(data);

  activePartner = partner.name;
  addPartnerForm.reset();
  setAddPartnerOpen(false);
  render();

  window.alert(
    `${partner.name} has been added. They are now available in Player Portal Management partner assignments.`
  );
});


savePartnerCountry?.addEventListener("click", () => {
  const country = String(partnerCountryEditor?.value || "").trim();
  if (!activePartner || !country) {
    if (partnerCountryMessage) partnerCountryMessage.textContent = "Enter the country this partner represents.";
    return;
  }
  const data = ensureCollections(loadData());
  const partner = data.partners.find((item) => item.name === activePartner);
  if (!partner) return;
  partner.country = country;
  saveData(data);
  if (partnerCountryMessage) partnerCountryMessage.textContent = `Players will see only “${country}”.`;
  render();
});

wireSearch({
  inputId: "partnerAdminSearch",
  buttonId: "partnerAdminSearchButton",
  clearId: "partnerAdminSearchClear",
  onSearch: (value) => {
    searchTerm = value;
    render();
  }
});

window.addEventListener("storage", render);
render();
