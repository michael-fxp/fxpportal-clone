import { requireRole, wireShell, escapeHtml } from "./common.js?v=4";
await requireRole("team");
wireShell();

const list = document.querySelector("#automationList");
const form = document.querySelector("#automationForm");
const status = document.querySelector("#automationStatus");
let automations = [];

const fields = [
  ["cvStatus", "CV Status"], ["videoStatus", "Video Status"], ["shortlistStatus", "Shortlist Status"],
  ["playerStatus", "Program Status"], ["paymentStatus", "Payment Status"], ["availability", "Availability"]
];

function blankAutomation() {
  return { id: crypto.randomUUID(), name: "New automatic message", enabled: false, triggerType: "ghl_tag", triggerKey: "", triggerValue: "", message: "Hi {{player_name}}, " };
}

function render() {
  list.innerHTML = automations.map((item, index) => `
    <fieldset class="automation-rule" data-index="${index}">
      <div class="toolbar"><label class="form-check"><input class="form-check-input" type="checkbox" data-field="enabled" ${item.enabled ? "checked" : ""}><span class="form-check-label">Enabled</span></label><button class="btn btn-small" type="button" data-remove="${index}">Remove</button></div>
      <div class="form-grid">
        <div class="field"><label>Rule name</label><input data-field="name" value="${escapeHtml(item.name || "")}"></div>
        <div class="field"><label>Trigger type</label><select data-field="triggerType"><option value="ghl_tag" ${item.triggerType === "ghl_tag" ? "selected" : ""}>GHL tag is present</option><option value="player_field" ${item.triggerType === "player_field" ? "selected" : ""}>Player status field equals</option></select></div>
        <div class="field ${item.triggerType === "player_field" ? "" : "automation-key-hidden"}"><label>Status field</label><select data-field="triggerKey">${fields.map(([value,label]) => `<option value="${value}" ${item.triggerKey === value ? "selected" : ""}>${label}</option>`).join("")}</select></div>
        <div class="field"><label>${item.triggerType === "ghl_tag" ? "GHL tag" : "Required value"}</label><input data-field="triggerValue" value="${escapeHtml(item.triggerValue || "")}" placeholder="${item.triggerType === "ghl_tag" ? "cv_ready" : "Approved"}"></div>
      </div>
      <div class="field"><label>Automatic message</label><textarea data-field="message" maxlength="4000">${escapeHtml(item.message || "")}</textarea></div>
    </fieldset>`).join("");
}

function readForm() {
  document.querySelectorAll(".automation-rule").forEach((rule) => {
    const index = Number(rule.dataset.index);
    const item = automations[index];
    rule.querySelectorAll("[data-field]").forEach((input) => {
      item[input.dataset.field] = input.type === "checkbox" ? input.checked : input.value;
    });
  });
}

list.addEventListener("change", (event) => {
  const rule = event.target.closest(".automation-rule");
  if (!rule) return;
  readForm();
  if (event.target.dataset.field === "triggerType") render();
});
list.addEventListener("click", (event) => {
  const remove = event.target.closest("[data-remove]");
  if (!remove) return;
  readForm(); automations.splice(Number(remove.dataset.remove), 1); render();
});
document.querySelector("#addAutomation")?.addEventListener("click", () => { readForm(); automations.push(blankAutomation()); render(); });

form?.addEventListener("submit", async (event) => {
  event.preventDefault(); readForm();
  status.textContent = "Saving…";
  const response = await fetch("/team/api/message-automations", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ automations }) });
  const result = await response.json();
  if (!response.ok || !result.success) { status.textContent = result.error || "Could not save."; return; }
  automations = result.automations || []; render(); status.textContent = "Saved.";
});

try {
  const response = await fetch("/team/api/message-automations", { credentials: "same-origin" });
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.error || "Could not load automations.");
  automations = result.automations || []; render();
} catch (error) { status.textContent = error?.message || "Could not load automations."; }
