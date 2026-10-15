const loginForm = document.querySelector("#loginForm");
const codeForm = document.querySelector("#codeForm");
const emailInput = document.querySelector("#loginEmail");
const codeInput = document.querySelector("#loginCode");
const loginMessage = document.querySelector("#loginMessage");
const codeMessage = document.querySelector("#codeMessage");
const resendButton = document.querySelector("#resendCode");
let challengeId = "";

const params = new URLSearchParams(window.location.search);
if (params.get("error")) {
  loginMessage.textContent = params.get("error") === "ineligible"
    ? "This account is not currently eligible for portal access."
    : "That login link is invalid or expired. Please request a new code.";
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await requestCode();
});

codeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = codeInput.value.replace(/\D/g, "").slice(0, 6);
  if (!challengeId || code.length !== 6) {
    codeMessage.textContent = "Enter the 6-digit code from your email.";
    return;
  }
  setBusy(codeForm, true);
  codeMessage.textContent = "Verifying…";
  try {
    const response = await fetch("/api/auth/player/verify", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ challengeId, code })
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || "Unable to sign in.");
    window.location.href = data.redirect || "/player/dashboard.html";
  } catch (error) {
    codeMessage.textContent = error.message || "That code could not be verified.";
  } finally {
    setBusy(codeForm, false);
  }
});

resendButton.addEventListener("click", requestCode);

async function requestCode() {
  const email = emailInput.value.trim().toLowerCase();
  if (!email) return;
  setBusy(loginForm, true);
  loginMessage.textContent = "Checking your Futxperform account…";
  try {
    const response = await fetch("/api/auth/player/request", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to request a login code.");
    challengeId = data.challengeId || "";
    loginMessage.textContent = data.message || "If that email is eligible, a one-time login code has been sent.";
    codeForm.hidden = false;
    codeInput.value = "";
    codeInput.focus();
  } catch (error) {
    loginMessage.textContent = error.message || "Unable to request a login code.";
  } finally {
    setBusy(loginForm, false);
  }
}

function setBusy(form, busy) {
  form.querySelectorAll("button, input").forEach((el) => { el.disabled = busy; });
}
