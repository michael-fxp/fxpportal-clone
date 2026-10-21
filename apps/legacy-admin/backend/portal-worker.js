import { DurableObject } from "cloudflare:workers";

const GHL_BASE = "https://services.leadconnectorhq.com";
const SESSION_COOKIE = "__Host-fxp_player_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60;
const OTP_TTL_SECONDS = 10 * 60;
const MAX_OTP_ATTEMPTS = 6;
const DATA_KEY = "portal:shared:v1";
const CHAT_AUTOMATIONS_KEY = "chat:automations:v1";
const PAYMENTS_LEDGER_KEY = "payments:ledger:v1";
const TEAM_CHAT_NAME = "Futxperform Team";
const ACTIVE_PLAYERS_CACHE_KEY = "ghl:customer-players:v11";
const ACTIVE_PLAYERS_SYNC_KEY = "ghl:customer-players-sync:v11";
const FIELD_DEFS_CACHE_KEY = "ghl:field-defs:v11";
const GHL_WEBHOOK_DEDUPE_PREFIX = "ghl:webhook:v1:";
const GMAIL_CV_OAUTH_KEY = "gmail:cv:oauth:v1";
const GMAIL_CV_SYNC_KEY = "gmail:cv:sync:v1";
const TEAM_NOTIFICATIONS_KEY = "team:notifications:v1";
const TEAM_NOTIFICATIONS_LIMIT = 200;
const GMAIL_CV_OAUTH_STATE_PREFIX = "gmail:cv:oauth-state:";
const GMAIL_CV_DEFAULT_QUERY = 'in:inbox {subject:"Football CV ready for review" subject:"CV ready for review"}';

const FIELD_DEFS = {
  programStatus: ["Program Status", "Player Status", "Portal Status"],
  portalAccessEnabled: ["Portal Access Enabled"],
  passportRegion: ["Passport Region", "Passport-Region"],
  passportCountry: ["Passport Country", "Passport Countries", "Passports Held", "Passport Held"],
  visaStatus: ["Visa Status", "Visas Held", "Visa Held"],
  // Player positions are sourced from the Video Highlights Service form.
  // Keep the section-qualified aliases first in case similarly named fields
  // exist elsewhere in GHL, then fall back to the exact field labels.
  playerPosition: [
    "Form | Video Highlights Service > Primary Position",
    "Form | Video Highlights Service / Primary Position",
    "Form | Video Highlights Service::Primary Position",
    "Primary Position"
  ],
  secondaryPosition: [
    "Form | Video Highlights Service > Secondary Position",
    "Form | Video Highlights Service / Secondary Position",
    "Form | Video Highlights Service::Secondary Position",
    "Secondary Position"
  ],
  programStartDate: ["Program Start Date"],
  cvUrl: ["Additional Info > CV", "Additional Info > CV Link", "CV", "CV Link", "Player Assets > CV Link", "CV URL"],
  cvStatus: ["CV Status"],
  videoUrl: ["Additional Info > Video Highlight", "Additional Info > Video Highlights", "Video Highlight", "Video Highlights", "Player Assets > Video Highlights", "Video Highlights Link", "Video Highlight Link", "Video URL"],
  videoReviewUrl: ["Video Review Link"],
  completedVideoUrl: ["Completed Video Link"],
  videoResourceUrl: ["Video Resource Link"],
  revisionReviewUrl: ["Revisions Review Link", "Revision Review Link"],
  revisionResourceUrl: ["Revisions Resource Link", "Revision Resource Link"],
  revisionCompletedUrl: ["Revision Completed Link", "Revisions Completed Link"],
  assignedEditor: ["Assigned Editor", "Video Editor"],
  videoStatus: ["Video Status"],
  paymentStatus: ["Payment-Status", "Payment Status"],
  paymentNotes: ["Payment Notes", "Payment-Notes", "Player Payment Notes"],
  tmUrl: ["Additional Info > Transfermarkt Link", "Transfermarkt Link", "TM URL", "Transfermarkt URL"],
  shortlistStatus: ["Shortlist Status"],
  partnerAccess: ["Partner Access", "Partner", "Partners"],
  playerAvailability: ["Player Availability", "Availability"],
  googleDriveFolder: ["Google Drive Folder", "Drive URL"],
  dateOfBirth: ["Date of Birth", "Birthday", "Birth Date", "DOB"],
  currentClub: ["Current Club", "Current Team", "Club"],
  countryPreferences: ["Countries Preferred", "Country Preferences", "Country Preference", "Preferred Countries", "Preferred Country"]
};

const VIDEO_WORKFLOW_STATE_TAGS = [
  "vh_in_progress",
  "vh_review",
  // New admin-approval tag. Keep the old vh_delivery_ready alias readable
  // so existing GHL records continue to display correctly during migration.
  "vh_ready_delivery",
  "vh_delivery_ready",
  "vh_delivered",
  "vh_revisions",
  "vh_revision_review",
  "vh_revision_required_for_approval",
  "vh_revision_delivery_ready",
  "vh_completed"
];

const VIDEO_WORKFLOW_TAGS = [
  "vh_payment_success",
  "vh_form_submitted",
  "vh_bundle_video_form_submitted",
  "vh_form_completed",
  "vh_readiness_form_submitted",
  ...VIDEO_WORKFLOW_STATE_TAGS,
  "pro_pathway"
];

const VIDEO_WORKFLOW_TARGET_TAG = {
  ready_for_editor: "vh_form_submitted",
  in_progress: "vh_in_progress",
  admin_review: "vh_review",
  delivery_ready: "vh_ready_delivery",
  player_review: "vh_delivered",
  revision_requested: "vh_revisions",
  revision_admin_review: "vh_revision_review",
  revision_changes_required: "vh_revision_required_for_approval",
  revision_delivery_ready: "vh_revision_delivery_ready",
  complete: "vh_completed"
};

const VIDEO_STATUS_TO_WORKFLOW_STATE = {
  submitted: "ready_for_editor",
  "ready-for-player-review": "player_review",
  "revision-requested": "revision_requested",
  approved: "complete"
};

const DEFAULT_SHARED = {
  partners: [],
  opportunities: [],
  applications: [],
  messages: [],
  bossCallSlots: [],
  biweeklyConfig: { enabled: true, anchorDate: "2026-08-05", formUrl: "" }
};

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url);
      const p = url.pathname;

      // GHL calls this endpoint server-to-server, so authenticate the webhook
      // before applying the browser-only cross-origin mutation guard below.
      if (p === "/api/webhooks/ghl" && request.method === "POST") return ghlWebhook(request, env, ctx);

      if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method) && isCrossOriginMutation(request)) {
        return json({ success: false, error: "Cross-origin requests are not allowed." }, 403);
      }

      if (p === "/api/health") return json({ success: true, service: "Futxperform Portal", release: "ghl-webhook-realtime-sync-20261006", time: new Date().toISOString() });
      if (p === "/api/config-check") return configCheck(env);
      if (p === "/team/hub-login" && request.method === "GET") return hubTeamLogin(request, env, url);

      if (p === "/api/auth/player/request" && request.method === "POST") return requestPlayerLogin(request, env);
      if (p === "/api/auth/player/verify" && (request.method === "POST" || request.method === "GET")) return verifyPlayerLogin(request, env);
      if (p === "/api/auth/player/logout" && request.method === "POST") return logoutPlayer();
      if (p === "/api/player/bootstrap" && request.method === "GET") return playerBootstrap(request, env, ctx);
      if (p === "/api/player/sync" && request.method === "POST") return playerSync(request, env, ctx);
      if (p === "/api/chat/rooms" && request.method === "GET") return playerChatRooms(request, env);
      if (p === "/api/chat/ws" && request.method === "GET") return playerChatSocket(request, env);

      if (p === "/team/api/bootstrap" && request.method === "GET") return accessBootstrap(request, env, "team");
      if (p === "/team/api/notifications" && request.method === "GET") return teamNotificationsGet(request, env);
      if (p === "/team/api/notifications/read" && request.method === "POST") return teamNotificationsRead(request, env);
      if (p === "/team/api/notifications/state" && request.method === "POST") return teamNotificationsState(request, env);
      if (p === "/team/api/cv/gmail/status" && request.method === "GET") return teamCvGmailStatus(request, env);
      if (p === "/team/api/cv/gmail/connect" && request.method === "GET") return teamCvGmailConnect(request, env, url);
      if (p === "/team/api/cv/gmail/oauth/callback" && request.method === "GET") return teamCvGmailOauthCallback(request, env, url);
      if (p === "/team/api/cv/gmail/import" && request.method === "POST") return teamCvGmailImport(request, env);
      if (p === "/team/api/cv/gmail/disconnect" && request.method === "POST") return teamCvGmailDisconnect(request, env);
      if (p.startsWith("/team/api/shared-chat/")) return sharedAffiliateChat(request, env, url);
      if (p === "/team/api/message-automations" && request.method === "GET") return getMessageAutomations(request, env);
      if (p === "/team/api/message-automations" && request.method === "PUT") return putMessageAutomations(request, env);
      if (p === "/team/api/chat/rooms" && request.method === "GET") return teamChatRooms(request, env);
      if (p === "/team/api/chat/unread" && request.method === "GET") return teamChatUnread(request, env);
      if (p === "/team/api/chat/priority" && request.method === "POST") return teamChatPriority(request, env);
      if (p === "/team/api/chat/broadcast" && request.method === "POST") return teamChatBroadcast(request, env);
      if (p === "/team/api/chat/read-state" && request.method === "POST") return teamChatReadState(request, env);
      if (p === "/team/api/chat/groups" && request.method === "POST") return createTeamChatGroup(request, env);
      if (p === "/team/api/chat/ws" && request.method === "GET") return teamChatSocket(request, env);
      if (p === "/team/api/sync" && request.method === "POST") return teamSync(request, env, ctx);
      if (p === "/team/api/opportunities/sync" && request.method === "POST") return teamOpportunitiesSync(request, env);
      if (p === "/team/api/payments" && request.method === "GET") return teamPaymentsGet(request, env);
      if (p === "/team/api/payments/search" && request.method === "GET") return teamPaymentsSearch(request, env, url);
      if (p === "/team/api/payments/verify-onboarding" && request.method === "POST") return teamPaymentsVerifyOnboarding(request, env);
      if (p === "/team/api/payments" && request.method === "POST") return teamPaymentsAdd(request, env);
      if (p.startsWith("/team/api/payments/") && p.endsWith("/fully-paid") && request.method === "POST") {
        const contactId = decodeURIComponent(p.slice("/team/api/payments/".length, -"/fully-paid".length));
        return teamPaymentsMarkFullyPaid(request, env, contactId);
      }
      if (p.startsWith("/team/api/payments/") && p.endsWith("/undo-fully-paid") && request.method === "POST") {
        const contactId = decodeURIComponent(p.slice("/team/api/payments/".length, -"/undo-fully-paid".length));
        return teamPaymentsUndoFullyPaid(request, env, contactId);
      }
      if (p.startsWith("/team/api/payments/") && request.method === "PATCH") {
        const contactId = decodeURIComponent(p.slice("/team/api/payments/".length));
        return teamPaymentsPatch(request, env, contactId);
      }
      if (p.startsWith("/team/api/payments/") && request.method === "DELETE") {
        const contactId = decodeURIComponent(p.slice("/team/api/payments/".length));
        return teamPaymentsRemove(request, env, contactId);
      }
      if (p.startsWith("/team/api/player/") && p.endsWith("/video-workflow") && request.method === "POST") {
        const contactId = decodeURIComponent(p.slice("/team/api/player/".length, -"/video-workflow".length));
        return teamPlayerVideoWorkflowAction(request, env, contactId);
      }
      if (p.startsWith("/team/api/player/") && p.endsWith("/workflow") && request.method === "POST") {
        const contactId = decodeURIComponent(p.slice("/team/api/player/".length, -"/workflow".length));
        return teamPlayerWorkflowAction(request, env, contactId);
      }
      if (p.startsWith("/team/api/player/") && request.method === "PATCH") return teamPlayerPatch(request, env, decodeURIComponent(p.slice("/team/api/player/".length)));
      if (p.startsWith("/team/api/files/")) return teamFileRoute(request, env, decodeURIComponent(p.slice("/team/api/files/".length)));
      if (p.startsWith("/api/player/files/")) return playerFileRoute(request, env, decodeURIComponent(p.slice("/api/player/files/".length)));
      if (p.startsWith("/partner/api/files/")) return partnerFileRoute(request, env, decodeURIComponent(p.slice("/partner/api/files/".length)));
      if (p === "/partner/api/bootstrap" && request.method === "GET") return accessBootstrap(request, env, "partner");
      if (p === "/partner/api/chat/rooms" && request.method === "GET") return partnerChatRooms(request, env);
      if (p === "/partner/api/chat/ws" && request.method === "GET") return partnerChatSocket(request, env);

      if (p.startsWith("/team/") && !p.startsWith("/team/api/")) {
        const identity = await requireAccessIdentity(request, env, "team");
        if (!identity.ok) return redirect("https://futxperform-hub.futxperform.workers.dev/");
      }

      if (p.startsWith("/api/")) return json({ success: false, error: "Route not found." }, 404);

      return env.ASSETS.fetch(request);
    } catch (error) {
      console.error(JSON.stringify({ event: "unhandled_error", message: error?.message, stack: error?.stack }));
      return json({ success: false, error: "Unexpected server error." }, 500);
    }
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScheduledMaintenance(env));
  }
};

const GHL_ED25519_PUBLIC_KEY_DER_BASE64 = "MCowBQYDK2VwAyEAi2HR1srL4o18O8BRa7gVJY7G7bupbN3H9AwJrHCDiOg=";

async function ghlWebhook(request, env, ctx) {
  if (!env.PORTAL_KV || !env.GHL_PRIVATE_TOKEN || !env.GHL_LOCATION_ID) {
    return json({ success: false, error: "GHL sync is not configured." }, 503);
  }

  const raw = await request.text();
  const signature = String(request.headers.get("X-GHL-Signature") || "").trim();
  const suppliedSecret = String(request.headers.get("X-FXP-Webhook-Secret") || new URL(request.url).searchParams.get("secret") || "");
  const expectedSecret = String(env.GHL_WEBHOOK_SECRET || "");
  const secretOk = expectedSecret.length >= 24 && timingSafeText(suppliedSecret, expectedSecret);
  const signatureOk = signature ? await verifyGhlWebhookSignature(raw, signature) : false;

  if (!signatureOk && !secretOk) {
    console.warn(JSON.stringify({ event: "ghl_webhook_rejected", reason: signature ? "invalid_signature" : "missing_auth" }));
    return json({ success: false, error: "Invalid webhook authentication." }, 401);
  }

  let payload;
  try {
    payload = JSON.parse(raw || "{}");
  } catch {
    return json({ success: false, error: "Invalid JSON payload." }, 400);
  }

  const webhookId = String(payload.webhookId || payload.webhook_id || "").trim();
  if (webhookId) {
    const dedupeKey = `${GHL_WEBHOOK_DEDUPE_PREFIX}${webhookId}`;
    if (await env.PORTAL_KV.get(dedupeKey)) return json({ success: true, duplicate: true });
    await env.PORTAL_KV.put(dedupeKey, "1", { expirationTtl: 86400 });
  }

  const work = processGhlWebhook(env, payload).catch((error) => {
    console.error(JSON.stringify({ event: "ghl_webhook_processing_failed", type: payload?.type, message: error?.message }));
  });
  if (ctx) ctx.waitUntil(work);
  else await work;

  return json({ success: true, accepted: true });
}

async function verifyGhlWebhookSignature(rawBody, signatureBase64) {
  try {
    const keyBytes = base64Decode(GHL_ED25519_PUBLIC_KEY_DER_BASE64);
    const signatureBytes = base64Decode(signatureBase64);
    const key = await crypto.subtle.importKey("spki", keyBytes, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, signatureBytes, new TextEncoder().encode(rawBody));
  } catch (error) {
    console.warn(JSON.stringify({ event: "ghl_webhook_signature_error", message: error?.message }));
    return false;
  }
}

function base64Decode(value) {
  const normalized = String(value || "").trim().replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "===".slice((normalized.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function ghlWebhookContactId(payload) {
  return String(payload?.contactId || payload?.id || payload?.data?.contactId || payload?.data?.id || "").trim();
}

function ghlWebhookLocationId(payload) {
  return String(payload?.locationId || payload?.data?.locationId || "").trim();
}

function shouldCachePlayerContact(contact, defs, env) {
  if (!isPlayerContact(contact, defs, env)) return false;
  const programStatus = normalizeStatus(customValue(contact, defs.programStatus));
  return hasContactTag(contact, "pro_pathway")
    || isShortlistCompletedContact(contact)
    || hasContactTag(contact, "program_completed")
    || programStatus === "pause";
}

async function upsertActivePlayerCacheContact(env, contact, defs) {
  if (!contact?.id) return;
  const cache = await loadActivePlayerCache(env);
  const contacts = Array.isArray(cache.contacts) ? cache.contacts.filter((item) => item?.id !== contact.id) : [];
  if (shouldCachePlayerContact(contact, defs, env)) contacts.push(contact);
  await saveActivePlayerCache(env, {
    ...cache,
    contacts,
    updatedAt: new Date().toISOString(),
    count: contacts.length
  });
}

async function removeActivePlayerCacheContact(env, contactId) {
  if (!contactId) return;
  const cache = await loadActivePlayerCache(env);
  const contacts = Array.isArray(cache.contacts) ? cache.contacts.filter((item) => item?.id !== contactId) : [];
  await saveActivePlayerCache(env, {
    ...cache,
    contacts,
    updatedAt: new Date().toISOString(),
    count: contacts.length
  });
}

async function processGhlWebhook(env, payload) {
  const type = String(payload?.type || payload?.event || "").trim();
  const locationId = ghlWebhookLocationId(payload);
  if (locationId && locationId !== String(env.GHL_LOCATION_ID)) {
    console.warn(JSON.stringify({ event: "ghl_webhook_ignored_location", type, locationId }));
    return;
  }

  const contactId = ghlWebhookContactId(payload);
  const contactEvents = new Set(["ContactCreate", "ContactUpdate", "ContactTagUpdate", "ContactDelete"]);
  if (!contactEvents.has(type) || !contactId) {
    console.log(JSON.stringify({ event: "ghl_webhook_ignored", type, contactId: contactId || null }));
    return;
  }

  // Cancel any in-progress paged snapshot. The next hourly reconciliation will
  // restart from page 1 instead of potentially committing pre-webhook state.
  await env.PORTAL_KV.delete(ACTIVE_PLAYERS_SYNC_KEY);

  if (type === "ContactDelete") {
    await removeActivePlayerCacheContact(env, contactId);
    console.log(JSON.stringify({ event: "ghl_contact_cache_removed", type, contactId }));
    return;
  }

  const [contact, defs] = await Promise.all([getContact(env, contactId), getFieldDefinitions(env)]);
  if (!contact) {
    await removeActivePlayerCacheContact(env, contactId);
    return;
  }

  await upsertActivePlayerCacheContact(env, contact, defs);
  if (isShortlistCompletedContact(contact)) await purgeFinishedCvForContact(env, contact);
  await evaluateMessageAutomationsForContact(env, contact, defs);

  console.log(JSON.stringify({
    event: "ghl_contact_cache_updated",
    type,
    contactId,
    cachedAsPlayer: shouldCachePlayerContact(contact, defs, env)
  }));
}

async function hubTeamLogin(request, env, url) {
  try {
    const identity = await env.CHAT_SERVICE.redeemWorkspaceTicket(url.searchParams.get("ticket"), "player_management");
    const now = Math.floor(Date.now() / 1000);
    const session = await signSession(env, {
      sub: identity.email,
      email: identity.email,
      name: String(identity.displayName || identity.name || identity.firstName || "").trim(),
      role: "team",
      source: "hub",
      iat: now,
      exp: now + SESSION_TTL_SECONDS
    });
    const cookie = `${SESSION_COOKIE}=${session}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
    const circleIds = String(url.searchParams.get("chat_circles") || "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => /^[A-Za-z0-9_-]{1,120}$/.test(id))
      .slice(0, 20);
    const destination = new URL("/team/dashboard.html", url.origin);
    if (circleIds.length) destination.searchParams.set("chat_circles", circleIds.join(","));
    return new Response(null, { status: 302, headers: { Location: `${destination.pathname}${destination.search}`, "Set-Cookie": cookie, "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(JSON.stringify({ event: "hub_team_login_failed", message: error?.message || String(error) }));
    return new Response(null, { status: 302, headers: { Location: "https://futxperform-hub.futxperform.workers.dev/", "Cache-Control": "no-store" } });
  }
}


function gmailOauthConfigured(env) {
  return Boolean(String(env.GMAIL_CLIENT_ID || "").trim() && String(env.GMAIL_CLIENT_SECRET || "").trim());
}

function gmailCvQuery(env) {
  return String(env.GMAIL_CV_QUERY || GMAIL_CV_DEFAULT_QUERY).trim() || GMAIL_CV_DEFAULT_QUERY;
}

function gmailCvMaxResults(env) {
  const value = Math.round(Number(env.GMAIL_CV_MAX_RESULTS || 500));
  return Math.max(1, Math.min(500, Number.isFinite(value) ? value : 500));
}

async function loadGmailCvConnection(env) {
  const envRefreshToken = String(env.GMAIL_REFRESH_TOKEN || "").trim();
  if (envRefreshToken) {
    return {
      refreshToken: envRefreshToken,
      connectedAt: "",
      connectedBy: "",
      source: "secret"
    };
  }
  if (!env.PORTAL_KV) return null;
  const value = await env.PORTAL_KV.get(GMAIL_CV_OAUTH_KEY, "json");
  if (!value?.refreshToken) return null;
  return { ...value, source: "oauth" };
}

function gmailCvRedirectUri(url, env) {
  return String(env.GMAIL_REDIRECT_URI || `${url.origin}/team/api/cv/gmail/oauth/callback`).trim();
}

function cvReviewRedirect(url, key, value) {
  const destination = new URL("/team/cv-review.html", url.origin);
  if (key) destination.searchParams.set(key, value);
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${destination.pathname}${destination.search}`,
      "Cache-Control": "no-store"
    }
  });
}

async function teamCvGmailStatus(request, env) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);

  const [connection, sync] = await Promise.all([
    loadGmailCvConnection(env),
    env.PORTAL_KV ? env.PORTAL_KV.get(GMAIL_CV_SYNC_KEY, "json") : null
  ]);

  return json({
    success: true,
    configured: gmailOauthConfigured(env),
    connected: Boolean(connection?.refreshToken),
    source: connection?.source || "",
    connectedAt: connection?.connectedAt || "",
    query: gmailCvQuery(env),
    lastSync: sync || null
  }, 200, { "Cache-Control": "no-store" });
}

async function teamCvGmailConnect(request, env, url) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return redirect("https://futxperform-hub.futxperform.workers.dev/");
  if (!isAllowedTeamIdentity(identity, env)) return cvReviewRedirect(url, "gmail", "not-allowed");
  if (!gmailOauthConfigured(env) || !env.PORTAL_KV) return cvReviewRedirect(url, "gmail", "not-configured");

  const state = randomToken(24);
  await env.PORTAL_KV.put(`${GMAIL_CV_OAUTH_STATE_PREFIX}${state}`, JSON.stringify({
    email: normalizeEmail(identity.email),
    createdAt: new Date().toISOString()
  }), { expirationTtl: 10 * 60 });

  const authorize = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorize.searchParams.set("client_id", String(env.GMAIL_CLIENT_ID));
  authorize.searchParams.set("redirect_uri", gmailCvRedirectUri(url, env));
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", "https://www.googleapis.com/auth/gmail.readonly");
  authorize.searchParams.set("access_type", "offline");
  authorize.searchParams.set("prompt", "consent");
  authorize.searchParams.set("include_granted_scopes", "true");
  authorize.searchParams.set("state", state);

  return new Response(null, {
    status: 302,
    headers: { Location: authorize.href, "Cache-Control": "no-store" }
  });
}

async function teamCvGmailOauthCallback(_request, env, url) {
  if (!gmailOauthConfigured(env) || !env.PORTAL_KV) return cvReviewRedirect(url, "gmail", "not-configured");

  const state = String(url.searchParams.get("state") || "");
  const code = String(url.searchParams.get("code") || "");
  const oauthError = String(url.searchParams.get("error") || "");
  if (oauthError) return cvReviewRedirect(url, "gmail", `error-${oauthError}`.slice(0, 80));
  if (!state || !code) return cvReviewRedirect(url, "gmail", "invalid-callback");

  const stateKey = `${GMAIL_CV_OAUTH_STATE_PREFIX}${state}`;
  const savedState = await env.PORTAL_KV.get(stateKey, "json");
  await env.PORTAL_KV.delete(stateKey);
  if (!savedState?.email) return cvReviewRedirect(url, "gmail", "expired-state");

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: String(env.GMAIL_CLIENT_ID),
      client_secret: String(env.GMAIL_CLIENT_SECRET),
      code,
      grant_type: "authorization_code",
      redirect_uri: gmailCvRedirectUri(url, env)
    })
  });
  const tokenData = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok) {
    console.error(JSON.stringify({ event: "gmail_cv_oauth_failed", status: tokenResponse.status, details: String(tokenData?.error_description || tokenData?.error || "").slice(0, 300) }));
    return cvReviewRedirect(url, "gmail", "token-error");
  }

  const existing = await env.PORTAL_KV.get(GMAIL_CV_OAUTH_KEY, "json");
  const refreshToken = String(tokenData.refresh_token || existing?.refreshToken || "").trim();
  if (!refreshToken) return cvReviewRedirect(url, "gmail", "no-refresh-token");

  await env.PORTAL_KV.put(GMAIL_CV_OAUTH_KEY, JSON.stringify({
    refreshToken,
    connectedAt: new Date().toISOString(),
    connectedBy: normalizeEmail(savedState.email),
    scope: String(tokenData.scope || "https://www.googleapis.com/auth/gmail.readonly")
  }));

  return cvReviewRedirect(url, "gmail", "connected");
}

async function teamCvGmailDisconnect(request, env) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);
  if (String(env.GMAIL_REFRESH_TOKEN || "").trim()) {
    return json({ success: false, error: "Gmail is connected through a Cloudflare secret. Remove GMAIL_REFRESH_TOKEN to disconnect it." }, 409);
  }
  if (env.PORTAL_KV) await env.PORTAL_KV.delete(GMAIL_CV_OAUTH_KEY);
  return json({ success: true });
}

async function gmailAccessToken(env) {
  if (!gmailOauthConfigured(env)) throw new Error("Gmail OAuth client is not configured.");
  const connection = await loadGmailCvConnection(env);
  if (!connection?.refreshToken) throw new Error("Gmail is not connected.");

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: String(env.GMAIL_CLIENT_ID),
      client_secret: String(env.GMAIL_CLIENT_SECRET),
      refresh_token: String(connection.refreshToken),
      grant_type: "refresh_token"
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new Error(String(data?.error_description || data?.error || "Unable to refresh Gmail access.").slice(0, 300));
  }
  return String(data.access_token);
}

async function gmailApiJson(env, accessToken, path) {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(String(data?.error?.message || data?.error_description || "Gmail API request failed.").slice(0, 300));
  }
  return data;
}

function gmailHeader(message, name) {
  const headers = Array.isArray(message?.payload?.headers) ? message.payload.headers : [];
  const match = headers.find((header) => String(header?.name || "").toLowerCase() === String(name || "").toLowerCase());
  return String(match?.value || "");
}

function decodeGmailText(data) {
  if (!data) return "";
  try {
    return new TextDecoder().decode(base64urlDecode(String(data)));
  } catch {
    return "";
  }
}

function collectGmailBodies(part, out = { text: [], html: [] }) {
  if (!part || typeof part !== "object") return out;
  const mime = String(part.mimeType || "").toLowerCase();
  const decoded = decodeGmailText(part?.body?.data);
  if (decoded && mime === "text/plain") out.text.push(decoded);
  if (decoded && mime === "text/html") out.html.push(decoded);
  for (const child of Array.isArray(part.parts) ? part.parts : []) collectGmailBodies(child, out);
  if (decoded && !mime && !out.text.length && !out.html.length) out.text.push(decoded);
  return out;
}

function decodeBasicHtmlEntities(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function stripHtml(value) {
  return decodeBasicHtmlEntities(String(value || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " "));
}

function unwrapGoogleRedirect(raw) {
  const cleaned = decodeBasicHtmlEntities(String(raw || "").trim().replace(/[)>.,;]+$/g, ""));
  if (!cleaned) return "";
  try {
    const url = new URL(cleaned);
    if ((url.hostname === "www.google.com" || url.hostname === "google.com") && url.pathname === "/url") {
      const target = url.searchParams.get("q") || url.searchParams.get("url");
      if (target) return sanitizePortalUrl(target, 3000);
    }
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function gmailUrlsFromBodies(text, html) {
  const candidates = [];
  const add = (raw) => {
    const url = unwrapGoogleRedirect(raw);
    if (url && !candidates.includes(url)) candidates.push(url);
  };
  const hrefPattern = /href\s*=\s*["']([^"']+)["']/gi;
  let match;
  while ((match = hrefPattern.exec(String(html || "")))) add(match[1]);

  const urlPattern = /https?:\/\/[^\s<>"']+/gi;
  for (const value of `${text || ""}\n${html || ""}`.match(urlPattern) || []) add(value);
  return candidates.slice(0, 80);
}

function cvSubmissionUrlScore(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { return -999; }
  const host = url.hostname.toLowerCase();
  const path = `${url.pathname}${url.search}`.toLowerCase();
  const full = url.href.toLowerCase();

  if (["accounts.google.com", "support.google.com", "policies.google.com", "myaccount.google.com"].includes(host)) return -500;
  if (/unsubscribe|privacy|terms|preferences/.test(full)) return -300;

  let score = 0;
  // CV notification emails contain the actual prefilled editor as well as
  // supporting image/file links. The editor is the admin's primary action.
  if (
    (host === "futxperform.com" || host.endsWith(".futxperform.com")) &&
    /\/pages\/admin-cv-generator(?:-\d+)?/.test(url.pathname.toLowerCase())
  ) score += 500;
  if (host === "drive.google.com") score += 120;
  if (host === "docs.google.com") score += 20;
  if (host === "docs.google.com" && /\/document\//.test(path)) score += 115;
  if (host === "docs.google.com" && /\/forms\//.test(path)) score += 70;
  if (host === "forms.gle") score += 70;
  if (host.endsWith("googleusercontent.com")) score += 55;
  if (/\.(pdf|jpe?g)(?:$|[?#])/.test(path)) score += 140;
  if (/(^|[-_/])(cv|resume|curriculum)([-_/]|$)/.test(path)) score += 75;
  if (/response|submission|upload|file/.test(path)) score += 25;
  if (host === "mail.google.com") score -= 100;
  return score;
}

function chooseGmailCvUrl(urls) {
  return (Array.isArray(urls) ? urls : [])
    .map((url) => ({ url, score: cvSubmissionUrlScore(url) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)[0]?.url || "";
}

function normalizeSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9@._+\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function gmailPlayerMatch(players, messageText, fromHeader) {
  const haystack = normalizeSearchText(`${fromHeader || ""}\n${messageText || ""}`);
  const labeledName = String(messageText || "").match(/(?:^|[\r\n])\s*player(?:\s+name)?\s*:\s*([^\r\n<]+)/i)?.[1] || "";
  const normalizedLabeledName = normalizeSearchText(labeledName);
  const candidates = [];

  for (const player of players) {
    const email = normalizeEmail(player.email);
    const name = normalizeSearchText(player.name);
    let score = 0;
    let matchedBy = "";
    if (name && normalizedLabeledName === name) {
      score = 300;
      matchedBy = "name";
    } else if (email && haystack.includes(email)) {
      score = 200;
      matchedBy = "email";
    } else if (name.length >= 5 && haystack.includes(name)) {
      score = 80 + Math.min(20, name.length);
      matchedBy = "name";
    }
    if (score) candidates.push({ player, score, matchedBy });
  }

  candidates.sort((a, b) => b.score - a.score);
  if (!candidates.length) return null;
  if (candidates.length > 1 && candidates[0].score === candidates[1].score) return null;
  return candidates[0];
}

function isNewerGmailCvSubmission(existing, emailDate, messageId) {
  if (!existing?.gmailCvMessageId) return true;
  if (String(existing.gmailCvMessageId) === String(messageId)) return false;
  const currentTime = Date.parse(String(existing.gmailCvEmailDate || existing.gmailCvImportedAt || ""));
  const incomingTime = Date.parse(String(emailDate || ""));
  if (!Number.isFinite(currentTime) || !Number.isFinite(incomingTime)) return true;
  return incomingTime >= currentTime;
}

async function importGmailCvSubmissions(env, { actor = "scheduled", contacts = null } = {}) {
  if (!env.PORTAL_KV) throw new Error("Cloudflare KV is not configured.");
  const accessToken = await gmailAccessToken(env);
  const query = gmailCvQuery(env);
  const maxResults = gmailCvMaxResults(env);

  let portalContacts = Array.isArray(contacts) ? contacts : await listPlayerContacts(env);
  portalContacts = await includeManualOnboardingContacts(env, portalContacts);
  const players = portalContacts.map((contact) => ({
    id: String(contact?.id || ""),
    name: contactDisplayName(contact),
    email: normalizeEmail(contact?.email)
  })).filter((player) => player.id);

  const messageRefs = [];
  let pageToken = "";
  do {
    const remaining = maxResults - messageRefs.length;
    const pageSize = Math.min(100, remaining);
    const pagePath = `messages?q=${encodeURIComponent(query)}&maxResults=${pageSize}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const searchData = await gmailApiJson(env, accessToken, pagePath);
    const pageMessages = Array.isArray(searchData.messages) ? searchData.messages : [];
    messageRefs.push(...pageMessages.slice(0, remaining));
    pageToken = String(searchData.nextPageToken || "");
  } while (pageToken && messageRefs.length < maxResults);
  const imported = [];
  let unmatched = 0;
  let noLink = 0;

  for (const ref of messageRefs) {
    if (!ref?.id) continue;
    const message = await gmailApiJson(env, accessToken, `messages/${encodeURIComponent(ref.id)}?format=full`);
    const bodies = collectGmailBodies(message.payload);
    const html = bodies.html.join("\n");
    const text = `${gmailHeader(message, "Subject")}\n${gmailHeader(message, "From")}\n${gmailHeader(message, "To")}\n${bodies.text.join("\n")}\n${stripHtml(html)}`;
    const match = gmailPlayerMatch(players, text, gmailHeader(message, "From"));
    if (!match) {
      unmatched += 1;
      continue;
    }

    const cvUrl = chooseGmailCvUrl(gmailUrlsFromBodies(bodies.text.join("\n"), html));
    if (!cvUrl) {
      noLink += 1;
      continue;
    }

    const emailDateMs = Number(message.internalDate || 0);
    const emailDate = emailDateMs > 0 ? new Date(emailDateMs).toISOString() : new Date().toISOString();
    const current = await loadPlayerOverlay(env, match.player.id);
    // Re-save the same message when link-selection rules identify a better
    // destination (for example, the prefilled editor instead of an attachment).
    if (!isNewerGmailCvSubmission(current, emailDate, message.id) && current.gmailCvUrl === cvUrl) continue;

    await savePlayerOverlay(env, match.player.id, {
      ...current,
      gmailCvUrl: cvUrl,
      gmailCvMessageId: String(message.id),
      gmailCvSubject: gmailHeader(message, "Subject").slice(0, 300),
      gmailCvEmailDate: emailDate,
      gmailCvImportedAt: new Date().toISOString(),
      gmailCvMatchedBy: match.matchedBy,
      cvSubmittedAt: current.cvSubmittedAt || emailDate
    });
    imported.push({ playerId: match.player.id, playerName: match.player.name, matchedBy: match.matchedBy });
  }

  const sync = {
    syncedAt: new Date().toISOString(),
    actor: String(actor || "scheduled").slice(0, 120),
    scanned: messageRefs.length,
    imported: imported.length,
    unmatched,
    noLink,
    query
  };
  await env.PORTAL_KV.put(GMAIL_CV_SYNC_KEY, JSON.stringify(sync));
  return { ...sync, matches: imported.slice(0, 30) };
}

async function teamCvGmailImport(request, env) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);

  try {
    const result = await importGmailCvSubmissions(env, { actor: normalizeEmail(identity.email) || "team" });
    if (Number(result?.imported || 0) > 0) {
      const count = Number(result.imported);
      const importTexts = teamNotificationText(identity, env, `imported ${count} CV submission${count === 1 ? "" : "s"} from Gmail into CV Review.`);
      await emitTeamNotification(env, identity, {
        ...importTexts,
        type: "gmail-cv-import",
        href: "/team/cv-review.html"
      });
    }
    return json({ success: true, result }, 200, { "Cache-Control": "no-store" });
  } catch (error) {
    console.error(JSON.stringify({ event: "gmail_cv_import_failed", actor: normalizeEmail(identity.email), message: error?.message }));
    return json({ success: false, error: error?.message || "Unable to import CV submissions from Gmail." }, 502);
  }
}

async function sharedAffiliateChat(request, env, url) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ error: identity.error }, 401);
  const rest = url.pathname.slice("/team/api/shared-chat/".length);
  try {
    if (rest === "directory" && request.method === "GET") return json(await env.CHAT_SERVICE.directory(identity.email));
    const circleMatch = rest.match(/^circles\/([^/]+)$/);
    if (circleMatch && (request.method === "POST" || request.method === "DELETE")) {
      return json(await env.CHAT_SERVICE.setConversationCircle(identity.email, decodeURIComponent(circleMatch[1]), request.method === "POST"));
    }
    const avatarMatch = rest.match(/^profile\/avatar\/([^/]+)$/);
    if (avatarMatch && request.method === "GET") {
      const avatar = await env.CHAT_SERVICE.profileAvatar(identity.email, decodeURIComponent(avatarMatch[1]));
      return new Response(avatar.bytes, { headers: { "Content-Type": avatar.type, "Cache-Control": "private, max-age=300" } });
    }
    const attachmentMatch = rest.match(/^dm\/([^/]+)\/attachment\/([^/]+)$/);
    if (attachmentMatch && request.method === "GET") {
      const file = await env.CHAT_SERVICE.attachment(
        identity.email,
        decodeURIComponent(attachmentMatch[1]),
        decodeURIComponent(attachmentMatch[2])
      );
      return sharedChatAttachmentResponse(file);
    }
    const reactionMatch = rest.match(/^dm\/([^/]+)\/([^/]+)\/reaction$/);
    if (reactionMatch && request.method === "POST") {
      const payload = await request.json();
      return json(await env.CHAT_SERVICE.react(identity.email, decodeURIComponent(reactionMatch[1]), decodeURIComponent(reactionMatch[2]), payload.emoji));
    }
    const match = rest.match(/^dm\/([^/]+)$/);
    if (match && request.method === "GET") return json(await env.CHAT_SERVICE.messages(identity.email, decodeURIComponent(match[1])));
    if (match && request.method === "POST") {
      const payload = await sharedChatMessagePayload(request);
      return json(await env.CHAT_SERVICE.send(identity.email, decodeURIComponent(match[1]), payload));
    }
    return json({ error: "Not found" }, 404);
  } catch (error) {
    return json({ error: error?.message || "Messaging failed" }, 400);
  }
}

async function sharedChatMessagePayload(request) {
  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    const form = await request.formData();
    const upload = form.get("file");
    const payload = { body: String(form.get("body") || "") };
    if (upload && typeof upload.arrayBuffer === "function") {
      if (Number(upload.size || 0) > 5 * 1024 * 1024) throw new Error("Attachments must be 5 MB or smaller");
      payload.attachment = {
        name: String(upload.name || "attachment"),
        type: String(upload.type || "application/octet-stream"),
        bytes: new Uint8Array(await upload.arrayBuffer())
      };
    }
    return payload;
  }
  const body = await request.json();
  return { body: body.body };
}

function sharedChatAttachmentResponse(file) {
  const type = String(file.type || "application/octet-stream");
  const inline = /^(image\/(jpeg|png|gif|webp)|application\/pdf)$/i.test(type);
  const encodedName = encodeURIComponent(String(file.name || "attachment"));
  return new Response(file.bytes, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(file.size || file.bytes?.byteLength || 0),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="attachment"; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function configCheck(env) {
  return json({
    success: true,
    configured: {
      ghlToken: Boolean(env.GHL_PRIVATE_TOKEN),
      ghlLocation: Boolean(env.GHL_LOCATION_ID),
      portalKv: Boolean(env.PORTAL_KV),
      sessionSecret: String(env.SESSION_SECRET || "").length >= 32,
      accessTeamDomain: configuredValue(env.ACCESS_TEAM_DOMAIN),
      accessTeamAud: configuredValue(env.ACCESS_TEAM_AUD),
      accessPartnerAud: configuredValue(env.ACCESS_PARTNER_AUD),
      ghlWebhookSecret: String(env.GHL_WEBHOOK_SECRET || "").length >= 24
    },
    requiredContactType: requiredContactType(env)
  });
}

async function requestPlayerLogin(request, env) {
  assertCoreConfig(env);
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const challengeId = randomToken(18);
  const generic = { success: true, challengeId, message: "If that email is eligible, a one-time login code has been sent." };
  if (!validEmail(email)) return json(generic, 202);

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (await isRateLimited(env, `otp:ip:${ip}`, 15, 3600)) return json(generic, 202);
  if (await isRateLimited(env, `otp:email:${await sha256Hex(email)}`, 6, 3600)) return json(generic, 202);

  let contact;
  try { contact = await findContactByEmail(env, email); } catch (e) {
    console.error(JSON.stringify({ event: "ghl_login_lookup_failed", message: e.message }));
    return json(generic, 202);
  }
  if (!contact) return json(generic, 202);

  const defs = await getFieldDefinitions(env);
  const role = portalRoleForContact(contact, defs, env);
  if (!role) return json(generic, 202);

  const rawToken = randomToken(32);
  const code = randomDigits(6);
  const codeHash = await hashOtp(env, challengeId, code);
  const tokenHash = await sha256Hex(rawToken);
  const now = Math.floor(Date.now() / 1000);
  const record = { challengeId, contactId: contact.id, email, role, codeHash, tokenHash, attempts: 0, exp: now + OTP_TTL_SECONDS };
  await env.PORTAL_KV.put(`otp:${challengeId}`, JSON.stringify(record), { expirationTtl: OTP_TTL_SECONDS + 60 });
  await env.PORTAL_KV.put(`otp-token:${tokenHash}`, challengeId, { expirationTtl: OTP_TTL_SECONDS + 60 });

  const base = new URL(request.url).origin;
  const link = `${base}/api/auth/player/verify?token=${encodeURIComponent(rawToken)}`;
  const sent = await sendOtpEmail(env, contact, code, link);
  if (!sent.ok) {
    await env.PORTAL_KV.delete(`otp:${challengeId}`);
    await env.PORTAL_KV.delete(`otp-token:${tokenHash}`);
    console.error(JSON.stringify({ event: "otp_email_failed", status: sent.status, details: sent.details }));
    return json(generic, 202);
  }
  return json(generic, 202);
}

async function verifyPlayerLogin(request, env) {
  assertCoreConfig(env);
  let challengeId = "", code = "", rawToken = "";
  if (request.method === "GET") {
    const url = new URL(request.url);
    rawToken = url.searchParams.get("token") || "";
    if (!rawToken) return redirect("/login.html?error=invalid-code");
    const tokenHash = await sha256Hex(rawToken);
    challengeId = await env.PORTAL_KV.get(`otp-token:${tokenHash}`) || "";
  } else {
    const body = await readJson(request);
    challengeId = String(body.challengeId || "");
    code = String(body.code || "").replace(/\D/g, "").slice(0, 6);
  }

  const recordRaw = challengeId ? await env.PORTAL_KV.get(`otp:${challengeId}`) : null;
  if (!recordRaw) return request.method === "GET" ? redirect("/login.html?error=invalid-code") : json({ success: false, error: "That code is invalid or expired." }, 401);
  const record = JSON.parse(recordRaw);
  const now = Math.floor(Date.now() / 1000);
  if (record.exp < now || record.attempts >= MAX_OTP_ATTEMPTS) return invalidOtp(request, env, record, "That code is invalid or expired.");

  let ok = false;
  if (rawToken) ok = timingSafeText(await sha256Hex(rawToken), record.tokenHash);
  else if (code.length === 6) ok = timingSafeText(await hashOtp(env, challengeId, code), record.codeHash);

  if (!ok) {
    record.attempts += 1;
    await env.PORTAL_KV.put(`otp:${challengeId}`, JSON.stringify(record), { expirationTtl: Math.max(60, record.exp - now + 60) });
    return request.method === "GET" ? redirect("/login.html?error=invalid-code") : json({ success: false, error: "That code is invalid or expired." }, 401);
  }

  await env.PORTAL_KV.delete(`otp:${challengeId}`);
  await env.PORTAL_KV.delete(`otp-token:${record.tokenHash}`);

  const contact = await getContact(env, record.contactId);
  const defs = await getFieldDefinitions(env);
  const role = contact ? portalRoleForContact(contact, defs, env) : "";
  if (!role || role !== record.role) return request.method === "GET" ? redirect("/login.html?error=ineligible") : json({ success: false, error: "This account is not currently eligible for portal access." }, 403);

  const session = await signSession(env, { sub: record.contactId, email: record.email, role, iat: now, exp: now + SESSION_TTL_SECONDS });
  const cookie = `${SESSION_COOKIE}=${session}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
  const playerOverlay = role === "player" ? await loadPlayerOverlay(env, record.contactId) : {};
  const onboardingComplete = role === "player" && (
    Boolean(playerOverlay.shortlistApproved) ||
    normalizeStatus(playerOverlay.shortlistStatus) === "approved" ||
    isShortlistCompletedContact(contact) ||
    normalizeStatus(customValue(contact, defs.shortlistStatus)) === "approved"
  );
  const destination = role === "partner"
    ? "/partner/players.html"
    : onboardingComplete
      ? "/player/opportunities.html"
      : "/player/dashboard.html";
  if (request.method === "GET") return new Response(null, { status: 302, headers: { Location: destination, "Set-Cookie": cookie, "Cache-Control": "no-store" } });
  return json({ success: true, role, redirect: destination }, 200, { "Set-Cookie": cookie });
}

async function invalidOtp(request, env, record, message) {
  if (record?.challengeId) await env.PORTAL_KV.delete(`otp:${record.challengeId}`);
  if (record?.tokenHash) await env.PORTAL_KV.delete(`otp-token:${record.tokenHash}`);
  return request.method === "GET" ? redirect("/login.html?error=invalid-code") : json({ success: false, error: message }, 401);
}

function logoutPlayer() {
  return json({ success: true }, 200, { "Set-Cookie": `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` });
}

async function playerBootstrap(request, env, ctx) {
  assertCoreConfig(env);
  const auth = await requireEligiblePlayer(request, env);
  if (!auth) return json({ success: false, error: "Login required or player account is no longer eligible." }, 401);
  const { session, contact, defs } = auth;
  const shared = await loadShared(env);
  const player = await contactToPlayer(env, contact, defs);
  if (ctx) ctx.waitUntil(evaluateMessageAutomationsForContact(env, contact, defs, player));
  const data = scopedPlayerData(shared, player);
  return json({ success: true, session: { role: "player", email: session.email, playerId: session.sub }, data }, 200, { "Cache-Control": "no-store" });
}

async function accessBootstrap(request, env, role) {
  assertCoreConfig(env);
  const identity = role === "partner"
    ? await requirePartnerIdentity(request, env)
    : await requireAccessIdentity(request, env, role);
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  const email = normalizeEmail(identity.email);
  if (role === "team") {
    if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "This staff account is not allowed." }, 403);
  }

  const defs = await getFieldDefinitions(env);

  let contacts;
  if (role === "team") {
    const forceFresh = new URL(request.url).searchParams.get("fresh") === "1";
    if (forceFresh) {
      // Used immediately after a workflow button updates GHL. Bypass the
      // Cloudflare KV player cache so the UI can confirm the new GHL tags
      // without waiting for a page refresh or the next scheduled cache sync.
      contacts = await listPlayerContacts(env);
    } else {
      const activeCache = await loadActivePlayerCache(env);
      contacts = Array.isArray(activeCache.contacts) ? activeCache.contacts : [];
      if (!activeCache.complete || contacts.length === 0) {
        contacts = await listPlayerContacts(env);
      }
    }
  } else {
    contacts = await listPlayerContacts(env);
  }

  if (role === "team") {
    // A contact manually added from Payments must appear in Player Portal >
    // Onboarding immediately, even when its GHL Contact Type is not Customer.
    // Customer contacts remain sourced from the normal cached GHL list.
    contacts = await includeManualOnboardingContacts(env, contacts);
  }

  const shared = await loadShared(env);
  // A staff bootstrap can include hundreds of players. Keep its work to the
  // cached overlay for each contact; full contact and owner lookups here can
  // exhaust the Worker's subrequest allowance before the page can open.
  const ownerNames = new Map();
  const bulk = contacts.length > 50;
  const players = await Promise.all(contacts.map((c) => contactToPlayer(env, c, defs, { bulk, ownerNames })));
  const allPlayers = players.filter(Boolean);

  if (role === "team") {
    const data = { ...shared, players: allPlayers, completedPlayers: allPlayers.filter((p) => Boolean(p.programCompleted)) };
    return json({
      success: true,
      session: { role, email, name: staffDisplayName(identity, env) },
      data
    }, 200, { "Cache-Control": "no-store" });
  }

  const partnerName = resolvePartnerName(shared, email, identity.contact);
  const visible = allPlayers.filter((p) => !isPlayerPausedForPartner(p) && Array.isArray(p.partners) && p.partners.some((name) => normalizeStatus(name) === normalizeStatus(partnerName)));
  const visibleIds = new Set(visible.map((p) => p.id));
  const data = {
    partners: [],
    players: visible,
    completedPlayers: [],
    opportunities: shared.opportunities || [],
    applications: (shared.applications || []).filter((a) => visibleIds.has(a.playerId)),
    messages: [],
    bossCallSlots: [],
    biweeklyConfig: shared.biweeklyConfig || DEFAULT_SHARED.biweeklyConfig
  };
  return json({ success: true, session: { role, email, partnerName }, data }, 200, { "Cache-Control": "no-store" });
}

async function playerSync(request, env, ctx) {
  assertCoreConfig(env);
  const auth = await requireEligiblePlayer(request, env);
  if (!auth) return json({ success: false, error: "Login required or player account is no longer eligible." }, 401);
  const { session, defs, contact } = auth;
  const incoming = await readJson(request);
  const data = incoming.data || incoming;
  const own = [...(Array.isArray(data.players) ? data.players : []), ...(Array.isArray(data.completedPlayers) ? data.completedPlayers : [])].find((p) => p?.id === session.sub);
  const shared = await loadShared(env);

  if (own) {
    const current = await loadPlayerOverlay(env, session.sub);
    const patch = sanitizePlayerSelfPatch(own, current);

    if (patch.cvStatus === "Own CV") {
      const expectedOwnCvKey = `own-cv:${session.sub}`;
      const hasUploadedOwnCv = env.PORTAL_FILES && patch.ownCvFileKey === expectedOwnCvKey
        ? await env.PORTAL_FILES.head(expectedOwnCvKey)
        : null;
      if (!hasUploadedOwnCv) {
        delete patch.cvStatus;
        delete patch.ownCvMode;
        delete patch.ownCvFileKey;
        delete patch.ownCvFileName;
        delete patch.ownCvFileSize;
        delete patch.ownCvUploadedAt;
      }
    }

    const nextOverlay = { ...current, ...patch };
    const completedPlayer = hasAnyContactTag(contact, ["program_complete", "program_completed"])
      || normalizeStatus(customValue(contact, defs.programStatus)).startsWith("completed");
    if (completedPlayer) delete nextOverlay.biweeklyResponses;
    await savePlayerOverlay(env, session.sub, nextOverlay);

    const propertyMap = { cvStatus: "cvStatus", videoStatus: "videoStatus", shortlistStatus: "shortlistStatus", driveUrl: "googleDriveFolder" };
    const customFields = [];
    for (const [prop, defKey] of Object.entries(propertyMap)) {
      if (!Object.prototype.hasOwnProperty.call(patch, prop)) continue;
      const def = primaryFieldDef(defs[defKey]);
      if (def?.id) customFields.push({ id: def.id, value: patch[prop] });
    }
    if (patch.ownVideoMode === "profile" && patch.ownVideoUrl) {
      const videoUrlDef = primaryFieldDef(defs.videoUrl);
      if (videoUrlDef?.id) customFields.push({ id: videoUrlDef.id, value: patch.ownVideoUrl });
    }
    if (customFields.length) {
      const response = await fetch(`${GHL_BASE}/contacts/${encodeURIComponent(session.sub)}`, {
        method: "PUT",
        headers: ghlHeaders(env),
        body: JSON.stringify({ customFields })
      });
      if (!response.ok) {
        const details = (await response.text()).slice(0, 500);
        console.error(JSON.stringify({ event: "ghl_player_sync_failed", contactId: session.sub, status: response.status, details }));
        return json({ success: false, error: "Your portal progress was saved, but GHL could not be updated." }, 502);
      }
    }

    if (Object.prototype.hasOwnProperty.call(patch, "videoStatus")) {
      const state = VIDEO_STATUS_TO_WORKFLOW_STATE[normalizeStatus(patch.videoStatus)];
      if (state) {
        try {
          await applyVideoWorkflowState(env, contact, state);
        } catch (error) {
          console.error(JSON.stringify({ event: "ghl_player_video_workflow_failed", contactId: session.sub, state, message: error?.message }));
          return json({ success: false, error: "Your portal progress was saved, but the GHL video workflow tag could not be updated." }, 502);
        }
      }
    }
  }

  const playerId = session.sub;
  shared.applications = mergeOwned(shared.applications, Array.isArray(data.applications) ? data.applications : [], playerId, "playerId");
  shared.messages = mergeOwned(shared.messages, Array.isArray(data.messages) ? data.messages : [], playerId, "playerId");
  if (Array.isArray(data.bossCallSlots)) {
    shared.bossCallSlots = shared.bossCallSlots.map((slot) => {
      const incomingSlot = data.bossCallSlots.find((candidate) => candidate?.id === slot.id);
      if (!incomingSlot) return slot;
      if (!slot.bookedByPlayerId && incomingSlot.bookedByPlayerId === playerId) return { ...slot, bookedByPlayerId: playerId };
      return slot;
    });
  }
  ctx.waitUntil(saveShared(env, shared));
  return json({ success: true });
}

function sanitizePortalUrl(value, maxLength = 1200) {
  const raw = String(value || "").trim().slice(0, maxLength);
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : "";
  } catch {
    return "";
  }
}

function sanitizeBestVideos(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).map((item, index) => {
    const safe = item && typeof item === "object" ? item : {};
    return {
      id: String(safe.id || `best-video-${index + 1}`).trim().slice(0, 120),
      title: String(safe.title || "").trim().slice(0, 160),
      url: sanitizePortalUrl(safe.url),
      notes: String(safe.notes || "").trim().slice(0, 1200),
      submittedAt: String(safe.submittedAt || "").trim().slice(0, 80)
    };
  }).filter((item) => item.url);
}

function sanitizeBiweeklyResponses(value) {
  if (!Array.isArray(value)) return [];
  const text = (input, max) => String(input || "").trim().slice(0, max);
  const rating = (input) => {
    const number = Number(input);
    return Number.isFinite(number) ? Math.min(10, Math.max(0, Math.round(number))) : 0;
  };

  return value.slice(-60).map((item) => {
    const safe = item && typeof item === "object" ? item : {};
    return {
      dueDate: text(safe.dueDate, 20),
      respondedAt: text(safe.respondedAt, 80),
      notes: text(safe.notes, 1500),
      source: text(safe.source, 30) || "player",
      physicalRating: rating(safe.physicalRating),
      motivationRating: rating(safe.motivationRating),
      injuryStatus: text(safe.injuryStatus, 80),
      injuryDetails: text(safe.injuryDetails, 1200),
      playedMatches: text(safe.playedMatches, 20),
      matchSummary: text(safe.matchSummary, 1500),
      positiveUpdates: text(safe.positiveUpdates, 2000),
      newMedia: text(safe.newMedia, 40),
      mediaDriveUrl: sanitizePortalUrl(safe.mediaDriveUrl),
      mediaConsent: Boolean(safe.mediaConsent),
      needsSupport: text(safe.needsSupport, 20),
      supportDetails: text(safe.supportDetails, 2000),
      additionalUpdates: text(safe.additionalUpdates, 2000)
    };
  }).filter((item) => item.dueDate);
}

function sanitizePlayerSelfPatch(player, current = {}) {
  const allowed = [
    "driveUrl", "sourceVideoUrl", "videoAssetsSubmittedAt", "paymentDate",
    "cvSubmittedAt", "cvRevisionDecision", "cvRevisionNotes", "cvRevisionRequestedAt", "cvRevisionResolvedAt",
    "revisionDecision", "revisionNotes", "revisionRequestedAt", "playerVideoRespondedAt",
    "shortlistSubmittedAt", "sixthWeekCallScheduledAt", "sixthWeekCallSlotId", "sixthWeekCallBookedAt",
    "biweeklyResponses", "bestVideos",
    "ownCvFileKey", "ownCvFileName", "ownCvFileSize", "ownCvUploadedAt", "ownCvMode", "ownCvAssessmentStatus",
    "ownVideoUrl", "ownVideoMode", "ownVideoAssessmentStatus", "ownVideoSubmittedAt",
    "paymentReceiptFileKey", "paymentReceiptFileName", "paymentReceiptFileSize", "paymentReceiptSubmittedAt", "paymentReceiptStatus", "paymentReceiptReviewedAt"
  ];
  const patch = pick(player, allowed);
  if (Object.prototype.hasOwnProperty.call(patch, "bestVideos")) patch.bestVideos = sanitizeBestVideos(patch.bestVideos);
  if (Object.prototype.hasOwnProperty.call(patch, "biweeklyResponses")) patch.biweeklyResponses = sanitizeBiweeklyResponses(patch.biweeklyResponses);

  if (Object.prototype.hasOwnProperty.call(patch, "ownCvFileKey")) {
    const expected = `own-cv:${String(player?.id || "")}`;
    patch.ownCvFileKey = patch.ownCvFileKey === expected ? expected : "";
  }
  if (Object.prototype.hasOwnProperty.call(patch, "paymentReceiptFileKey")) {
    const expected = `payment-receipt:${String(player?.id || "")}`;
    patch.paymentReceiptFileKey = patch.paymentReceiptFileKey === expected ? expected : "";
  }
  if (Object.prototype.hasOwnProperty.call(patch, "ownCvFileName")) patch.ownCvFileName = String(patch.ownCvFileName || "").trim().slice(0, 180);
  if (Object.prototype.hasOwnProperty.call(patch, "paymentReceiptFileName")) patch.paymentReceiptFileName = String(patch.paymentReceiptFileName || "").trim().slice(0, 180);
  if (Object.prototype.hasOwnProperty.call(patch, "ownCvFileSize")) patch.ownCvFileSize = Math.max(0, Math.min(20 * 1024 * 1024, Number(patch.ownCvFileSize) || 0));
  if (Object.prototype.hasOwnProperty.call(patch, "paymentReceiptFileSize")) patch.paymentReceiptFileSize = Math.max(0, Math.min(20 * 1024 * 1024, Number(patch.paymentReceiptFileSize) || 0));
  if (Object.prototype.hasOwnProperty.call(patch, "ownCvMode")) patch.ownCvMode = ["assessment", "profile"].includes(patch.ownCvMode) ? patch.ownCvMode : "";
  if (Object.prototype.hasOwnProperty.call(patch, "ownVideoMode")) patch.ownVideoMode = ["assessment", "profile"].includes(patch.ownVideoMode) ? patch.ownVideoMode : "";
  if (Object.prototype.hasOwnProperty.call(patch, "ownVideoUrl")) patch.ownVideoUrl = sanitizePortalUrl(patch.ownVideoUrl);
  if (Object.prototype.hasOwnProperty.call(patch, "sourceVideoUrl")) patch.sourceVideoUrl = sanitizePortalUrl(patch.sourceVideoUrl);
  const newOwnCvUpload = Boolean(patch.ownCvUploadedAt && patch.ownCvUploadedAt !== current.ownCvUploadedAt);
  const newOwnVideoSubmission = Boolean(patch.ownVideoSubmittedAt && patch.ownVideoSubmittedAt !== current.ownVideoSubmittedAt);
  const newReceiptUpload = Boolean(patch.paymentReceiptSubmittedAt && patch.paymentReceiptSubmittedAt !== current.paymentReceiptSubmittedAt);

  if (newOwnCvUpload) {
    patch.ownCvAssessmentStatus = patch.ownCvMode === "assessment" ? "Pending assessment" : "";
  } else {
    delete patch.ownCvAssessmentStatus;
  }

  if (newOwnVideoSubmission) {
    patch.ownVideoAssessmentStatus = patch.ownVideoMode === "assessment" ? "Pending assessment" : "";
  } else {
    delete patch.ownVideoAssessmentStatus;
  }

  if (newReceiptUpload) {
    patch.paymentReceiptStatus = "Pending approval";
    patch.paymentReceiptReviewedAt = "";
  } else {
    delete patch.paymentReceiptStatus;
    delete patch.paymentReceiptReviewedAt;
  }

  const cv = normalizeStatus(player.cvStatus);
  const currentOwnCvApproved = normalizeStatus(current.ownCvAssessmentStatus) === "approved";
  if (["submitted", "revision-requested"].includes(cv) && !(patch.ownCvMode === "assessment" && currentOwnCvApproved && !newOwnCvUpload)) patch.cvStatus = player.cvStatus;
  if (["own-cv", "own_cv"].includes(cv) && patch.ownCvMode === "profile" && patch.ownCvFileKey) patch.cvStatus = "Own CV";

  const video = normalizeStatus(player.videoStatus);
  const currentOwnVideoApproved = normalizeStatus(current.ownVideoAssessmentStatus) === "approved";
  if (["submitted", "revision-requested"].includes(video) && !(patch.ownVideoMode === "assessment" && currentOwnVideoApproved && !newOwnVideoSubmission)) patch.videoStatus = player.videoStatus;
  if (video === "approved" && (current.editorLink || current.videoUrl || (patch.ownVideoMode === "profile" && patch.ownVideoUrl))) patch.videoStatus = "Approved";

  const shortlist = normalizeStatus(player.shortlistStatus);
  if (shortlist === "submitted") patch.shortlistStatus = player.shortlistStatus;

  return patch;
}

async function teamSync(request, env, ctx) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);

  const incoming = await readJson(request);
  const data = incoming.data || incoming;
  const shared = {
    partners: Array.isArray(data.partners) ? data.partners : [],
    opportunities: Array.isArray(data.opportunities) ? data.opportunities : [],
    applications: Array.isArray(data.applications) ? data.applications : [],
    messages: Array.isArray(data.messages) ? data.messages : [],
    bossCallSlots: Array.isArray(data.bossCallSlots) ? data.bossCallSlots : [],
    biweeklyConfig: data.biweeklyConfig && typeof data.biweeklyConfig === "object" ? data.biweeklyConfig : DEFAULT_SHARED.biweeklyConfig
  };
  const players = [...(data.players || []), ...(data.completedPlayers || [])];
  const tasks = players.filter((p) => p?.id).map((p) => savePlayerOverlay(env, p.id, sanitizePlayerOverlay(p)));
  await Promise.all([saveShared(env, shared), ...tasks]);
  return json({ success: true });
}

async function teamOpportunitiesSync(request, env) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);

  const body = await readJson(request);
  const hasOpportunities = Array.isArray(body.opportunities);
  const hasApplications = Array.isArray(body.applications);
  if (!hasOpportunities && !hasApplications) {
    return json({ success: false, error: "No opportunity changes were supplied." }, 400);
  }
  if ((hasOpportunities && body.opportunities.length > 1000) || (hasApplications && body.applications.length > 5000)) {
    return json({ success: false, error: "Opportunity data is too large to save." }, 413);
  }

  const shared = await loadShared(env);
  if (hasOpportunities) shared.opportunities = body.opportunities;
  if (hasApplications) shared.applications = body.applications;
  await saveShared(env, shared);
  return json({ success: true });
}

async function requirePaymentsTeamIdentity(request, env) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return { response: json({ success: false, error: identity.error }, 401) };
  if (!isAllowedTeamIdentity(identity, env)) return { response: json({ success: false, error: "Not allowed." }, 403) };
  return { identity };
}

function emptyPaymentsLedger() {
  return { entries: {}, manualContacts: {}, excludedContactIds: {}, onboardingContactIds: {} };
}

async function loadPaymentsLedger(env) {
  const value = await env.PORTAL_KV.get(PAYMENTS_LEDGER_KEY, "json");
  if (!value || typeof value !== "object") return emptyPaymentsLedger();
  const rawEntries = value.entries && typeof value.entries === "object" ? value.entries : {};
  const entries = Object.fromEntries(Object.entries(rawEntries).map(([id, entry]) => [id, {
    ...(entry && typeof entry === "object" ? entry : {}),
    id: String(entry?.id || id),
    window: normalizePaymentWindow(entry?.window) || "single"
  }]));
  return {
    entries,
    manualContacts: value.manualContacts && typeof value.manualContacts === "object" ? value.manualContacts : {},
    excludedContactIds: value.excludedContactIds && typeof value.excludedContactIds === "object" ? value.excludedContactIds : {},
    onboardingContactIds: value.onboardingContactIds && typeof value.onboardingContactIds === "object" ? value.onboardingContactIds : {}
  };
}

async function savePaymentsLedger(env, ledger) {
  await env.PORTAL_KV.put(PAYMENTS_LEDGER_KEY, JSON.stringify({
    entries: ledger.entries && typeof ledger.entries === "object" ? ledger.entries : {},
    manualContacts: ledger.manualContacts && typeof ledger.manualContacts === "object" ? ledger.manualContacts : {},
    excludedContactIds: ledger.excludedContactIds && typeof ledger.excludedContactIds === "object" ? ledger.excludedContactIds : {},
    onboardingContactIds: ledger.onboardingContactIds && typeof ledger.onboardingContactIds === "object" ? ledger.onboardingContactIds : {}
  }));
}

function proPathwayPaymentContactIds(ledger) {
  return Object.values(ledger?.entries || {})
    .filter((entry) => normalizePaymentProgram(entry?.program) === "pro_pathway")
    .map((entry) => String(entry?.id || "").trim())
    .filter((id) => /^[A-Za-z0-9_-]{1,120}$/.test(id) && !ledger?.excludedContactIds?.[id]);
}

async function includeManualOnboardingContacts(env, contacts) {
  const base = Array.isArray(contacts) ? contacts : [];
  const byId = new Map(base.filter((contact) => contact?.id).map((contact) => [String(contact.id), contact]));
  const ledger = await loadPaymentsLedger(env);
  const ids = [...new Set([
    ...Object.keys(ledger.onboardingContactIds || {}),
    ...proPathwayPaymentContactIds(ledger)
  ])].filter((id) => /^[A-Za-z0-9_-]{1,120}$/.test(id) && !ledger.excludedContactIds?.[id]);

  const missingIds = ids.filter((id) => !byId.has(id));
  if (missingIds.length) {
    const manualContacts = await Promise.all(missingIds.map(async (id) => {
      try { return await getContact(env, id); } catch { return null; }
    }));
    manualContacts.forEach((contact) => {
      if (!contact?.id) return;
      byId.set(String(contact.id), contact);
    });
  }

  return [...byId.values()];
}

async function isManualOnboardingContact(env, contactId) {
  const ledger = await loadPaymentsLedger(env);
  const id = String(contactId);
  if (ledger.excludedContactIds?.[id]) return false;
  return Boolean(ledger.onboardingContactIds?.[id] || proPathwayPaymentContactIds(ledger).includes(id));
}

function normalizePaymentAmount(value) {
  const raw = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!raw) return "";
  if (raw.length > 40) return null;

  const currency = String.raw`(?:[A-Za-z]{2,5}|US\$|CA\$|AU\$|NZ\$|HK\$|S\$|[$€£¥₱₹₩₫฿₽₺₴₦₪])`;
  const amount = String.raw`(?:\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;
  const match = new RegExp(`^(?:(${currency})\\s*)?(${amount})(?:\\s*(${currency}))?$`).exec(raw);
  if (!match || (match[1] && match[3])) return null;
  return raw;
}

function zeroPaymentAmountPreservingCurrency(value) {
  const raw = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!raw) return "0";
  const prefix = raw.match(/^([A-Za-z]{2,5}|US\$|CA\$|AU\$|NZ\$|HK\$|S\$|[$€£¥₱₹₩₫฿₽₺₴₦₪])\s*/);
  if (prefix) return `${prefix[1]} 0`;
  const suffix = raw.match(/\s*([A-Za-z]{2,5}|US\$|CA\$|AU\$|NZ\$|HK\$|S\$|[$€£¥₱₹₩₫฿₽₺₴₦₪])$/);
  if (suffix) return `0 ${suffix[1]}`;
  return "0";
}

function normalizePaymentFollowUpDate(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return raw;
}

function normalizePaymentNote(value) {
  const raw = String(value ?? "").trim();
  if (raw.length > 700) return null;
  return raw;
}

function normalizePaymentProgram(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return "";
  if (raw === "pro_pathway" || raw === "pro-pathway" || raw === "pro pathway") return "pro_pathway";
  if (raw === "vhs") return "vhs";
  return null;
}

function normalizePaymentWindow(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw || raw === "single") return "single";
  if (raw === "double") return "double";
  return null;
}

function paymentProgramTag(program) {
  if (program === "pro_pathway") return "pro_pathway";
  if (program === "vhs") return "vh_payment_success";
  return "";
}

const PAYMENTS_MANUAL_ADD_WINDOW_MS = 48 * 60 * 60 * 1000;
const PAYMENTS_FULLY_PAID_UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;

function isShortlistCompletedContact(contact) {
  return hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"]);
}

function recentManualPaymentAddedAt(entry, contactSnapshot = null, nowMs = Date.now()) {
  // `entry.addedAt` is a compatibility fallback only for legacy records that
  // were already present in manualContacts before manualAddedAt was introduced.
  const raw = String(entry?.manualAddedAt || contactSnapshot?.manualAddedAt || (contactSnapshot ? entry?.addedAt : "") || "").trim();
  if (!raw) return "";
  const addedMs = Date.parse(raw);
  if (!Number.isFinite(addedMs)) return "";
  if (addedMs > nowMs + 5 * 60 * 1000) return "";
  return nowMs - addedMs < PAYMENTS_MANUAL_ADD_WINDOW_MS ? new Date(addedMs).toISOString() : "";
}

function paymentContactSnapshot(contact, defs = null) {
  return {
    id: String(contact?.id || ""),
    name: contactDisplayName(contact),
    email: normalizeEmail(contact?.email),
    phone: String(contact?.phone || ""),
    contactType: String(contact?.type ?? contact?.contactType ?? ""),
    paymentStatus: defs ? stringValue(customValue(contact, defs.paymentStatus)) : "",
    shortlistComplete: isShortlistCompletedContact(contact)
  };
}

async function teamPaymentsGet(request, env) {
  const auth = await requirePaymentsTeamIdentity(request, env);
  if (auth.response) return auth.response;
  assertCoreConfig(env);

  const [ledger, portalContacts, defs] = await Promise.all([
    loadPaymentsLedger(env),
    listPlayerContacts(env),
    getFieldDefinitions(env)
  ]);
  const shortlistCompletedContactIds = new Set(
    portalContacts.filter(isShortlistCompletedContact).map((contact) => String(contact.id))
  );

  // Only explicit manual additions from the last 48 hours are returned as
  // manual Payments contacts. Onboarding players are supplied by bootstrap on
  // the client, so older manual additions disappear without deleting history.
  const nowMs = Date.now();
  const portalContactsById = new Map(
    portalContacts.filter((contact) => contact?.id).map((contact) => [String(contact.id), contact])
  );
  const recentManualIds = Object.keys(ledger.manualContacts || {}).filter((id) =>
    Boolean(recentManualPaymentAddedAt(ledger.entries?.[id], ledger.manualContacts?.[id], nowMs))
  );
  const refreshedManualContacts = {};
  const manualContacts = await Promise.all(recentManualIds.map(async (id) => {
    // Always verify recent manual additions against the full GHL contact.
    // Contact search/list summaries can omit newly-added workflow tags.
    try {
      return await getContact(env, id);
    } catch {
      return portalContactsById.get(id) || null;
    }
  }));
  manualContacts.forEach((contact) => {
    if (!contact?.id) return;
    const id = String(contact.id);
    if (isShortlistCompletedContact(contact)) {
      shortlistCompletedContactIds.add(id);
      return;
    }
    const manualAddedAt = recentManualPaymentAddedAt(ledger.entries?.[id], ledger.manualContacts?.[id], nowMs);
    if (!manualAddedAt) return;
    refreshedManualContacts[id] = {
      ...paymentContactSnapshot(contact, defs),
      manualAddedAt
    };
  });

  return json({
    success: true,
    entries: Object.values(ledger.entries),
    manualContacts: Object.values(refreshedManualContacts),
    excludedContactIds: Object.keys(ledger.excludedContactIds || {}),
    shortlistCompletedContactIds: [...shortlistCompletedContactIds]
  });
}

async function teamPaymentsVerifyOnboarding(request, env) {
  const auth = await requirePaymentsTeamIdentity(request, env);
  if (auth.response) return auth.response;
  assertCoreConfig(env);

  const body = await readJson(request);
  const rawIds = Array.isArray(body.contactIds) ? body.contactIds : [];
  const contactIds = [...new Set(rawIds.map((value) => String(value || "").trim()).filter((id) => /^[A-Za-z0-9_-]{1,120}$/.test(id)))];
  if (!contactIds.length) return json({ success: true, contacts: [] });
  if (contactIds.length > 20) return json({ success: false, error: "A maximum of 20 players can be verified at once." }, 400);

  const ledger = await loadPaymentsLedger(env);
  const proPathwayIds = new Set(proPathwayPaymentContactIds(ledger));
  const contacts = await Promise.all(contactIds.map(async (contactId) => {
    try {
      const contact = await getContact(env, contactId);
      if (!contact) return { id: contactId, onboarding: false, shortlistComplete: false, found: false };
      const playerContact = isPlayerContact(contact, null, env);
      const ledgerOnboarding = !ledger.excludedContactIds?.[contactId] &&
        Boolean(ledger.onboardingContactIds?.[contactId] || proPathwayIds.has(contactId));
      const shortlistComplete = isShortlistCompletedContact(contact);
      return {
        id: contactId,
        onboarding: (playerContact || ledgerOnboarding) && !shortlistComplete,
        shortlistComplete,
        found: true
      };
    } catch {
      // Fail closed: an unverified contact must not be shown as Onboarding.
      return { id: contactId, onboarding: false, shortlistComplete: false, found: false };
    }
  }));

  return json({ success: true, contacts });
}

async function teamPaymentsSearch(request, env, url) {
  const auth = await requirePaymentsTeamIdentity(request, env);
  if (auth.response) return auth.response;
  assertCoreConfig(env);

  const query = String(url.searchParams.get("q") || "").trim();
  if (query.length < 3) return json({ success: true, contacts: [] });
  if (query.length > 120) return json({ success: false, error: "Search is too long." }, 400);

  const [result, ledger] = await Promise.all([
    searchContactsPage(env, {
      locationId: env.GHL_LOCATION_ID,
      page: 1,
      pageLimit: 20,
      query
    }),
    loadPaymentsLedger(env)
  ]);

  const nowMs = Date.now();
  const searchContacts = (result.contacts || []).filter((contact) => contact?.id).slice(0, 20);
  const contacts = (await Promise.all(searchContacts.map(async (summary) => {
    try {
      const contact = await getContact(env, String(summary.id));
      if (!contact || isShortlistCompletedContact(contact)) return null;
      return {
        ...paymentContactSnapshot(contact),
        alreadyAdded: Boolean(recentManualPaymentAddedAt(ledger.entries?.[contact.id], ledger.manualContacts?.[contact.id], nowMs))
      };
    } catch {
      // Do not offer an unverified contact for manual addition.
      return null;
    }
  }))).filter(Boolean);

  return json({ success: true, contacts });
}

async function teamPaymentsAdd(request, env) {
  const auth = await requirePaymentsTeamIdentity(request, env);
  if (auth.response) return auth.response;
  assertCoreConfig(env);

  const body = await readJson(request);
  const contactId = String(body.contactId || "").trim();
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(contactId)) return json({ success: false, error: "Invalid contact ID." }, 400);

  const [contact, defs, ledger] = await Promise.all([
    getContact(env, contactId),
    getFieldDefinitions(env),
    loadPaymentsLedger(env)
  ]);
  if (!contact) return json({ success: false, error: "GHL contact was not found." }, 404);
  if (isShortlistCompletedContact(contact)) {
    return json({ success: false, error: "Players tagged Shortlist_complete or Shortlist_completed are removed from Payments." }, 409);
  }

  const snapshot = paymentContactSnapshot(contact, defs);
  const now = new Date().toISOString();
  const existingEntry = ledger.entries[contactId] || {};
  ledger.entries[contactId] = {
    id: contactId,
    paid: String(existingEntry.paid || ""),
    remaining: String(existingEntry.remaining || ""),
    notes: String(existingEntry.notes || ""),
    program: String(existingEntry.program || ""),
    window: normalizePaymentWindow(existingEntry.window) || "single",
    followUpDate: String(existingEntry.followUpDate || ""),
    addedAt: existingEntry.addedAt || now,
    manualAddedAt: now,
    updatedAt: now
  };

  // Track every explicit Add Player action. The Payments-only snapshot can age
  // out after 48 hours, but onboardingContactIds keeps the player in the
  // Player Portal across Onboarding/Active/Paused/Completed until they are
  // explicitly removed from Payments.
  ledger.manualContacts[contactId] = { ...snapshot, manualAddedAt: now };
  ledger.onboardingContactIds[contactId] = now;
  delete ledger.excludedContactIds[contactId];

  await Promise.all([
    savePaymentsLedger(env, ledger),
    env.PORTAL_KV.delete(ACTIVE_PLAYERS_CACHE_KEY),
    env.PORTAL_KV.delete(ACTIVE_PLAYERS_SYNC_KEY)
  ]);
  const addedTexts = teamNotificationText(auth.identity, env, `added ${snapshot.name || "Player"} to Payments and Player Portal > Onboarding.`);
  await emitTeamNotification(env, auth.identity, {
    ...addedTexts,
    type: "payments-added",
    targetId: contactId,
    targetName: snapshot.name || "Player",
    href: "/team/payments.html"
  });
  return json({ success: true, contact: snapshot, entry: ledger.entries[contactId], addedToOnboarding: true });
}

async function teamPaymentsPatch(request, env, contactId) {
  const auth = await requirePaymentsTeamIdentity(request, env);
  if (auth.response) return auth.response;
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(contactId)) return json({ success: false, error: "Invalid contact ID." }, 400);

  const body = await readJson(request);
  const ledger = await loadPaymentsLedger(env);
  const existing = ledger.entries[contactId] || {
    id: contactId,
    paid: "",
    remaining: "",
    notes: "",
    program: "",
    window: "single",
    followUpDate: "",
    addedAt: new Date().toISOString()
  };
  const next = { ...existing, id: contactId };

  for (const field of ["paid", "remaining"]) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const amount = normalizePaymentAmount(body[field]);
    if (amount === null) return json({ success: false, error: `${field === "paid" ? "Paid" : "Remaining"} must be an amount with an optional currency, for example USD 500 or ₱25,000.` }, 400);
    next[field] = amount;
  }
  if (Object.prototype.hasOwnProperty.call(body, "notes")) {
    const notes = normalizePaymentNote(body.notes);
    if (notes === null) return json({ success: false, error: "Notes must be 700 characters or fewer." }, 400);
    next.notes = notes;
  }
  let programChanged = false;
  if (Object.prototype.hasOwnProperty.call(body, "program")) {
    const program = normalizePaymentProgram(body.program);
    if (program === null) return json({ success: false, error: "Program must be Pro-Pathway or VHS." }, 400);
    next.program = program;
    programChanged = true;
  }
  let windowChanged = false;
  if (Object.prototype.hasOwnProperty.call(body, "window")) {
    const playerWindow = normalizePaymentWindow(body.window);
    if (playerWindow === null) return json({ success: false, error: "Window must be Single or Double." }, 400);
    next.window = playerWindow;
    windowChanged = true;
  }
  if (Object.prototype.hasOwnProperty.call(body, "followUpDate")) {
    const followUpDate = normalizePaymentFollowUpDate(body.followUpDate);
    if (followUpDate === null) return json({ success: false, error: "Follow-up reminder must be a valid date." }, 400);
    next.followUpDate = followUpDate;
  }


  next.updatedAt = new Date().toISOString();
  ledger.entries[contactId] = next;

  // Payments is the source of truth for programme selection. Any player marked
  // Pro-Pathway must be available in Player Portal > Onboarding, even when the
  // GHL contact is not part of the normal Customer contact search.
  let addedToOnboarding = false;
  if (programChanged && next.program === "pro_pathway") {
    addedToOnboarding = !ledger.onboardingContactIds?.[contactId] || Boolean(ledger.excludedContactIds?.[contactId]);
    ledger.onboardingContactIds[contactId] = next.updatedAt;
    delete ledger.excludedContactIds[contactId];
  }

  if (windowChanged || addedToOnboarding) {
    const overlay = windowChanged ? await loadPlayerOverlay(env, contactId) : null;
    const tasks = [
      savePaymentsLedger(env, ledger),
      env.PORTAL_KV.delete(ACTIVE_PLAYERS_CACHE_KEY),
      env.PORTAL_KV.delete(ACTIVE_PLAYERS_SYNC_KEY)
    ];
    if (windowChanged) tasks.push(savePlayerOverlay(env, contactId, { ...overlay, window: next.window }));
    await Promise.all(tasks);
  } else {
    await savePaymentsLedger(env, ledger);
  }
  return json({ success: true, entry: next, addedToOnboarding });
}

async function teamPaymentsRemove(request, env, contactId) {
  const auth = await requirePaymentsTeamIdentity(request, env);
  if (auth.response) return auth.response;
  assertCoreConfig(env);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(contactId)) return json({ success: false, error: "Invalid contact ID." }, 400);

  const [contact, defs, ledger] = await Promise.all([
    getContact(env, contactId),
    getFieldDefinitions(env),
    loadPaymentsLedger(env)
  ]);
  if (!contact) return json({ success: false, error: "GHL contact was not found." }, 404);

  // Removing a player only hides them from the Payments ledger. Their GHL and
  // Player Portal payment status is intentionally left untouched, including
  // players already marked as fully paid.
  const portalPlayer = isPlayerContact(contact, defs, env);
  delete ledger.entries[contactId];
  delete ledger.manualContacts[contactId];
  delete ledger.onboardingContactIds[contactId];
  if (portalPlayer) ledger.excludedContactIds[contactId] = true;
  else delete ledger.excludedContactIds[contactId];
  await Promise.all([
    savePaymentsLedger(env, ledger),
    env.PORTAL_KV.delete(ACTIVE_PLAYERS_CACHE_KEY),
    env.PORTAL_KV.delete(ACTIVE_PLAYERS_SYNC_KEY)
  ]);

  const removedName = contactDisplayName(contact) || "Player";
  const removedTexts = teamNotificationText(auth.identity, env, `removed ${removedName} from Payments.`);
  await emitTeamNotification(env, auth.identity, {
    ...removedTexts,
    type: "payments-removed",
    targetId: contactId,
    targetName: removedName,
    href: "/team/payments.html"
  });

  return json({ success: true, excluded: portalPlayer });
}

async function teamPaymentsMarkFullyPaid(request, env, contactId) {
  const auth = await requirePaymentsTeamIdentity(request, env);
  if (auth.response) return auth.response;
  assertCoreConfig(env);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(contactId)) return json({ success: false, error: "Invalid contact ID." }, 400);

  const body = await readJson(request);
  const [contact, defs, ledger, overlay] = await Promise.all([
    getContact(env, contactId),
    getFieldDefinitions(env),
    loadPaymentsLedger(env),
    loadPlayerOverlay(env, contactId)
  ]);
  if (!contact) return json({ success: false, error: "GHL contact was not found." }, 404);

  const existing = ledger.entries[contactId] || { id: contactId, paid: "", remaining: "", notes: "", program: "", window: "single", followUpDate: "", addedAt: new Date().toISOString() };
  const requestedProgram = Object.prototype.hasOwnProperty.call(body, "program") ? body.program : existing.program;
  const program = normalizePaymentProgram(requestedProgram);
  if (!program) {
    return json({ success: false, error: "Program needs to be selected before marking the player as fully paid." }, 400);
  }
  const programTag = paymentProgramTag(program);

  const paymentDef = primaryFieldDef(defs.paymentStatus);
  if (!paymentDef?.id) return json({ success: false, error: "The GHL Payment Status custom field is not configured." }, 500);

  const programTagAlreadyPresent = hasContactTag(contact, programTag);
  if (!programTagAlreadyPresent) {
    try {
      await updateContactTags(env, contactId, "POST", [programTag]);
    } catch (error) {
      console.error(JSON.stringify({ event: "ghl_payment_program_tag_failed", contactId, program, programTag, message: error?.message }));
      return json({ success: false, error: "Unable to add the selected program tag in GHL." }, 502);
    }
  }

  const previousPaymentStatus = stringValue(customValue(contact, defs.paymentStatus));
  const previousRemaining = String(existing.remaining || "");
  const paymentStatus = "Fully paid";
  const response = await fetch(`${GHL_BASE}/contacts/${encodeURIComponent(contactId)}`, {
    method: "PUT",
    headers: ghlHeaders(env),
    body: JSON.stringify({ customFields: [{ id: paymentDef.id, value: paymentStatus }] })
  });
  if (!response.ok) {
    if (!programTagAlreadyPresent) {
      try { await updateContactTags(env, contactId, "DELETE", [programTag]); } catch {}
    }
    const details = (await response.text()).slice(0, 500);
    console.error(JSON.stringify({ event: "ghl_payment_status_update_failed", contactId, status: response.status, details }));
    return json({ success: false, error: "Unable to mark this player as fully paid in GHL." }, 502);
  }

  await savePlayerOverlay(env, contactId, { ...overlay, paymentStatus });

  const now = new Date().toISOString();
  ledger.entries[contactId] = {
    ...existing,
    id: contactId,
    program,
    remaining: zeroPaymentAmountPreservingCurrency(existing.remaining || existing.paid),
    fullyPaidAt: now,
    previousPaymentStatus,
    previousRemaining,
    updatedAt: now
  };
  if (ledger.manualContacts[contactId]) {
    ledger.manualContacts[contactId] = { ...ledger.manualContacts[contactId], paymentStatus };
  }
  if (program === "pro_pathway") {
    ledger.onboardingContactIds[contactId] = now;
    delete ledger.excludedContactIds[contactId];
  }
  await Promise.all([
    savePaymentsLedger(env, ledger),
    ...(program === "pro_pathway" ? [
      env.PORTAL_KV.delete(ACTIVE_PLAYERS_CACHE_KEY),
      env.PORTAL_KV.delete(ACTIVE_PLAYERS_SYNC_KEY)
    ] : [])
  ]);

  try {
    const refreshedContact = (await getContact(env, contactId)) || contact;
    const refreshedPlayer = await contactToPlayer(env, refreshedContact, defs);
    await evaluateMessageAutomationsForContact(env, refreshedContact, defs, refreshedPlayer);
  } catch (error) {
    console.error(JSON.stringify({ event: "chat_automation_after_payment_update_failed", contactId, message: error?.message }));
  }

  const playerName = contactDisplayName(contact) || "Player";
  const paidTexts = teamNotificationText(
    auth.identity,
    env,
    `marked ${playerName} as fully paid under Payments. This player will be under Onboarding and marked as fully paid.`
  );
  await emitTeamNotification(env, auth.identity, {
    ...paidTexts,
    type: "payment-fully-paid",
    targetId: contactId,
    targetName: playerName,
    href: "/team/payments.html"
  });

  return json({ success: true, paymentStatus, program, programTag, entry: ledger.entries[contactId] });
}

async function teamPaymentsUndoFullyPaid(request, env, contactId) {
  const auth = await requirePaymentsTeamIdentity(request, env);
  if (auth.response) return auth.response;
  assertCoreConfig(env);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(contactId)) return json({ success: false, error: "Invalid contact ID." }, 400);

  const [contact, defs, ledger, overlay] = await Promise.all([
    getContact(env, contactId),
    getFieldDefinitions(env),
    loadPaymentsLedger(env),
    loadPlayerOverlay(env, contactId)
  ]);
  if (!contact) return json({ success: false, error: "GHL contact was not found." }, 404);

  const entry = ledger.entries[contactId];
  const fullyPaidAtMs = Date.parse(String(entry?.fullyPaidAt || ""));
  if (!entry || !Number.isFinite(fullyPaidAtMs)) {
    return json({ success: false, error: "This payment does not have an active undo window." }, 409);
  }
  if (Date.now() - fullyPaidAtMs >= PAYMENTS_FULLY_PAID_UNDO_WINDOW_MS) {
    return json({ success: false, error: "The 24-hour undo window has expired." }, 409);
  }

  const paymentDef = primaryFieldDef(defs.paymentStatus);
  if (!paymentDef?.id) return json({ success: false, error: "The GHL Payment Status custom field is not configured." }, 500);

  const previousPaymentStatus = String(entry.previousPaymentStatus || "").trim();
  const restoredDisplayStatus = previousPaymentStatus || "Not recorded";
  const response = await fetch(`${GHL_BASE}/contacts/${encodeURIComponent(contactId)}`, {
    method: "PUT",
    headers: ghlHeaders(env),
    body: JSON.stringify({ customFields: [{ id: paymentDef.id, value: previousPaymentStatus }] })
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    console.error(JSON.stringify({ event: "ghl_payment_status_undo_failed", contactId, status: response.status, details }));
    return json({ success: false, error: "Unable to restore this player's previous payment status in GHL." }, 502);
  }

  await savePlayerOverlay(env, contactId, { ...overlay, paymentStatus: restoredDisplayStatus });

  const now = new Date().toISOString();
  const nextEntry = {
    ...entry,
    remaining: String(entry.previousRemaining ?? entry.remaining ?? ""),
    updatedAt: now
  };
  delete nextEntry.fullyPaidAt;
  delete nextEntry.previousPaymentStatus;
  delete nextEntry.previousRemaining;
  ledger.entries[contactId] = nextEntry;

  if (ledger.manualContacts[contactId]) {
    ledger.manualContacts[contactId] = { ...ledger.manualContacts[contactId], paymentStatus: restoredDisplayStatus };
  }

  await Promise.all([
    savePaymentsLedger(env, ledger),
    env.PORTAL_KV.delete(ACTIVE_PLAYERS_CACHE_KEY),
    env.PORTAL_KV.delete(ACTIVE_PLAYERS_SYNC_KEY)
  ]);

  const playerName = contactDisplayName(contact) || "Player";
  const undoTexts = teamNotificationText(
    auth.identity,
    env,
    `reversed the fully paid status for ${playerName} under Payments. The previous payment status was restored.`
  );
  await emitTeamNotification(env, auth.identity, {
    ...undoTexts,
    type: "payment-fully-paid-undone",
    targetId: contactId,
    targetName: playerName,
    href: "/team/payments.html"
  });

  return json({ success: true, paymentStatus: restoredDisplayStatus, entry: nextEntry });
}

function isCompletedPlayerData(player) {
  return Boolean(player?.programCompleted)
    || normalizeStatus(player?.playerStatus).startsWith("completed")
    || normalizeStatus(player?.portalStatus) === "complete";
}

function sanitizePlayerOverlay(player) {
  const blocked = new Set([
    "id", "email", "name", "phone", "contactType",
    "shortlistSubmitted", "shortlistComplete", "programPaused", "programCompleted",
    "cvFormSubmitted", "videoWorkflowTags",
    // These links are maintained in GHL > Additional Info. Do not persist
    // copies in the Cloudflare overlay, otherwise an older blank/stale overlay
    // can hide the current GHL value in Player Portal.
    "cvUrl", "videoUrl", "tmUrl"
  ]);
  const clean = Object.fromEntries(Object.entries(player).filter(([k]) => !blocked.has(k)));
  if (isCompletedPlayerData(player)) delete clean.biweeklyResponses;
  return clean;
}

async function teamPlayerPatch(request, env, contactId) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(contactId)) return json({ success: false, error: "Invalid player ID." }, 400);

  const body = await readJson(request);
  const patch = body.patch && typeof body.patch === "object" ? body.patch : {};
  const current = await loadPlayerOverlay(env, contactId);
  const nextOverlay = { ...current, ...sanitizePlayerOverlay(patch) };
  if (isCompletedPlayerData({ ...current, ...patch })) delete nextOverlay.biweeklyResponses;
  await savePlayerOverlay(env, contactId, nextOverlay);

  const defs = await getFieldDefinitions(env);
  const propertyMap = {
    playerStatus: "programStatus",
    paymentStatus: "paymentStatus",
    paymentNotes: "paymentNotes",
    cvStatus: "cvStatus",
    videoStatus: "videoStatus",
    shortlistStatus: "shortlistStatus",
    partners: "partnerAccess",
    availability: "playerAvailability",
    driveUrl: "googleDriveFolder",
    cvUrl: "cvUrl",
    videoUrl: "videoUrl",
    tmUrl: "tmUrl",
    positions: "playerPosition",
    visa: "visaStatus",
    passportRegion: "passportRegion",
    passportCountry: "passportCountry"
  };
  const customFields = [];
  for (const [prop, defKey] of Object.entries(propertyMap)) {
    if (!Object.prototype.hasOwnProperty.call(patch, prop)) continue;
    const def = primaryFieldDef(defs[defKey]);
    if (!def?.id) continue;
    customFields.push({ id: def.id, value: patch[prop] });
  }
  if (customFields.length) {
    const response = await fetch(`${GHL_BASE}/contacts/${encodeURIComponent(contactId)}`, {
      method: "PUT",
      headers: ghlHeaders(env),
      body: JSON.stringify({ customFields })
    });
    if (!response.ok) {
      const details = (await response.text()).slice(0, 500);
      console.error(JSON.stringify({ event: "ghl_contact_patch_failed", contactId, status: response.status, details }));
      return json({ success: false, error: "Portal data was saved, but the matching GHL fields could not be updated." }, 502);
    }
  }

  if (Object.prototype.hasOwnProperty.call(patch, "videoStatus")) {
    const state = VIDEO_STATUS_TO_WORKFLOW_STATE[normalizeStatus(patch.videoStatus)];
    if (state) {
      try {
        const contact = await getContact(env, contactId);
        if (contact) await applyVideoWorkflowState(env, contact, state);
      } catch (error) {
        console.error(JSON.stringify({ event: "ghl_team_video_workflow_failed", contactId, state, message: error?.message }));
        return json({ success: false, error: "Portal data was saved, but the GHL video workflow tag could not be updated." }, 502);
      }
    }
  }
  let refreshedContactForNotification = null;
  try {
    const refreshedContact = await getContact(env, contactId);
    refreshedContactForNotification = refreshedContact;
    if (refreshedContact) {
      const refreshedPlayer = await contactToPlayer(env, refreshedContact, defs);
      await evaluateMessageAutomationsForContact(env, refreshedContact, defs, refreshedPlayer);
    }
  } catch (error) {
    console.error(JSON.stringify({ event: "chat_automation_after_player_patch_failed", contactId, message: error?.message }));
  }

  const notificationFields = new Set([
    "paymentReceiptStatus", "partners", "cvStatus", "videoStatus", "shortlistStatus",
    "paymentStatus", "playerStatus", "availability", "passportRegion", "passportCountry",
    "visa", "positions", "window"
  ]);
  if (Object.keys(patch).some((key) => notificationFields.has(key))) {
    if (!refreshedContactForNotification) {
      try { refreshedContactForNotification = await getContact(env, contactId); } catch {}
    }
    const playerName = contactDisplayName(refreshedContactForNotification) || "Player";
    const patchTexts = teamNotificationText(identity, env, playerPatchNotificationAction(playerName, patch));
    await emitTeamNotification(env, identity, {
      ...patchTexts,
      type: "player-updated",
      targetId: contactId,
      targetName: playerName,
      href: playerPatchNotificationHref(patch, contactId)
    });
  }
  return json({ success: true });
}

function videoWorkflowTagsFromContact(contact) {
  return VIDEO_WORKFLOW_TAGS.filter((tag) => hasContactTag(contact, tag));
}

async function applyVideoWorkflowState(env, contact, state) {
  const targetTag = VIDEO_WORKFLOW_TARGET_TAG[state];
  if (!targetTag) throw new Error("Invalid video workflow state.");

  const contactId = String(contact?.id || "").trim();
  if (!contactId) throw new Error("Missing GHL contact ID.");

  const removeTags = VIDEO_WORKFLOW_STATE_TAGS.filter((tag) => tag !== targetTag && hasContactTag(contact, tag));
  if (removeTags.length) await updateContactTags(env, contactId, "DELETE", removeTags);

  if (!hasContactTag(contact, targetTag)) await updateContactTags(env, contactId, "POST", [targetTag]);

  const retained = videoWorkflowTagsFromContact(contact).filter((tag) => !removeTags.includes(tag));
  return [...new Set([...retained, targetTag])];
}

async function teamPlayerVideoWorkflowAction(request, env, contactId) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(contactId)) return json({ success: false, error: "Invalid player ID." }, 400);

  const body = await readJson(request);
  const action = String(body.action || "").trim().toLowerCase();
  if (action !== "approve") {
    return json({ success: false, error: "Final Video status is automatic. Only admin approval is allowed here." }, 400);
  }

  const contact = await getContact(env, contactId);
  const managedManualContact = contact ? await isManualOnboardingContact(env, contactId) : false;
  if (!contact || (!isPlayerContact(contact, null, env) && !managedManualContact)) {
    return json({ success: false, error: "Portal onboarding player was not found." }, 404);
  }

  // Final Video is tag-driven. The admin can only approve when the editor has
  // explicitly handed a version to admin review. First-cut approval adds the
  // requested vh_ready_delivery tag; revision approval uses the existing
  // vh_revision_delivery_ready tag. GHL messaging/automation can react to
  // those tags and send the approved link to the player.
  let state = "";
  if (hasContactTag(contact, "vh_revision_review")) state = "revision_delivery_ready";
  else if (hasContactTag(contact, "vh_review")) state = "delivery_ready";
  else {
    return json({ success: false, error: "This video is not currently waiting for admin approval." }, 409);
  }

  try {
    const videoWorkflowTags = await applyVideoWorkflowState(env, contact, state);
    await Promise.all([
      env.PORTAL_KV.delete(ACTIVE_PLAYERS_CACHE_KEY),
      env.PORTAL_KV.delete(ACTIVE_PLAYERS_SYNC_KEY)
    ]);
    const playerName = contactDisplayName(contact) || "Player";
    const videoTexts = teamNotificationText(identity, env, `approved ${playerName}'s video under Video Highlights.`);
    await emitTeamNotification(env, identity, {
      ...videoTexts,
      type: "video-approved",
      targetId: contactId,
      targetName: playerName,
      href: "/team/video-review.html"
    });
    console.log(JSON.stringify({ event: "video_workflow_admin_approved", contactId, state, actor: normalizeEmail(identity.email) }));
    return json({ success: true, state, videoWorkflowTags });
  } catch (error) {
    console.error(JSON.stringify({ event: "video_workflow_admin_approval_failed", contactId, state, message: error?.message }));
    return json({ success: false, error: "Unable to approve this video in GHL." }, 502);
  }
}

function onboardingPaymentCompletionError(value) {
  const normalized = String(value || "").trim().toLowerCase();
  const missingStatuses = new Set(["", "not recorded", "not-recorded", "none", "n/a", "na", "unknown"]);

  if (missingStatuses.has(normalized)) {
    return "Payment status must be updated before completing the onboarding process.";
  }
  if (!normalized.startsWith("full")) {
    return "The player must be fully paid before completing the onboarding process.";
  }
  return "";
}

async function teamPlayerWorkflowAction(request, env, contactId) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(contactId)) return json({ success: false, error: "Invalid player ID." }, 400);

  const body = await readJson(request);
  const action = String(body.action || "").trim().toLowerCase();
  let resumedPlayerStatus = "Active";
  if (!["shortlist-complete", "complete", "pause", "unpause", "renew"].includes(action)) return json({ success: false, error: "Invalid workflow action." }, 400);

  const contact = await getContact(env, contactId);
  const managedManualContact = contact ? await isManualOnboardingContact(env, contactId) : false;
  if (!contact || (!isPlayerContact(contact, null, env) && !managedManualContact)) {
    return json({ success: false, error: "Portal player was not found." }, 404);
  }

  if (action === "shortlist-complete") {
    const [defs, overlay] = await Promise.all([
      getFieldDefinitions(env),
      loadPlayerOverlay(env, contactId)
    ]);
    const paymentStatus = Object.prototype.hasOwnProperty.call(overlay, "paymentStatus")
      ? overlay.paymentStatus
      : customValue(contact, defs.paymentStatus);
    const paymentError = onboardingPaymentCompletionError(paymentStatus);
    if (paymentError) return json({ success: false, error: paymentError }, 409);

    // Standardize new completions on the exact GHL tag used by the portal
    // workflow. Keep reading shortlist_complete as a legacy alias elsewhere.
    if (!hasContactTag(contact, "shortlist_completed")) {
      await updateContactTags(env, contactId, "POST", ["shortlist_completed"]);
    }

  } else {
    if (!hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"])) {
      return json({ success: false, error: "This player must have the shortlist_completed tag first." }, 409);
    }

    if (action === "complete") {
      await updateContactTags(env, contactId, "POST", ["program_completed"]);
      if (hasContactTag(contact, "program_paused")) await updateContactTags(env, contactId, "DELETE", ["program_paused"]);
      const currentOverlay = await loadPlayerOverlay(env, contactId);
      if (Object.prototype.hasOwnProperty.call(currentOverlay, "biweeklyResponses")) {
        const completedOverlay = { ...currentOverlay };
        delete completedOverlay.biweeklyResponses;
        await savePlayerOverlay(env, contactId, completedOverlay);
      }
    } else if (action === "pause") {
      const reason = String(body.reason || "").trim();
      if (!reason) return json({ success: false, error: "A pause reason is required." }, 400);
      if (reason.length > 1000) return json({ success: false, error: "The pause reason is too long." }, 400);
      if (!hasContactTag(contact, "program_paused")) {
        await updateContactTags(env, contactId, "POST", ["program_paused"]);
      }
      const currentOverlay = await loadPlayerOverlay(env, contactId);
      await savePlayerOverlay(env, contactId, {
        ...currentOverlay,
        pauseReason: reason,
        pauseStartedAt: currentOverlay.pauseStartedAt || new Date().toISOString(),
        pausePreviousStatus: currentOverlay.pausePreviousStatus || (currentOverlay.playerStatus === "Extended" ? "Extended" : "Active"),
        playerStatus: "Pause"
      });
    } else if (action === "renew") {
      const completionTags = ["program_complete", "program_completed"].filter((tag) => hasContactTag(contact, tag));
      if (!completionTags.length) return json({ success: false, error: "This player is not completed." }, 409);
      await updateContactTags(env, contactId, "DELETE", completionTags);
    } else {
      if (!hasContactTag(contact, "program_paused")) return json({ success: false, error: "This player is not paused." }, 409);
      await updateContactTags(env, contactId, "DELETE", ["program_paused"]);
      const currentOverlay = await loadPlayerOverlay(env, contactId);
      const resumedAt = new Date().toISOString();
      resumedPlayerStatus = currentOverlay.pausePreviousStatus === "Extended" || currentOverlay.extensionDate ? "Extended" : "Active";
      await savePlayerOverlay(env, contactId, {
        ...currentOverlay,
        playerStatus: resumedPlayerStatus,
        pauseHistory: currentOverlay.pauseStartedAt
          ? [...(Array.isArray(currentOverlay.pauseHistory) ? currentOverlay.pauseHistory : []), {
            startedAt: currentOverlay.pauseStartedAt,
            resumedAt,
            reason: currentOverlay.pauseReason || ""
          }]
          : currentOverlay.pauseHistory || [],
        pauseStartedAt: "",
        pauseReason: "",
        pausePreviousStatus: ""
      });
    }
  }

  await Promise.all([
    env.PORTAL_KV.delete(ACTIVE_PLAYERS_CACHE_KEY),
    env.PORTAL_KV.delete(ACTIVE_PLAYERS_SYNC_KEY)
  ]);

  const playerName = contactDisplayName(contact) || "Player";
  const workflowActionText = {
    "shortlist-complete": `confirmed ${playerName}'s shortlist under Shortlist Review. Their onboarding is now complete.`,
    complete: `marked ${playerName} as completed under Player Portal.`,
    pause: `paused ${playerName} under Player Portal. The player has been removed from partner player lists while paused.`,
    unpause: `unpaused ${playerName} under Player Portal. The player's previous partner visibility has been restored.`,
    renew: `renewed ${playerName} under Player Portal.`
  }[action] || `updated ${playerName} under Player Portal.`;
  const workflowTexts = teamNotificationText(identity, env, workflowActionText);
  await emitTeamNotification(env, identity, {
    ...workflowTexts,
    type: `player-${action}`,
    targetId: contactId,
    targetName: playerName,
    href: action === "shortlist-complete" ? "/team/shortlist-review.html" : "/team/players.html"
  });

  console.log(JSON.stringify({ event: "player_workflow_tag_updated", contactId, action, actor: normalizeEmail(identity.email) }));
  return json({
    success: true,
    action,
    ...(action === "pause" ? { playerStatus: "Pause", pauseReason: String(body.reason || "").trim() } : {}),
    ...(action === "unpause" ? { playerStatus: resumedPlayerStatus } : {})
  });
}

async function updateContactTags(env, contactId, method, tags) {
  const response = await fetch(`${GHL_BASE}/contacts/${encodeURIComponent(contactId)}/tags`, {
    method,
    headers: ghlHeaders(env),
    body: JSON.stringify({ tags })
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    console.error(JSON.stringify({ event: "ghl_contact_tags_failed", contactId, method, tags, status: response.status, details }));
    throw new Error(`GHL tag update failed (${response.status}).`);
  }
}

async function teamFileRoute(request, env, key) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);
  if (!env.PORTAL_FILES) return json({ success: false, error: "R2 file storage is not configured." }, 500);
  if (!validFileKey(key)) return json({ success: false, error: "Invalid file key." }, 400);

  if (request.method === "PUT") {
    const contactId = String(key).split(":")[1] || "";
    const contact = contactId ? await getContact(env, contactId) : null;
    if (contact && hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"])) {
      await env.PORTAL_FILES.delete(key);
      return json({ success: false, error: "This player's shortlist is complete, so the finished CV PDF is no longer stored in the portal." }, 409);
    }
    const type = request.headers.get("Content-Type") || "application/octet-stream";
    const name = decodeURIComponent(request.headers.get("X-FXP-File-Name") || "document.pdf").slice(0, 180);
    const size = Number(request.headers.get("Content-Length") || 0);
    if (size > 20 * 1024 * 1024) return json({ success: false, error: "File is too large." }, 413);
    await env.PORTAL_FILES.put(key, request.body, { httpMetadata: { contentType: type }, customMetadata: { name } });
    return json({ success: true, key, name });
  }
  if (request.method === "GET") return servePortalFile(env, key);
  if (request.method === "DELETE") { await env.PORTAL_FILES.delete(key); return json({ success: true }); }
  return json({ success: false, error: "Method not allowed." }, 405);
}

async function partnerFileRoute(request, env, key) {
  assertCoreConfig(env);
  if (request.method !== "GET") return json({ success: false, error: "Method not allowed." }, 405);

  const identity = await requirePartnerIdentity(request, env);
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!env.PORTAL_FILES) return json({ success: false, error: "R2 file storage is not configured." }, 500);
  if (!validFileKey(key)) return json({ success: false, error: "File not found." }, 404);

  const [prefix, contactId] = String(key).split(":");
  if (!["finished-cv", "own-cv"].includes(prefix) || !contactId) {
    return json({ success: false, error: "File not found." }, 404);
  }

  const contact = await getContact(env, contactId);
  if (!contact) return json({ success: false, error: "File not found." }, 404);
  const defs = await getFieldDefinitions(env);
  const player = await contactToPlayer(env, contact, defs);
  if (!player || isPlayerPausedForPartner(player)) return json({ success: false, error: "File not found." }, 404);

  const shared = await loadShared(env);
  const partnerName = resolvePartnerName(shared, normalizeEmail(identity.email), identity.contact);
  const assigned = Array.isArray(player.partners) && player.partners.some((name) => normalizeStatus(name) === normalizeStatus(partnerName));
  if (!assigned) return json({ success: false, error: "File not found." }, 404);

  return servePortalFile(env, key);
}

async function playerFileRoute(request, env, key) {
  assertCoreConfig(env);
  const auth = await requireEligiblePlayer(request, env);
  if (!auth) return json({ success: false, error: "Login required or player account is no longer eligible." }, 401);
  const { session } = auth;
  if (!env.PORTAL_FILES) return json({ success: false, error: "R2 file storage is not configured." }, 500);
  if (!validFileKey(key) || !key.endsWith(`:${session.sub}`)) return json({ success: false, error: "File not found." }, 404);

  if (request.method === "GET") return servePortalFile(env, key);

  if (request.method === "PUT") {
    const prefix = String(key).split(":")[0];
    if (!["own-cv", "payment-receipt"].includes(prefix)) return json({ success: false, error: "Players cannot replace this file." }, 403);

    const type = String(request.headers.get("Content-Type") || "application/octet-stream").toLowerCase();
    const name = decodeURIComponent(request.headers.get("X-FXP-File-Name") || "document").slice(0, 180);
    const size = Number(request.headers.get("Content-Length") || 0);
    if (size > 15 * 1024 * 1024) return json({ success: false, error: "File is too large. Maximum size is 15 MB." }, 413);

    if (prefix === "own-cv") {
      const looksLikeCv = ["application/pdf", "image/jpeg"].includes(type) || /\.(pdf|jpe?g)$/i.test(name);
      if (!looksLikeCv) return json({ success: false, error: "Your CV must be a PDF or JPG file." }, 415);
    } else {
      const receiptTypeOk = ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(type) || /\.(pdf|jpe?g|png|webp)$/i.test(name);
      if (!receiptTypeOk) return json({ success: false, error: "Receipt proof must be a PDF, JPG, PNG or WebP file." }, 415);
    }

    await env.PORTAL_FILES.put(key, request.body, {
      httpMetadata: { contentType: type },
      customMetadata: { name }
    });
    return json({ success: true, key, name });
  }

  return json({ success: false, error: "Method not allowed." }, 405);
}

async function servePortalFile(env, key) {
  const object = await env.PORTAL_FILES.get(key);
  if (!object) return json({ success: false, error: "File not found." }, 404);
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-FXP-File-Name", encodeURIComponent(object.customMetadata?.name || "document.pdf"));
  if (object.size != null) headers.set("Content-Length", String(object.size));
  return new Response(object.body, { headers });
}

function validFileKey(key) {
  return /^(finished-cv|own-cv|payment-receipt):[A-Za-z0-9_-]{1,120}$/.test(String(key || ""));
}

async function sendOtpEmail(env, contact, code, link) {
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2>Futxperform Portal login</h2><p>Your one-time login code is:</p><p style="font-size:30px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p><p>This code expires in 10 minutes.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 18px;background:#111;color:#fff;text-decoration:none;border-radius:6px">Sign in to Futxperform</a></p><p>If you did not request this login, you can ignore this email.</p></div>`;
  const payload = { type: "Email", contactId: contact.id, subject: "Your Futxperform Portal login code", html, message: `Your Futxperform Portal code is ${code}. It expires in 10 minutes. Login: ${link}`, status: "pending" };
  if (env.OTP_FROM_EMAIL) payload.emailFrom = env.OTP_FROM_EMAIL;
  const r = await fetch(`${GHL_BASE}/conversations/messages`, { method: "POST", headers: ghlHeaders(env), body: JSON.stringify(payload) });
  return { ok: r.ok, status: r.status, details: r.ok ? "" : (await r.text()).slice(0, 500) };
}

async function findContactByEmail(env, email) {
  const r = await fetch(`${GHL_BASE}/contacts/search`, { method: "POST", headers: ghlHeaders(env), body: JSON.stringify({ locationId: env.GHL_LOCATION_ID, pageLimit: 10, filters: [{ field: "email", operator: "eq", value: email }] }) });
  if (!r.ok) throw new Error(`GHL search failed (${r.status}): ${(await r.text()).slice(0, 300)}`);
  const data = await r.json();
  const contacts = Array.isArray(data.contacts) ? data.contacts : Array.isArray(data?.data?.contacts) ? data.data.contacts : [];
  const match = contacts.find((c) => normalizeEmail(c.email) === email) || null;
  return match ? hydrateContactType(env, match) : null;
}

async function listContacts(env) {
  const r = await fetch(`${GHL_BASE}/contacts/search`, {
    method: "POST",
    headers: ghlHeaders(env),
    body: JSON.stringify({
      locationId: env.GHL_LOCATION_ID,
      pageLimit: Number(env.GHL_PAGE_LIMIT || 100)
    })
  });
  if (!r.ok) throw new Error(`GHL contact list failed (${r.status}): ${(await r.text()).slice(0, 300)}`);
  const data = await r.json();
  return extractSearchContacts(data);
}

async function hydrateContactType(env, contact) {
  if (!contact?.id) return contact;
  // GHL search results are summaries and their type/contactType fields can be
  // absent or stale. Eligibility must use the authoritative full contact.
  return (await getContact(env, contact.id)) || contact;
}

async function listPlayerContacts(env) {
  const filterValue = requiredContactTypeFilter(env);
  const pageLimit = Math.min(100, Math.max(1, Number(env.GHL_PAGE_LIMIT || 100)));
  const maxPages = 40;
  const contactsById = new Map();
  let pagesRead = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    const result = await searchContactsPage(env, {
      locationId: env.GHL_LOCATION_ID,
      page,
      pageLimit,
      filters: [{ field: "type", operator: "eq", value: filterValue }]
    });

    const contacts = Array.isArray(result.contacts) ? result.contacts : [];
    for (const contact of contacts) {
      if (contact?.id) contactsById.set(contact.id, contact);
    }
    pagesRead = page;

    if (contacts.length < pageLimit) break;
    if (result.total !== null && page * pageLimit >= result.total) break;
  }

  const defs = await getFieldDefinitions(env);
  const contacts = [...contactsById.values()].filter((contact) => {
    const programStatus = normalizeStatus(customValue(contact, defs.programStatus));
    return hasContactTag(contact, "pro_pathway")
      || isShortlistCompletedContact(contact)
      || hasContactTag(contact, "program_completed")
      || programStatus === "pause";
  });
  console.log(JSON.stringify({
    event: "ghl_player_contact_search",
    contactType: filterValue,
    requiredTags: ["pro_pathway", "shortlist_complete", "shortlist_completed", "program_completed"],
    requiredProgramStatuses: ["Pause"],
    matches: contacts.length,
    pagesRead,
    complete: pagesRead < maxPages
  }));
  return contacts;
}

async function listPartnerContacts(env) {
  const pageLimit = Math.min(100, Math.max(1, Number(env.GHL_PAGE_LIMIT || 100)));
  const contactsById = new Map();
  for (let page = 1; page <= 40; page += 1) {
    const result = await searchContactsPage(env, {
      locationId: env.GHL_LOCATION_ID,
      page,
      pageLimit,
      filters: [{ field: "type", operator: "eq", value: "partner" }]
    });
    const contacts = Array.isArray(result.contacts) ? result.contacts : [];
    for (const contact of contacts) if (contact?.id) contactsById.set(contact.id, contact);
    if (contacts.length < pageLimit) break;
    if (result.total !== null && page * pageLimit >= result.total) break;
  }
  return [...contactsById.values()];
}

function extractSearchContacts(data) {
  return Array.isArray(data?.contacts)
    ? data.contacts
    : Array.isArray(data?.data?.contacts)
    ? data.data.contacts
    : [];
}

function extractSearchTotal(data) {
  const candidates = [data?.total, data?.count, data?.data?.total, data?.data?.count];
  for (const value of candidates) {
    const number = Number(value);
    if (Number.isFinite(number) && number >= 0) return number;
  }
  return null;
}

async function searchContactsPage(env, body) {
  const response = await fetch(`${GHL_BASE}/contacts/search`, {
    method: "POST",
    headers: ghlHeaders(env),
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const details = (await response.text()).slice(0, 500);
    throw new Error(`GHL contact search failed (${response.status}): ${details}`);
  }
  const data = await response.json();
  return {
    contacts: extractSearchContacts(data),
    total: extractSearchTotal(data)
  };
}

async function loadActivePlayerCache(env) {
  const cached = await env.PORTAL_KV.get(ACTIVE_PLAYERS_CACHE_KEY, "json");
  return cached && typeof cached === "object"
    ? cached
    : { contacts: [], updatedAt: null, complete: false };
}

async function saveActivePlayerCache(env, cache) {
  await env.PORTAL_KV.put(ACTIVE_PLAYERS_CACHE_KEY, JSON.stringify(cache));
}

async function refreshActivePlayerCacheBatch(env) {
  const PAGES_PER_RUN = 40;
  const PAGE_LIMIT = 100;

  let state = (await env.PORTAL_KV.get(ACTIVE_PLAYERS_SYNC_KEY, "json")) || {
    nextPage: 1,
    contacts: {}
  };

  if (!state.contacts || typeof state.contacts !== "object") state.contacts = {};

  let page = Number(state.nextPage || 1);
  let finished = false;
  let pagesChecked = 0;

  for (let i = 0; i < PAGES_PER_RUN; i += 1) {
    const result = await searchContactsPage(env, {
      locationId: env.GHL_LOCATION_ID,
      page,
      pageLimit: PAGE_LIMIT,
      filters: [{ field: "type", operator: "eq", value: requiredContactTypeFilter(env) }]
    });

    const contacts = Array.isArray(result.contacts) ? result.contacts : [];

    for (const contact of contacts) {
      if (!contact?.id) continue;
      state.contacts[contact.id] = contact;
    }

    pagesChecked += 1;

    if (contacts.length < PAGE_LIMIT) {
      finished = true;
      break;
    }

    if (result.total !== null && page * PAGE_LIMIT >= result.total) {
      finished = true;
      break;
    }

    page += 1;
  }

  if (finished) {
    const activeContacts = Object.values(state.contacts);
    await saveActivePlayerCache(env, {
      contacts: activeContacts,
      updatedAt: new Date().toISOString(),
      complete: true,
      count: activeContacts.length
    });

    await env.PORTAL_KV.put(
      ACTIVE_PLAYERS_SYNC_KEY,
      JSON.stringify({ nextPage: 1, contacts: {} })
    );

    console.log(JSON.stringify({
      event: "active_player_cache_complete",
      activePlayers: activeContacts.length,
      pagesCheckedThisRun: pagesChecked
    }));
    return;
  }

  state.nextPage = page;
  await env.PORTAL_KV.put(ACTIVE_PLAYERS_SYNC_KEY, JSON.stringify(state));

  console.log(JSON.stringify({
    event: "active_player_cache_progress",
    nextPage: state.nextPage,
    activePlayersFoundSoFar: Object.keys(state.contacts).length,
    pagesCheckedThisRun: pagesChecked
  }));
}

async function getContact(env, id) {
  const r = await fetch(`${GHL_BASE}/contacts/${encodeURIComponent(id)}`, { headers: ghlHeaders(env) });
  if (!r.ok) return null;
  const data = await r.json();
  return data.contact || data;
}

function canonicalEditorName(user) {
  const fullName = stringValue(user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(" "));
  const normalized = normalizeStatus(fullName);
  const editors = [
    ["jon", "Jon T"],
    ["karla", "Karla J"],
    ["linda", "Linda G"],
    ["ardy", "Ardy M"]
  ];
  return editors.find(([firstName]) => normalized === firstName || normalized.startsWith(`${firstName}-`))?.[1] || fullName;
}

async function getContactOwnerName(env, contact, hydrateMissing = false, ownerNames = null) {
  let ownerContact = contact;
  let embeddedOwner = ownerContact?.owner || ownerContact?.assignedUser;
  if (embeddedOwner && typeof embeddedOwner === "object") return canonicalEditorName(embeddedOwner);

  let ownerId = stringValue(ownerContact?.assignedTo || ownerContact?.assigned_to || ownerContact?.ownerId);
  if (!ownerId && hydrateMissing && contact?.id) {
    const contactOwnerCacheKey = `ghl:contact-owner:v1:${contact.id}`;
    const cachedOwnerId = await env.PORTAL_KV.get(contactOwnerCacheKey);
    if (cachedOwnerId === "__unassigned__") return "";
    ownerId = stringValue(cachedOwnerId);
    if (!ownerId) {
      ownerContact = (await getContact(env, contact.id)) || contact;
      embeddedOwner = ownerContact?.owner || ownerContact?.assignedUser;
      if (embeddedOwner && typeof embeddedOwner === "object") return canonicalEditorName(embeddedOwner);
      ownerId = stringValue(ownerContact?.assignedTo || ownerContact?.assigned_to || ownerContact?.ownerId);
      await env.PORTAL_KV.put(contactOwnerCacheKey, ownerId || "__unassigned__", { expirationTtl: 5 * 60 });
    }
  }
  if (!ownerId) return "";
  if (ownerNames?.has(ownerId)) return ownerNames.get(ownerId);
  const lookup = lookupContactOwnerName(env, ownerId);
  if (ownerNames) ownerNames.set(ownerId, lookup);
  return lookup;
}

async function lookupContactOwnerName(env, ownerId) {
  const cacheKey = `ghl:owner-name:v1:${ownerId}`;
  const cached = await env.PORTAL_KV.get(cacheKey);
  if (cached) return cached;

  const response = await fetch(`${GHL_BASE}/users/${encodeURIComponent(ownerId)}`, { headers: ghlHeaders(env) });
  if (!response.ok) {
    console.error(JSON.stringify({ event: "ghl_owner_lookup_failed", ownerId, status: response.status }));
    return "";
  }
  const data = await response.json();
  const name = canonicalEditorName(data?.user || data);
  if (name) await env.PORTAL_KV.put(cacheKey, name, { expirationTtl: 6 * 60 * 60 });
  return name;
}

function splitGhlFieldLabel(value) {
  const text = String(value || "").trim();
  if (!text) return { raw: "", leaf: "" };
  const leaf = text.split(/\s*(?:>|\/|::)\s*/).filter(Boolean).pop() || text;
  return { raw: text.toLowerCase(), leaf: leaf.toLowerCase() };
}

function ghlFieldMatchRank(field, names) {
  const sourceLabels = [
    field?.name,
    String(field?.fieldKey || "").replace(/^contact\./, "").replace(/_/g, " ")
  ].map(splitGhlFieldLabel).filter((label) => label.raw);
  const wanted = names.map(splitGhlFieldLabel);
  const width = Math.max(1, wanted.length);

  // Prefer exact labels before fuzzy normalization. This preserves intentional
  // aliases such as "Passport Region" vs "Passport-Region" while still
  // allowing GHL section-qualified labels such as "Additional Info > CV Link".
  for (let index = 0; index < wanted.length; index += 1) {
    if (sourceLabels.some((label) => label.raw === wanted[index].raw)) return index;
  }
  for (let index = 0; index < wanted.length; index += 1) {
    if (sourceLabels.some((label) => label.leaf === wanted[index].leaf)) return width + index;
  }
  for (let index = 0; index < wanted.length; index += 1) {
    const normalized = normalizeStatus(wanted[index].raw);
    if (sourceLabels.some((label) => normalizeStatus(label.raw) === normalized)) return (width * 2) + index;
  }
  for (let index = 0; index < wanted.length; index += 1) {
    const normalizedLeaf = normalizeStatus(wanted[index].leaf);
    if (sourceLabels.some((label) => normalizeStatus(label.leaf) === normalizedLeaf)) return (width * 3) + index;
  }
  return Number.POSITIVE_INFINITY;
}

async function getFieldDefinitions(env) {
  const cached = await env.PORTAL_KV.get(FIELD_DEFS_CACHE_KEY, "json");
  if (cached) return cached;
  const r = await fetch(`${GHL_BASE}/locations/${encodeURIComponent(env.GHL_LOCATION_ID)}/customFields?model=contact`, { headers: ghlHeaders(env) });
  if (!r.ok) throw new Error(`GHL custom fields failed (${r.status})`);
  const data = await r.json();
  const fields = data.customFields || [];
  const defs = {};
  for (const [key, names] of Object.entries(FIELD_DEFS)) {
    defs[key] = fields
      .map((field) => ({ field, rank: ghlFieldMatchRank(field, names) }))
      .filter((entry) => Number.isFinite(entry.rank))
      .sort((left, right) => left.rank - right.rank)
      .map((entry) => entry.field);
  }
  await env.PORTAL_KV.put(FIELD_DEFS_CACHE_KEY, JSON.stringify(defs), { expirationTtl: 3600 });
  return defs;
}

function requiredContactType(env) {
  return String(env.REQUIRED_CONTACT_TYPE || "Customer").trim() || "Customer";
}

function requiredContactTypeFilter(env) {
  return requiredContactType(env).toLowerCase();
}

function isPlayerContact(contact, _defs, env) {
  const contactType = contact?.type ?? contact?.contactType ?? "";
  return normalizeStatus(contactType) === normalizeStatus(requiredContactType(env));
}

function isPlayerEligible(contact, defs, env) {
  return isPlayerContact(contact, defs, env) && (
    hasContactTag(contact, "pro_pathway") || isShortlistCompletedContact(contact)
  );
}

function isProPathwayContact(contact, defs, env) {
  return isPlayerContact(contact, defs, env) && hasContactTag(contact, "pro_pathway");
}

function isPartnerContact(contact) {
  const contactType = contact?.type ?? contact?.contactType ?? "";
  return normalizeStatus(contactType) === "partner";
}

function portalRoleForContact(contact, defs, env) {
  if (isPlayerEligible(contact, defs, env)) return "player";
  if (isPartnerContact(contact)) return "partner";
  return "";
}

function hasContactTag(contact, tag) {
  const wanted = normalizeStatus(tag);
  const tags = Array.isArray(contact?.tags) ? contact.tags : [];
  return tags.some((item) => normalizeStatus(typeof item === "string" ? item : (item?.name || item?.tag || "")) === wanted);
}

function hasAnyContactTag(contact, tags) {
  return tags.some((tag) => hasContactTag(contact, tag));
}

async function purgeFinishedCvForContact(env, contact, overlay = null) {
  if (!contact?.id || !hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"])) return overlay;
  const current = overlay || await loadPlayerOverlay(env, contact.id);
  if (current.cvPurgedAfterShortlistComplete) return current;

  if (env.PORTAL_FILES) await env.PORTAL_FILES.delete(`finished-cv:${contact.id}`);
  const cleaned = { ...current, cvPurgedAfterShortlistComplete: true };
  for (const key of ["finalCvFileKey", "finalCvFileName", "finalCvFileSize", "finalCvUploadedAt"]) delete cleaned[key];
  await savePlayerOverlay(env, contact.id, cleaned);
  console.log(JSON.stringify({ event: "finished_cv_purged", contactId: contact.id, reason: "shortlist_complete" }));
  return cleaned;
}

async function purgeShortlistCompleteCvs(env) {
  if (!env.PORTAL_KV || !env.GHL_PRIVATE_TOKEN || !env.GHL_LOCATION_ID) return;
  try {
    const contacts = await listContacts(env);
    const tagged = contacts.filter((contact) => hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"]));
    await Promise.all(tagged.map((contact) => purgeFinishedCvForContact(env, contact)));
    console.log(JSON.stringify({ event: "shortlist_cv_purge_complete", checked: contacts.length, tagged: tagged.length }));
  } catch (error) {
    console.error(JSON.stringify({ event: "shortlist_cv_purge_failed", message: error?.message }));
  }
}

async function contactToPlayer(env, contact, defs, { bulk = false, ownerNames = null } = {}) {
  let overlay = await loadPlayerOverlay(env, contact.id);
  if (!bulk) overlay = await purgeFinishedCvForContact(env, contact, overlay);
  const rawCountries = customValue(contact, defs.passportCountry);
  const countries = splitMulti(rawCountries);
  const positions = [...new Set([
    ...splitMulti(customValue(contact, defs.playerPosition)),
    ...splitMulti(customValue(contact, defs.secondaryPosition))
  ])];
  const partners = splitMulti(customValue(contact, defs.partnerAccess));
  const dateOfBirth = stringValue(
    contact.dateOfBirth ||
    contact.date_of_birth ||
    contact.birthDate ||
    contact.dob ||
    customValue(contact, defs.dateOfBirth)
  );
  const currentClub = stringValue(customValue(contact, defs.currentClub));
  const countryPreferences = splitMulti(customValue(contact, defs.countryPreferences));
  const ghlName = contactDisplayName(contact);
  const shortlistSubmitted = hasContactTag(contact, "shortlist_submitted");
  const shortlistComplete = hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"]);
  const cvFormSubmitted = hasContactTag(contact, "vh_cv_form_submitted");
  // The GHL Assigned Editor custom field is authoritative for the portal.
  // Fall back to the GHL contact owner only when that field is empty so older
  // contacts continue to display an editor during migration.
  const assignedEditorRaw = stringValue(customValue(contact, defs.assignedEditor));
  const assignedEditorName = assignedEditorRaw ? canonicalEditorName({ name: assignedEditorRaw }) : "";
  const ownerName = assignedEditorName ? "" : await getContactOwnerName(env, contact, !bulk, ownerNames);
  const videoReviewUrl = stringValue(customValue(contact, defs.videoReviewUrl));
  const completedVideoUrl = stringValue(customValue(contact, defs.completedVideoUrl));
  const videoResourceUrl = stringValue(customValue(contact, defs.videoResourceUrl));
  const revisionReviewUrl = stringValue(customValue(contact, defs.revisionReviewUrl));
  const revisionResourceUrl = stringValue(customValue(contact, defs.revisionResourceUrl));
  const revisionCompletedUrl = stringValue(customValue(contact, defs.revisionCompletedUrl));
  const programStatusValue = stringValue(customValue(contact, defs.programStatus));
  const programPaused = hasContactTag(contact, "program_paused") || normalizeStatus(programStatusValue) === "pause";
  const programCompleted = hasContactTag(contact, "program_completed");
  const completedForStorage = programCompleted;
  if (completedForStorage && Object.prototype.hasOwnProperty.call(overlay, "biweeklyResponses")) {
    const cleanedOverlay = { ...overlay };
    delete cleanedOverlay.biweeklyResponses;
    await savePlayerOverlay(env, contact.id, cleanedOverlay);
    overlay = cleanedOverlay;
  }
  const videoWorkflowTags = videoWorkflowTagsFromContact(contact);
  const player = {
    id: contact.id,
    name: ghlName,
    email: normalizeEmail(contact.email),
    phone: contact.phone || "",
    dateOfBirth,
    currentClub,
    countryPreferences,
    contactType: contact.type || contact.contactType || "customer",
    passportCountries: countries,
    passportCountry: countries.join(", "),
    passportRegion: stringValue(customValue(contact, defs.passportRegion)) || "Not recorded",
    visa: stringValue(customValue(contact, defs.visaStatus)),
    positions,
    cvUrl: stringValue(customValue(contact, defs.cvUrl)),
    cvStatus: stringValue(customValue(contact, defs.cvStatus)) || "Not submitted",
    cvFormSubmitted,
    videoUrl: stringValue(customValue(contact, defs.videoUrl)),
    videoReviewUrl,
    completedVideoUrl,
    videoResourceUrl,
    revisionReviewUrl,
    revisionResourceUrl,
    revisionCompletedUrl,
    sourceVideoUrl: "",
    videoStatus: stringValue(customValue(contact, defs.videoStatus)) || "Not submitted",
    tmUrl: stringValue(customValue(contact, defs.tmUrl)),
    partners,
    availability: stringValue(customValue(contact, defs.playerAvailability)) || "Available",
    paymentStatus: stringValue(customValue(contact, defs.paymentStatus)) || "Not recorded",
    paymentNotes: stringValue(customValue(contact, defs.paymentNotes)),
    paymentDate: "",
    shortlistStatus: stringValue(customValue(contact, defs.shortlistStatus)) || "Not submitted",
    shortlistSubmitted,
    shortlistApproved: normalizeStatus(customValue(contact, defs.shortlistStatus)) === "approved",
    shortlistComplete,
    sixthWeekShortlistTagged: hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"]),
    programPaused,
    programCompleted,
    videoWorkflowTags,
    driveUrl: stringValue(customValue(contact, defs.googleDriveFolder)),
    portalStatus: "active",
    playerStatus: programStatusValue || "Active",
    proPathwayActive: isProPathwayContact(contact, defs, env),
    videoEditorName: assignedEditorName || ownerName || overlay.videoEditorName || "",
    contactAddedAt: stringValue(contact.dateAdded || contact.date_added || contact.createdAt || contact.created_at),
    programStartDate: stringValue(customValue(contact, defs.programStartDate)) || (contact.dateAdded ? String(contact.dateAdded).slice(0, 10) : ""),
    ghlProgramStartDate: stringValue(customValue(contact, defs.programStartDate)),
    ...overlay
  };
  // GHL identity and eligibility fields are authoritative even if an old overlay exists.
  player.id = contact.id; player.name = ghlName; player.email = normalizeEmail(contact.email); player.phone = contact.phone || player.phone;
  player.proPathwayActive = isProPathwayContact(contact, defs, env);
  player.ghlProgramStartDate = stringValue(customValue(contact, defs.programStartDate));
  player.dateOfBirth = dateOfBirth;
  player.currentClub = currentClub;
  player.countryPreferences = countryPreferences;
  player.videoEditorName = assignedEditorName || ownerName || overlay.videoEditorName || "";
  // CV, Video Highlight and Transfermarkt Link live in GHL > Additional Info
  // and are authoritative. Re-apply them after the overlay merge so an older
  // portal sync (including a blank value) cannot hide the live GHL links.
  player.cvUrl = stringValue(customValue(contact, defs.cvUrl));
  player.videoUrl = stringValue(customValue(contact, defs.videoUrl));
  player.tmUrl = stringValue(customValue(contact, defs.tmUrl));
  // Keep the video review links shown in GHL authoritative after the overlay
  // merge for the same reason.
  player.videoReviewUrl = videoReviewUrl;
  player.completedVideoUrl = completedVideoUrl;
  player.videoResourceUrl = videoResourceUrl;
  player.revisionReviewUrl = revisionReviewUrl;
  player.revisionResourceUrl = revisionResourceUrl;
  player.revisionCompletedUrl = revisionCompletedUrl;
  const currentStatus = programStatusValue; if (currentStatus) player.playerStatus = currentStatus;
  const currentCvStatus = stringValue(customValue(contact, defs.cvStatus)); if (currentCvStatus) player.cvStatus = currentCvStatus;
  const currentPassportRegion = stringValue(customValue(contact, defs.passportRegion));
  if (currentPassportRegion) player.passportRegion = currentPassportRegion;
  if (countries.length) {
    player.passportCountries = countries;
    player.passportCountry = countries.join(", ");
  }

  // GHL tags are authoritative workflow signals. Re-apply them after the
  // Cloudflare overlay so an older overlay cannot keep a player in the wrong
  // workflow or show stale video-processing state.
  player.shortlistSubmitted = shortlistSubmitted;
  player.shortlistComplete = shortlistComplete;
  player.sixthWeekShortlistTagged = hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"]);
  player.cvFormSubmitted = cvFormSubmitted;

  // CV form submissions are allowed to arrive through either the GHL workflow
  // tag or the Gmail importer. Keep more advanced review/completion states,
  // but present the initial submission consistently as "Form Filled".
  const cvStatusForDisplay = normalizeStatus(player.cvStatus);
  if ((player.cvFormSubmitted || player.gmailCvUrl || (player.cvSubmittedAt && !player.ownCvFileKey)) && ["", "not-submitted", "not-started", "submitted", "form-filled"].includes(cvStatusForDisplay)) {
    player.cvStatus = "Form Filled";
  }
  if (
    player.ownCvMode === "assessment" &&
    player.ownCvFileKey &&
    normalizeStatus(player.ownCvAssessmentStatus) !== "approved" &&
    ["", "not-submitted", "not-started", "submitted", "form-filled", "for-assessment"].includes(normalizeStatus(player.cvStatus))
  ) {
    player.cvStatus = "For assessment";
  }

  player.programPaused = programPaused;
  player.programCompleted = programCompleted;
  player.videoWorkflowTags = videoWorkflowTags;
  if (programPaused) player.playerStatus = "Pause";
  player.window = normalizePaymentWindow(player.window) || "single";
  return player;
}

function isPlayerPausedForPartner(player) {
  return Boolean(player?.programPaused) || normalizeStatus(player?.playerStatus) === "pause";
}

function contactDisplayName(contact) {
  const directName = [contact?.name, contact?.fullName, contact?.contactName]
    .map((value) => String(value || "").trim())
    .find(Boolean);
  if (directName) return directName;

  const firstName = String(contact?.firstName || contact?.first_name || "").trim();
  const lastName = String(contact?.lastName || contact?.last_name || "").trim();
  const combinedName = `${firstName} ${lastName}`.trim();
  return combinedName || normalizeEmail(contact?.email) || "Player";
}

function customValue(contact, def) {
  if (!def) return "";
  const arr = Array.isArray(contact.customFields) ? contact.customFields : [];
  const candidates = Array.isArray(def) ? def : [def];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const hit = arr.find((x) => x.id === candidate.id || x.fieldKey === candidate.fieldKey || x.key === candidate.fieldKey);
    if (!hit) continue;
    const value = hit.value ?? hit.fieldValue ?? hit.fieldValueString ?? hit.fieldValueArray ?? "";
    if (Array.isArray(value) ? value.length : String(value ?? "").trim()) return value;
  }
  return "";
}

function primaryFieldDef(def) {
  return Array.isArray(def) ? (def.find((item) => item?.id) || null) : def;
}

function scopedPlayerData(shared, player) {
  // Never expose GHL partner assignment names to player browsers. Chat rooms
  // are resolved separately to country-only labels and opaque room tokens.
  const playerSafe = { ...player, partners: [] };
  return {
    partners: [],
    players: [playerSafe],
    completedPlayers: [],
    opportunities: shared.opportunities || [],
    applications: (shared.applications || []).filter((x) => x.playerId === player.id),
    messages: (shared.messages || []).filter((x) => x.playerId === player.id),
    bossCallSlots: (shared.bossCallSlots || []).map((slot) => slot.bookedByPlayerId && slot.bookedByPlayerId !== player.id ? { ...slot, bookedByPlayerId: "reserved" } : slot),
    biweeklyConfig: shared.biweeklyConfig || DEFAULT_SHARED.biweeklyConfig
  };
}

async function loadShared(env) { return (await env.PORTAL_KV.get(DATA_KEY, "json")) || structuredClone(DEFAULT_SHARED); }
async function saveShared(env, data) { await env.PORTAL_KV.put(DATA_KEY, JSON.stringify(data)); }
async function loadPlayerOverlay(env, id) { return (await env.PORTAL_KV.get(`player:${id}:overlay`, "json")) || {}; }
async function savePlayerOverlay(env, id, patch) { await env.PORTAL_KV.put(`player:${id}:overlay`, JSON.stringify(patch)); }

async function requirePlayerSession(request, env) {
  const value = getCookie(request, SESSION_COOKIE);
  if (!value) return null;
  const payload = await verifySession(env, value);
  if (!payload || payload.role !== "player" || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

async function requirePortalSession(request, env, role) {
  const value = getCookie(request, SESSION_COOKIE);
  if (!value) return null;
  const payload = await verifySession(env, value);
  if (!payload || payload.role !== role || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

async function requireEligiblePartner(request, env) {
  const session = await requirePortalSession(request, env, "partner");
  if (!session) return null;
  const contact = await getContact(env, session.sub);
  if (!contact || normalizeEmail(contact.email) !== normalizeEmail(session.email) || !isPartnerContact(contact)) return null;
  return { session, contact };
}

async function requirePartnerIdentity(request, env) {
  const portal = await requireEligiblePartner(request, env);
  if (portal) return { ok: true, email: portal.session.email, contact: portal.contact, source: "ghl" };

  const access = await requireAccessIdentity(request, env, "partner");
  if (!access.ok) return access;
  const email = normalizeEmail(access.email);
  if (!email.endsWith("@futxperform.com")) return { ok: false, error: "Partner account not allowed." };
  return { ...access, source: "access" };
}

async function requireEligiblePlayer(request, env) {
  const session = await requirePlayerSession(request, env);
  if (!session) return null;
  const contact = await getContact(env, session.sub);
  if (!contact || normalizeEmail(contact.email) !== normalizeEmail(session.email)) return null;
  const defs = await getFieldDefinitions(env);
  if (!isPlayerEligible(contact, defs, env)) return null;
  return { session, contact, defs };
}

async function signSession(env, payload) {
  const body = base64url(JSON.stringify(payload));
  const sig = await hmac(env.SESSION_SECRET, body);
  return `${body}.${base64urlBytes(sig)}`;
}

async function verifySession(env, value) {
  const [body, sig] = String(value).split("."); if (!body || !sig) return null;
  const expected = base64urlBytes(await hmac(env.SESSION_SECRET, body));
  if (!timingSafeText(expected, sig)) return null;
  try { return JSON.parse(new TextDecoder().decode(base64urlDecode(body))); } catch { return null; }
}


function configuredStaffDisplayNames(env) {
  const raw = String(env.STAFF_DISPLAY_NAMES || "").trim();
  const names = new Map();
  if (!raw) return names;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [email, name] of Object.entries(parsed)) {
        const key = normalizeEmail(email);
        const value = String(name || "").trim();
        if (key && value) names.set(key, value.slice(0, 80));
      }
      return names;
    }
  } catch {}
  for (const pair of raw.split(/[;,\n]+/)) {
    const [email, ...rest] = pair.split("=");
    const key = normalizeEmail(email);
    const value = rest.join("=").trim();
    if (key && value) names.set(key, value.slice(0, 80));
  }
  return names;
}

function staffDisplayName(identity, env) {
  const email = normalizeEmail(identity?.email);
  const configured = configuredStaffDisplayNames(env).get(email);
  if (configured) return configured;

  const payload = identity?.payload || {};
  const supplied = String(
    payload.name || payload.displayName || payload.display_name || payload.given_name || payload.givenName || ""
  ).trim();
  if (supplied) return supplied.slice(0, 80);

  const local = email.split("@")[0] || "Staff";
  const known = {
    aydeloreabaquitafxp: "Lore",
    aydeloreabaquita: "Lore",
    fxpnicoleholandes: "Nicole",
    jaysonalcaydefxp: "Jayson",
    reynoldfxp: "Reynold",
    futxperform: "FUTXPERFORM"
  };
  if (known[local]) return known[local];

  const words = local
    .replace(/fxp$/i, "")
    .replace(/[._-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "Staff";
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ").slice(0, 80);
}

async function loadTeamNotifications(env) {
  if (!env.PORTAL_KV) return [];
  const value = await env.PORTAL_KV.get(TEAM_NOTIFICATIONS_KEY, "json");
  return Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];
}

async function saveTeamNotifications(env, notifications) {
  if (!env.PORTAL_KV) return;
  const cleaned = (Array.isArray(notifications) ? notifications : [])
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .slice(0, TEAM_NOTIFICATIONS_LIMIT);
  await env.PORTAL_KV.put(TEAM_NOTIFICATIONS_KEY, JSON.stringify(cleaned));
}

function teamNotificationText(identity, env, actionText) {
  const actorName = staffDisplayName(identity, env);
  const action = String(actionText || "updated Player Management.").trim();
  return {
    actorName,
    selfText: `You have ${action}`,
    othersText: `${actorName} has ${action}`
  };
}


function playerPatchNotificationAction(playerName, patch = {}) {
  const name = String(playerName || "Player").trim() || "Player";
  if (Object.prototype.hasOwnProperty.call(patch, "paymentReceiptStatus")) {
    const value = String(patch.paymentReceiptStatus || "").trim();
    if (normalizeStatus(value) === "received") return `marked ${name}'s payment receipt as received under Payments.`;
    return `updated ${name}'s payment receipt status under Payments to ${value || "Not set"}.`;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "partners")) {
    const partners = Array.isArray(patch.partners) ? patch.partners.filter(Boolean) : [];
    return partners.length
      ? `updated ${name}'s partner access under Player Portal to ${partners.join(", ")}.`
      : `removed all partner access from ${name} under Player Portal.`;
  }
  const statusFields = [
    ["cvStatus", "CV status", "CV Review"],
    ["videoStatus", "video status", "Video Highlights"],
    ["shortlistStatus", "shortlist status", "Shortlist Review"],
    ["paymentStatus", "payment status", "Payments"],
    ["playerStatus", "player status", "Player Portal"],
    ["availability", "availability", "Player Portal"]
  ];
  for (const [field, label, area] of statusFields) {
    if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
    const value = Array.isArray(patch[field]) ? patch[field].join(", ") : String(patch[field] ?? "");
    return `updated ${name}'s ${label} under ${area} to ${value || "Not set"}.`;
  }
  const relevant = Object.keys(patch).filter((key) => !["updatedAt", "playerStatusUpdatedAt"].includes(key));
  if (!relevant.length) return "updated Player Management.";
  const labels = relevant.slice(0, 4).map((key) => key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()));
  return `updated ${name} under Player Portal (${labels.join(", ")}).`;
}

function playerPatchNotificationHref(patch = {}, contactId = "") {
  if (Object.prototype.hasOwnProperty.call(patch, "paymentReceiptStatus")
    || Object.prototype.hasOwnProperty.call(patch, "paymentStatus")) return "/team/payments.html";
  if (Object.prototype.hasOwnProperty.call(patch, "cvStatus")) return "/team/cv-review.html";
  if (Object.prototype.hasOwnProperty.call(patch, "videoStatus")) return "/team/video-review.html";
  if (Object.prototype.hasOwnProperty.call(patch, "shortlistStatus")) return "/team/shortlist-review.html";
  const id = String(contactId || "").trim();
  return id ? `/team/player-profile.html?id=${encodeURIComponent(id)}` : "/team/players.html";
}

async function createTeamNotification(env, identity, details = {}) {
  if (!env.PORTAL_KV || !identity?.email) return null;
  const actorEmail = normalizeEmail(identity.email);
  const now = new Date().toISOString();
  const notifications = await loadTeamNotifications(env);
  const entry = {
    id: `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 12)}`,
    createdAt: now,
    actorEmail,
    actorName: String(details.actorName || staffDisplayName(identity, env)).slice(0, 80),
    type: String(details.type || "player-management").slice(0, 80),
    targetId: String(details.targetId || "").slice(0, 120),
    targetName: String(details.targetName || "").slice(0, 180),
    selfText: String(details.selfText || "You have updated Player Management.").slice(0, 700),
    othersText: String(details.othersText || `${staffDisplayName(identity, env)} has updated Player Management.`).slice(0, 700),
    href: String(details.href || "/team/dashboard.html").startsWith("/team/")
      ? String(details.href || "/team/dashboard.html").slice(0, 500)
      : "/team/dashboard.html",
    readBy: [],
    deletedBy: []
  };
  notifications.unshift(entry);
  await saveTeamNotifications(env, notifications);
  return entry;
}

async function emitTeamNotification(env, identity, details = {}) {
  try {
    return await createTeamNotification(env, identity, details);
  } catch (error) {
    console.error(JSON.stringify({ event: "team_notification_write_failed", message: error?.message || String(error) }));
    return null;
  }
}

async function teamNotificationsGet(request, env) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);

  const email = normalizeEmail(identity.email);
  const notifications = (await loadTeamNotifications(env))
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")))
    .filter((item) => {
      const deletedBy = Array.isArray(item.deletedBy) ? item.deletedBy.map(normalizeEmail) : [];
      return !deletedBy.includes(email);
    })
    .slice(0, 60)
    .map((item) => {
      const readBy = Array.isArray(item.readBy) ? item.readBy.map(normalizeEmail) : [];
      const isOwn = normalizeEmail(item.actorEmail) === email;
      return {
        id: item.id,
        createdAt: item.createdAt,
        actorEmail: item.actorEmail,
        actorName: item.actorName,
        type: item.type,
        targetId: item.targetId,
        targetName: item.targetName,
        href: item.href,
        message: isOwn ? item.selfText : item.othersText,
        unread: !readBy.includes(email)
      };
    });

  return json({
    success: true,
    unreadCount: notifications.filter((item) => item.unread).length,
    notifications
  }, 200, { "Cache-Control": "no-store" });
}

async function mutateTeamNotifications(request, env, forcedAction = "") {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  if (!isAllowedTeamIdentity(identity, env)) return json({ success: false, error: "Not allowed." }, 403);

  const body = await readJson(request);
  const action = String(forcedAction || body.action || "read").trim().toLowerCase();
  if (!["read", "unread", "delete"].includes(action)) {
    return json({ success: false, error: "Invalid notification action." }, 400);
  }

  const ids = new Set(Array.isArray(body.ids) ? body.ids.map((id) => String(id)) : []);
  const markAll = body.all === true;
  if (markAll && action !== "read") return json({ success: false, error: "Only Mark all as read is supported." }, 400);
  if (!markAll && !ids.size) return json({ success: false, error: "No notifications selected." }, 400);

  const email = normalizeEmail(identity.email);
  const notifications = await loadTeamNotifications(env);
  let changed = 0;

  for (const item of notifications) {
    if (!markAll && !ids.has(String(item.id))) continue;

    const readBy = new Set(Array.isArray(item.readBy) ? item.readBy.map(normalizeEmail).filter(Boolean) : []);
    const deletedBy = new Set(Array.isArray(item.deletedBy) ? item.deletedBy.map(normalizeEmail).filter(Boolean) : []);

    if (action === "read") {
      if (!readBy.has(email)) {
        readBy.add(email);
        item.readBy = [...readBy];
        changed += 1;
      }
      continue;
    }

    if (action === "unread") {
      if (readBy.delete(email)) {
        item.readBy = [...readBy];
        changed += 1;
      }
      continue;
    }

    if (!deletedBy.has(email)) {
      deletedBy.add(email);
      item.deletedBy = [...deletedBy];
      changed += 1;
    }
  }

  if (changed) await saveTeamNotifications(env, notifications);

  const visible = notifications.filter((item) => {
    const deletedBy = Array.isArray(item.deletedBy) ? item.deletedBy.map(normalizeEmail) : [];
    return !deletedBy.includes(email);
  });
  const unreadCount = visible.filter((item) => {
    const readBy = Array.isArray(item.readBy) ? item.readBy.map(normalizeEmail) : [];
    return !readBy.includes(email);
  }).length;

  return json({ success: true, action, changed, unreadCount });
}

async function teamNotificationsRead(request, env) {
  return mutateTeamNotifications(request, env, "read");
}

async function teamNotificationsState(request, env) {
  return mutateTeamNotifications(request, env);
}

async function requireAccessIdentity(request, env, role) {
  const hubSession = await verifySession(env, getCookie(request, SESSION_COOKIE));
  const now = Math.floor(Date.now() / 1000);
  if (hubSession?.role === role && hubSession?.email && Number(hubSession.exp || 0) > now) {
    return { ok: true, email: hubSession.email, payload: hubSession, source: "hub" };
  }
  const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!jwt) return { ok: false, error: "Cloudflare Access authentication is required for this area." };
  const aud = role === "team" ? env.ACCESS_TEAM_AUD : env.ACCESS_PARTNER_AUD;
  const teamDomain = env.ACCESS_TEAM_DOMAIN;
  if (!configuredValue(aud) || !configuredValue(teamDomain)) return { ok: false, error: "Cloudflare Access verification is not configured." };
  try {
    const payload = await verifyAccessJwt(jwt, teamDomain, aud);
    return payload?.email ? { ok: true, email: payload.email, payload } : { ok: false, error: "Access identity has no email." };
  } catch (e) {
    console.error(JSON.stringify({ event: "access_jwt_invalid", role, message: e.message }));
    return { ok: false, error: "Cloudflare Access session is invalid." };
  }
}

function isAllowedTeamIdentity(identity, env) {
  // The Hub has already authenticated the user and checked their explicit
  // Player Management assignment before issuing this session.
  if (identity?.source === "hub") return true;

  // Direct Cloudflare Access visits keep the existing defense-in-depth list.
  const teamEmails = new Set(String(env.TEAM_EMAILS || "").split(",").map(normalizeEmail).filter(Boolean));
  return teamEmails.size === 0 || teamEmails.has(normalizeEmail(identity?.email));
}

async function verifyAccessJwt(jwt, teamDomain, expectedAud) {
  const parts = jwt.split("."); if (parts.length !== 3) throw new Error("Malformed Access JWT");
  const header = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[1])));
  if (header.alg !== "RS256") throw new Error("Unexpected Access JWT algorithm");
  const origin = teamDomain.startsWith("http") ? teamDomain.replace(/\/$/, "") : `https://${teamDomain.replace(/\/$/, "")}`;
  const certResp = await fetch(`${origin}/cdn-cgi/access/certs`); if (!certResp.ok) throw new Error("Could not fetch Access signing keys");
  const certs = await certResp.json();
  const jwk = (certs.keys || []).find((k) => k.kid === header.kid); if (!jwk) throw new Error("Access signing key not found");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, base64urlDecode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new Error("Bad Access signature");
  const now = Math.floor(Date.now() / 1000);
  if (payload.exp < now || (payload.nbf && payload.nbf > now + 30)) throw new Error("Expired Access token");
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud]; if (!auds.includes(expectedAud)) throw new Error("Wrong Access audience");
  if (payload.iss && payload.iss.replace(/\/$/, "") !== origin) throw new Error("Wrong Access issuer");
  return payload;
}

async function isRateLimited(env, key, limit, ttl) {
  const current = Number(await env.PORTAL_KV.get(key) || 0);
  if (current >= limit) return true;
  await env.PORTAL_KV.put(key, String(current + 1), { expirationTtl: ttl });
  return false;
}

function assertCoreConfig(env) {
  const missing = ["GHL_PRIVATE_TOKEN","GHL_LOCATION_ID","SESSION_SECRET","PORTAL_KV"].filter((k) => !env[k]);
  if (missing.length) throw new Error(`Missing Cloudflare configuration: ${missing.join(", ")}`);
  if (String(env.SESSION_SECRET).length < 32) throw new Error("SESSION_SECRET must be at least 32 characters.");
}
function configuredValue(value) {
  const text = String(value || "").trim();
  return Boolean(text) && !/^(YOUR-|REPLACE_WITH)/i.test(text);
}
function isCrossOriginMutation(request) {
  const origin = request.headers.get("Origin");
  return Boolean(origin) && origin !== new URL(request.url).origin;
}
function ghlHeaders(env, version = "v3") { return { Authorization: `Bearer ${env.GHL_PRIVATE_TOKEN}`, Version: version, Accept: "application/json", "Content-Type": "application/json" }; }
function normalizeEmail(v) { return String(v || "").trim().toLowerCase(); }
function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); }
function truthy(v) { return ["1","true","yes","enabled","active"].includes(normalizeStatus(v)); }
function normalizeStatus(v) { return String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
function stringValue(v) { return Array.isArray(v) ? v.join(", ") : (v == null ? "" : String(v)); }
function splitMulti(v) { if (Array.isArray(v)) return v.map(String).map((x) => x.trim()).filter(Boolean); return String(v || "").split(/[,;|]/).map((x) => x.trim()).filter(Boolean); }
function resolvePartnerName(shared, email, contact = null) { const match = (shared.partners || []).find((p) => normalizeEmail(p.email) === email); if (match?.name) return match.name; const contactName = String(contact?.contactName || contact?.name || `${contact?.firstName || ""} ${contact?.lastName || ""}`).trim(); if (contactName) return contactName; return email.split("@")[0].split(/[._-]+/).filter(Boolean).map((x) => x[0]?.toUpperCase() + x.slice(1)).join(" "); }
function mergeOwned(existing, incoming, owner, field) { const keep = (existing || []).filter((x) => x[field] !== owner); const own = incoming.filter((x) => x[field] === owner); return [...keep, ...own]; }
function pick(obj, keys) { return Object.fromEntries(keys.filter((k) => Object.prototype.hasOwnProperty.call(obj || {}, k)).map((k) => [k, obj[k]])); }
function getCookie(request, name) { const s = request.headers.get("Cookie") || ""; const hit = s.split(";").map((x) => x.trim()).find((x) => x.startsWith(`${name}=`)); return hit ? decodeURIComponent(hit.slice(name.length + 1)) : ""; }
async function readJson(request) { try { return await request.json(); } catch { return {}; } }
function redirect(location) { return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } }); }
function json(data, status = 200, extraHeaders = {}) { return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extraHeaders } }); }
function escapeHtml(v) { return String(v).replace(/[&<>"']/g, (m) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[m])); }
function randomToken(bytes) { const a = crypto.getRandomValues(new Uint8Array(bytes)); return base64urlBytes(a); }
function randomDigits(n) { const a = crypto.getRandomValues(new Uint32Array(n)); return Array.from(a, (x) => String(x % 10)).join(""); }
async function sha256Hex(v) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(v))); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function hashOtp(env, challenge, code) { return sha256Hex(`${env.SESSION_SECRET}:${challenge}:${code}`); }
async function hmac(secret, value) { const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))); }
function timingSafeText(a, b) { const aa = new TextEncoder().encode(String(a)); const bb = new TextEncoder().encode(String(b)); if (aa.length !== bb.length) return false; let d = 0; for (let i = 0; i < aa.length; i++) d |= aa[i] ^ bb[i]; return d === 0; }
function base64url(v) { return base64urlBytes(new TextEncoder().encode(v)); }
function base64urlBytes(bytes) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function base64urlDecode(s) { const padded = String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4); const bin = atob(padded); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); }

/* =========================================================
   REAL-TIME PLAYER <-> PARTNER GROUP CHAT
   One SQLite Durable Object per player + partner assignment.
========================================================= */

const DEFAULT_CHAT_AUTOMATIONS = [
  {
    id: "cv_ready",
    name: "CV ready",
    enabled: false,
    triggerType: "ghl_tag",
    triggerKey: "",
    triggerValue: "cv_ready",
    message: "Hi {{player_name}}, your CV is ready. You can review it in your Futxperform portal."
  },
  {
    id: "profile_complete",
    name: "Profile complete",
    enabled: false,
    triggerType: "ghl_tag",
    triggerKey: "",
    triggerValue: "profile_complete",
    message: "Great news {{player_name}} — your profile is complete."
  }
];

export class ChatRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        sender_role TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        text TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'user',
        automation_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS messages_automation_unique
      ON messages(automation_id) WHERE automation_id IS NOT NULL;
    `);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const actor = {
      role: request.headers.get("X-FXP-Actor-Role") || "",
      id: request.headers.get("X-FXP-Actor-Id") || "",
      name: request.headers.get("X-FXP-Actor-Name") || "",
      partnerCountry: request.headers.get("X-FXP-Partner-Country") || "International",
      roomId: request.headers.get("X-FXP-Room-Id") || "",
      playerName: request.headers.get("X-FXP-Player-Name") || "Player",
      partnerName: request.headers.get("X-FXP-Partner-Name") || ""
    };
    if (!['player', 'partner', 'team'].includes(actor.role) || !actor.id || !actor.name) {
      return new Response("Unauthorized", { status: 401 });
    }

    const [client, server] = Object.values(new WebSocketPair());
    server.serializeAttachment(actor);
    this.ctx.acceptWebSocket(server);

    const messages = this.ctx.storage.sql.exec(
      `SELECT id, sender_role AS senderRole, sender_name AS senderName, sender_id AS senderId,
              text, kind, automation_id AS automationId, created_at AS sentAt
       FROM messages ORDER BY created_at DESC LIMIT 150`
    ).toArray().reverse();
    server.send(JSON.stringify(this.payloadForViewer({ type: "snapshot", messages, presence: this.presence() }, actor)));
    this.broadcast({ type: "presence", presence: this.presence() });

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    const actor = ws.deserializeAttachment();
    if (!actor || !['player', 'partner', 'team'].includes(actor.role)) {
      ws.close(1008, "Invalid session");
      return;
    }

    let event;
    try { event = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)); }
    catch { return; }

    if (event.type === "message") {
      const text = String(event.text || "").trim().slice(0, 4000);
      if (!text) return;
      const message = {
        id: crypto.randomUUID(),
        senderRole: actor.role,
        senderName: actor.name,
        senderId: actor.id,
        text,
        kind: "user",
        automationId: null,
        sentAt: new Date().toISOString()
      };
      this.ctx.storage.sql.exec(
        `INSERT INTO messages (id, sender_role, sender_name, sender_id, text, kind, automation_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
        message.id, message.senderRole, message.senderName, message.senderId,
        message.text, message.kind, message.sentAt
      );
      if (actor.role !== "team" && this.env.CHAT_INBOX && actor.roomId) {
        await this.env.CHAT_INBOX.getByName("team-inbox").recordIncoming({
          roomId: actor.roomId,
          playerName: actor.playerName,
          partnerName: actor.partnerName,
          preview: message.text,
          sentAt: message.sentAt
        });
      }
      this.broadcast({ type: "message", message });
      return;
    }

    if (event.type === "typing") {
      const typing = Boolean(event.typing);
      this.broadcast({ type: "typing", actor: { role: actor.role, id: actor.id, name: actor.name }, typing }, ws);
    }
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(code, reason); } catch {}
    this.broadcast({ type: "presence", presence: this.presence() });
  }

  async postSystemMessage(payload) {
    const automationId = String(payload?.automationId || "").slice(0, 160);
    const text = String(payload?.text || "").trim().slice(0, 4000);
    if (!automationId || !text) return { inserted: false };

    const prior = this.ctx.storage.sql.exec(
      "SELECT id FROM messages WHERE automation_id = ? LIMIT 1", automationId
    ).toArray();
    if (prior.length) return { inserted: false, duplicate: true };

    const message = {
      id: crypto.randomUUID(),
      senderRole: "system",
      senderName: "Futxperform",
      senderId: "system",
      text,
      kind: "automation",
      automationId,
      sentAt: new Date().toISOString()
    };
    this.ctx.storage.sql.exec(
      `INSERT INTO messages (id, sender_role, sender_name, sender_id, text, kind, automation_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      message.id, message.senderRole, message.senderName, message.senderId,
      message.text, message.kind, message.automationId, message.sentAt
    );
    this.broadcast({ type: "message", message });
    return { inserted: true };
  }

  async postTeamMessage(payload) {
    const batchId = String(payload?.batchId || "").slice(0, 160);
    const text = String(payload?.text || "").trim().slice(0, 4000);
    const senderId = String(payload?.senderId || "").slice(0, 240);
    if (!batchId || !text || !senderId) return { inserted: false };
    const prior = this.ctx.storage.sql.exec("SELECT id FROM messages WHERE automation_id = ? LIMIT 1", batchId).toArray();
    if (prior.length) return { inserted: false, duplicate: true };
    const message = {
      id: crypto.randomUUID(), senderRole: "team", senderName: TEAM_CHAT_NAME,
      senderId, text, kind: "user", automationId: batchId, sentAt: new Date().toISOString()
    };
    this.ctx.storage.sql.exec(
      `INSERT INTO messages (id, sender_role, sender_name, sender_id, text, kind, automation_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      message.id, message.senderRole, message.senderName, message.senderId,
      message.text, message.kind, message.automationId, message.sentAt
    );
    this.broadcast({ type: "message", message });
    return { inserted: true };
  }

  presence() {
    let players = 0, partners = 0, team = 0;
    for (const socket of this.ctx.getWebSockets()) {
      const actor = socket.deserializeAttachment();
      if (actor?.role === "player") players += 1;
      if (actor?.role === "partner") partners += 1;
      if (actor?.role === "team") team += 1;
    }
    return { players, partners, team };
  }

  payloadForViewer(payload, viewer) {
    if (viewer?.role !== "player") return payload;
    const country = String(viewer.partnerCountry || "International");
    const redactMessage = (message) => message?.senderRole === "partner"
      ? { ...message, senderName: `${country} representative`, senderId: "partner" }
      : message;
    if (payload?.type === "snapshot") return { ...payload, messages: (payload.messages || []).map(redactMessage) };
    if (payload?.type === "message") return { ...payload, message: redactMessage(payload.message) };
    if (payload?.type === "typing" && payload.actor?.role === "partner") {
      return { ...payload, actor: { role: "partner", id: "partner", name: `${country} representative` } };
    }
    return payload;
  }

  broadcast(payload, except = null) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except) continue;
      try {
        const viewer = socket.deserializeAttachment();
        socket.send(JSON.stringify(this.payloadForViewer(payload, viewer)));
      } catch {}
    }
  }
}

export class ChatInbox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS team_unread (
        room_id TEXT PRIMARY KEY,
        unread_count INTEGER NOT NULL DEFAULT 0,
        player_name TEXT NOT NULL DEFAULT '',
        partner_name TEXT NOT NULL DEFAULT '',
        preview TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT ''
      );
    `);
    try { this.ctx.storage.sql.exec("ALTER TABLE team_unread ADD COLUMN priority TEXT NOT NULL DEFAULT ''"); } catch {}
  }

  async recordIncoming(item) {
    this.ctx.storage.sql.exec(
      `INSERT INTO team_unread (room_id, unread_count, player_name, partner_name, preview, updated_at)
       VALUES (?, 1, ?, ?, ?, ?)
       ON CONFLICT(room_id) DO UPDATE SET unread_count = unread_count + 1,
         player_name = excluded.player_name, partner_name = excluded.partner_name,
         preview = excluded.preview, updated_at = excluded.updated_at`,
      String(item.roomId), String(item.playerName || "Player"), String(item.partnerName || ""),
      String(item.preview || "").slice(0, 240), String(item.sentAt || new Date().toISOString())
    );
    return { ok: true };
  }

  async getUnread() {
    const rooms = this.ctx.storage.sql.exec(
      `SELECT room_id AS roomId, unread_count AS unreadCount, player_name AS playerName,
              partner_name AS partnerName, preview, updated_at AS updatedAt, priority
       FROM team_unread WHERE unread_count > 0 ORDER BY updated_at DESC`
    ).toArray();
    const priorityRooms = this.ctx.storage.sql.exec(
      `SELECT room_id AS roomId, priority, updated_at AS updatedAt, player_name AS playerName, partner_name AS partnerName
       FROM team_unread WHERE priority <> '' ORDER BY updated_at DESC`
    ).toArray();
    return { rooms, priorityRooms, urgentTotal: priorityRooms.filter((room) => room.priority === "urgent").length,
      total: rooms.reduce((sum, room) => sum + Number(room.unreadCount || 0), 0) };
  }

  async setPriority(roomId, priority, metadata = {}) {
    const id = String(roomId || "");
    if (!id || !["", "urgent", "technical"].includes(priority)) return { ok: false };
    this.ctx.storage.sql.exec(
      `INSERT INTO team_unread (room_id, priority, player_name, partner_name, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(room_id) DO UPDATE SET priority = excluded.priority,
         player_name = excluded.player_name, partner_name = excluded.partner_name,
         updated_at = excluded.updated_at`,
      id, priority, String(metadata.playerName || "Player"), String(metadata.partnerName || ""), new Date().toISOString()
    );
    return { ok: true };
  }

  async setReadState(roomId, unread, metadata = {}) {
    const id = String(roomId || "");
    if (!id) return { ok: false };
    if (unread) {
      this.ctx.storage.sql.exec(
        `INSERT INTO team_unread (room_id, unread_count, player_name, partner_name, updated_at) VALUES (?, 1, ?, ?, ?)
         ON CONFLICT(room_id) DO UPDATE SET unread_count = MAX(unread_count, 1),
           player_name = excluded.player_name, partner_name = excluded.partner_name, updated_at = excluded.updated_at`,
        id, String(metadata.playerName || "Player"), String(metadata.partnerName || ""), new Date().toISOString()
      );
    } else {
      this.ctx.storage.sql.exec("UPDATE team_unread SET unread_count = 0 WHERE room_id = ?", id);
    }
    return { ok: true };
  }
}

async function playerChatRooms(request, env) {
  assertChatConfig(env);
  const auth = await requireEligiblePlayer(request, env);
  if (!auth) return json({ success: false, error: "Login required." }, 401);
  const player = await contactToPlayer(env, auth.contact, auth.defs);
  const shared = await loadShared(env);
  const chatNames = [TEAM_CHAT_NAME, ...(player.partners || []).filter((name) => normalizeStatus(name) !== normalizeStatus(TEAM_CHAT_NAME))];
  const rooms = await Promise.all(chatNames.filter(Boolean).map(async (partnerName) => {
    const isTeamRoom = normalizeStatus(partnerName) === normalizeStatus(TEAM_CHAT_NAME);
    const partner = findPartnerRecord(shared, partnerName);
    const partnerCountry = isTeamRoom ? TEAM_CHAT_NAME : (String(partner?.country || "International").trim() || "International");
    const room = await playerRoomToken(env, player.id, partnerName);
    return {
      id: room,
      playerId: player.id,
      playerName: player.name,
      partnerName,
      partnerCountry,
      kind: isTeamRoom ? "team" : "partner",
      title: isTeamRoom ? TEAM_CHAT_NAME : `${partnerCountry} representative`,
      wsPath: `/api/chat/ws?room=${encodeURIComponent(room)}`
    };
  }));
  return json({ success: true, rooms });
}

async function partnerChatRooms(request, env) {
  assertChatConfig(env);
  const identity = await requirePartnerIdentity(request, env);
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  const email = normalizeEmail(identity.email);

  const shared = await loadShared(env);
  const partnerName = resolvePartnerName(shared, email, identity.contact);
  const defs = await getFieldDefinitions(env);
  const contacts = await listPlayerContacts(env);
  const ownerNames = new Map();
  const players = (await Promise.all(contacts.map((contact) => contactToPlayer(env, contact, defs, {
    bulk: contacts.length > 50, ownerNames
  })))).filter(Boolean);
  const visible = players.filter((player) => !isPlayerPausedForPartner(player) && (player.partners || []).some((name) => normalizeStatus(name) === normalizeStatus(partnerName)));
  const supportId = partnerSupportParticipantId(partnerName);
  const rooms = [{
    id: chatPublicRoomId(supportId, TEAM_CHAT_NAME),
    playerId: supportId,
    playerName: TEAM_CHAT_NAME,
    partnerName: "Official support",
    kind: "team",
    title: TEAM_CHAT_NAME,
    wsPath: "/partner/api/chat/ws?support=1"
  }, ...visible.map((player) => ({
    id: chatPublicRoomId(player.id, partnerName),
    playerId: player.id,
    playerName: player.name,
    partnerName,
    title: `${player.name} + ${partnerName}`,
    wsPath: `/partner/api/chat/ws?player=${encodeURIComponent(player.id)}`
  }))];
  return json({ success: true, rooms, partnerName });
}

async function teamChatRooms(request, env) {
  assertChatConfig(env);
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);

  const shared = await loadShared(env);
  const defs = await getFieldDefinitions(env);
  const activeCache = await loadActivePlayerCache(env);
  let contacts = Array.isArray(activeCache.contacts) ? activeCache.contacts : [];
  if (!activeCache.complete || contacts.length === 0) contacts = await listPlayerContacts(env);
  const ownerNames = new Map();
  const players = (await Promise.all(contacts.map((contact) => contactToPlayer(env, contact, defs, {
    bulk: contacts.length > 50, ownerNames
  })))).filter(Boolean);
  const rooms = [];

  const ghlPartners = await listPartnerContacts(env);
  const availablePartners = [...(shared.partners || []), ...ghlPartners.map((contact) => ({
    name: contactDisplayName(contact), email: normalizeEmail(contact.email), country: "International"
  }))].filter((partner, index, all) => partner?.name && all.findIndex((item) => normalizeStatus(item?.name) === normalizeStatus(partner.name)) === index);

  for (const partner of availablePartners) {
    if (!partner?.name) continue;
    const supportId = partnerSupportParticipantId(partner.name);
    rooms.push({
      id: chatPublicRoomId(supportId, TEAM_CHAT_NAME),
      playerId: supportId,
      playerName: partner.name,
      partnerName: TEAM_CHAT_NAME,
      partnerCountry: partner.country || "International",
      kind: "partner_support",
      title: `${partner.name} & ${TEAM_CHAT_NAME}`,
      wsPath: `/team/api/chat/ws?supportPartner=${encodeURIComponent(partner.name)}`
    });
  }

  for (const player of players) {
    const chatNames = [TEAM_CHAT_NAME, ...(player.partners || []).filter((name) => normalizeStatus(name) !== normalizeStatus(TEAM_CHAT_NAME))];
    for (const partnerName of [...new Set(chatNames.filter(Boolean))]) {
      const isTeamRoom = normalizeStatus(partnerName) === normalizeStatus(TEAM_CHAT_NAME);
      const partner = findPartnerRecord(shared, partnerName);
      const partnerCountry = isTeamRoom ? TEAM_CHAT_NAME : (String(partner?.country || "International").trim() || "International");
      rooms.push({
        id: chatPublicRoomId(player.id, partnerName),
        playerId: player.id,
        playerName: player.name,
        partnerName,
        partnerCountry,
        kind: isTeamRoom ? "team" : "partner",
        title: isTeamRoom ? player.name : `${player.name} & ${partnerName}`,
        wsPath: `/team/api/chat/ws?player=${encodeURIComponent(player.id)}&partner=${encodeURIComponent(partnerName)}`
      });
    }
  }

  const unread = env.CHAT_INBOX ? await env.CHAT_INBOX.getByName("team-inbox").getUnread() : { rooms: [], total: 0 };
  const unreadByRoom = new Map((unread.rooms || []).map((item) => [item.roomId, Number(item.unreadCount || 0)]));
  const priorityByRoom = new Map((unread.priorityRooms || []).map((item) => [item.roomId, item.priority]));
  for (const room of rooms) {
    room.unreadCount = unreadByRoom.get(room.id) || 0;
    room.priority = priorityByRoom.get(room.id) || "";
  }
  return json({
    success: true,
    rooms,
    players: players.map((player) => ({ id: player.id, name: player.name, email: player.email, partners: player.partners || [] })),
    partners: availablePartners.map((partner) => ({ name: partner.name, country: partner.country || "International", email: partner.email || "" })),
    unreadTotal: unread.total || 0
  });
}

async function teamChatUnread(request, env) {
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
  const unread = env.CHAT_INBOX ? await env.CHAT_INBOX.getByName("team-inbox").getUnread() : { rooms: [], total: 0 };
  return json({ success: true, ...unread }, 200, { "Cache-Control": "no-store" });
}

async function teamChatPriority(request, env) {
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
  const body = await readJson(request);
  const roomId = String(body.roomId || "").trim();
  const priority = String(body.priority || "").trim().toLowerCase();
  if (!/^[A-Za-z0-9_-]{1,300}$/.test(roomId) || !["", "urgent", "technical"].includes(priority)) {
    return json({ success: false, error: "Invalid conversation or priority." }, 400);
  }
  if (!env.CHAT_INBOX) return json({ success: false, error: "Message inbox is unavailable." }, 503);
  await env.CHAT_INBOX.getByName("team-inbox").setPriority(roomId, priority, {
    playerName: body.playerName, partnerName: body.partnerName
  });
  return json({ success: true, priority });
}

async function teamChatBroadcast(request, env) {
  assertChatConfig(env);
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
  const body = await readJson(request);
  const text = String(body.text || "").trim();
  const playerIds = [...new Set((Array.isArray(body.playerIds) ? body.playerIds : []).map((id) => String(id || "").trim()))];
  const batchId = String(body.batchId || "").trim();
  if (!text || text.length > 4000 || !playerIds.length || playerIds.length > 50 ||
      !/^[A-Za-z0-9_-]{1,120}$/.test(batchId) ||
      playerIds.some((id) => !/^[A-Za-z0-9_-]{1,120}$/.test(id))) {
    return json({ success: false, error: "Choose 1–50 players and enter a message." }, 400);
  }
  const defs = await getFieldDefinitions(env);
  const contacts = await Promise.all(playerIds.map((id) => getContact(env, id)));
  if (contacts.some((contact, index) => !contact || String(contact.id) !== playerIds[index] || !isPlayerEligible(contact, defs, env))) {
    return json({ success: false, error: "One or more selected players are no longer available." }, 400);
  }
  const sent = [];
  for (const playerId of playerIds) {
    const result = await env.CHAT_ROOMS.getByName(chatRoomKey(playerId, TEAM_CHAT_NAME)).postTeamMessage({
      batchId: `broadcast:${batchId}:${playerId}`, text, senderId: auth.email
    });
    if (result.inserted || result.duplicate) sent.push(playerId);
  }
  return json({ success: true, sent: sent.length, playerIds: sent });
}

async function teamChatReadState(request, env) {
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
  const body = await readJson(request);
  const roomId = String(body.roomId || "").trim();
  if (!roomId) return json({ success: false, error: "Chat room is required." }, 400);
  if (env.CHAT_INBOX) await env.CHAT_INBOX.getByName("team-inbox").setReadState(roomId, Boolean(body.unread), {
    playerName: String(body.playerName || "Player"),
    partnerName: String(body.partnerName || "")
  });
  return json({ success: true });
}

async function createTeamChatGroup(request, env) {
  assertChatConfig(env);
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
  const body = await readJson(request);
  const playerId = String(body.playerId || "").trim();
  const partnerName = String(body.partnerName || "").trim();
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(playerId) || !partnerName) {
    return json({ success: false, error: "Choose both a player and a partner." }, 400);
  }

  const shared = await loadShared(env);
  const partner = findPartnerRecord(shared, partnerName);
  if (!partner) return json({ success: false, error: "Partner not found." }, 404);
  const contact = await getContact(env, playerId);
  const defs = await getFieldDefinitions(env);
  if (!contact || !isPlayerEligible(contact, defs, env)) return json({ success: false, error: "Player not found." }, 404);

  const player = await contactToPlayer(env, contact, defs);
  const assignedPartners = [...new Set([...(player.partners || []), partner.name].filter(Boolean))];
  const overlay = await loadPlayerOverlay(env, player.id);
  await savePlayerOverlay(env, player.id, { ...overlay, partners: assignedPartners });
  return json({ success: true, message: `Group chat created for ${player.name} and ${partner.name}.` });
}

async function teamChatSocket(request, env) {
  assertChatConfig(env);
  if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") return json({ success: false, error: "WebSocket upgrade required." }, 426);
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
  const url = new URL(request.url);
  const supportPartnerName = String(url.searchParams.get("supportPartner") || "").trim();
  if (supportPartnerName) {
    const supportId = partnerSupportParticipantId(supportPartnerName);
    return proxyChatSocket(env, request, supportId, TEAM_CHAT_NAME, { role: "team", id: auth.email, name: TEAM_CHAT_NAME }, TEAM_CHAT_NAME, supportPartnerName);
  }
  const playerId = url.searchParams.get("player") || "";
  const partnerName = String(url.searchParams.get("partner") || "").trim();
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(playerId) || !partnerName) return json({ success: false, error: "Invalid chat room." }, 400);

  const contact = await getContact(env, playerId);
  const defs = await getFieldDefinitions(env);
  if (!contact || !isPlayerEligible(contact, defs, env)) return json({ success: false, error: "Player not found." }, 404);
  const player = await contactToPlayer(env, contact, defs);
  const allowed = normalizeStatus(partnerName) === normalizeStatus(TEAM_CHAT_NAME)
    || (player.partners || []).some((name) => normalizeStatus(name) === normalizeStatus(partnerName));
  if (!allowed) return json({ success: false, error: "This group chat has not been created." }, 403);

  const shared = await loadShared(env);
  const partnerCountry = normalizeStatus(partnerName) === normalizeStatus(TEAM_CHAT_NAME)
    ? TEAM_CHAT_NAME
    : (String(findPartnerRecord(shared, partnerName)?.country || "International").trim() || "International");
  return proxyChatSocket(env, request, player.id, partnerName, { role: "team", id: auth.email, name: TEAM_CHAT_NAME }, partnerCountry, player.name);
}

async function playerChatSocket(request, env) {
  assertChatConfig(env);
  if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") return json({ success: false, error: "WebSocket upgrade required." }, 426);
  const auth = await requireEligiblePlayer(request, env);
  if (!auth) return json({ success: false, error: "Login required." }, 401);
  const player = await contactToPlayer(env, auth.contact, auth.defs);
  const requestedRoom = new URL(request.url).searchParams.get("room") || "";
  let partnerName = "";
  const allowedChatNames = [TEAM_CHAT_NAME, ...(player.partners || []).filter((name) => normalizeStatus(name) !== normalizeStatus(TEAM_CHAT_NAME))];
  for (const candidate of allowedChatNames.filter(Boolean)) {
    const token = await playerRoomToken(env, player.id, candidate);
    if (timingSafeText(token, requestedRoom)) { partnerName = candidate; break; }
  }
  if (!partnerName) return json({ success: false, error: "This chat room is not assigned to the player." }, 403);
  const shared = await loadShared(env);
  const partnerCountry = normalizeStatus(partnerName) === normalizeStatus(TEAM_CHAT_NAME)
    ? TEAM_CHAT_NAME
    : (String(findPartnerRecord(shared, partnerName)?.country || "International").trim() || "International");
  return proxyChatSocket(env, request, player.id, partnerName, { role: "player", id: player.id, name: player.name }, partnerCountry, player.name);
}

async function partnerChatSocket(request, env) {
  assertChatConfig(env);
  if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") return json({ success: false, error: "WebSocket upgrade required." }, 426);
  const identity = await requirePartnerIdentity(request, env);
  if (!identity.ok) return json({ success: false, error: identity.error }, 401);
  const email = normalizeEmail(identity.email);
  const url = new URL(request.url);
  const playerId = url.searchParams.get("player") || "";
  const shared = await loadShared(env);
  const partnerName = resolvePartnerName(shared, email, identity.contact);
  if (url.searchParams.get("support") === "1") {
    const supportId = partnerSupportParticipantId(partnerName);
    return proxyChatSocket(env, request, supportId, TEAM_CHAT_NAME, { role: "partner", id: email, name: partnerName }, TEAM_CHAT_NAME, partnerName);
  }
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(playerId)) return json({ success: false, error: "Invalid player." }, 400);

  const contact = await getContact(env, playerId);
  const defs = await getFieldDefinitions(env);
  if (!contact || !isPlayerEligible(contact, defs, env)) return json({ success: false, error: "Player not found." }, 404);
  const player = await contactToPlayer(env, contact, defs);
  if (isPlayerPausedForPartner(player)) {
    return json({ success: false, error: "This player is currently paused." }, 403);
  }
  if (!(player.partners || []).some((name) => normalizeStatus(name) === normalizeStatus(partnerName))) {
    return json({ success: false, error: "This player is not assigned to your partner account." }, 403);
  }
  const partnerCountry = String(findPartnerRecord(shared, partnerName)?.country || "International").trim() || "International";
  return proxyChatSocket(env, request, player.id, partnerName, { role: "partner", id: email, name: partnerName }, partnerCountry, player.name);
}

async function proxyChatSocket(env, request, playerId, partnerName, actor, partnerCountry = "International", playerName = "Player") {
  const stub = env.CHAT_ROOMS.getByName(chatRoomKey(playerId, partnerName));
  const headers = new Headers(request.headers);
  headers.set("X-FXP-Actor-Role", actor.role);
  headers.set("X-FXP-Actor-Id", actor.id);
  headers.set("X-FXP-Actor-Name", actor.name);
  headers.set("X-FXP-Partner-Country", partnerCountry);
  headers.set("X-FXP-Room-Id", chatPublicRoomId(playerId, partnerName));
  headers.set("X-FXP-Player-Name", playerName);
  headers.set("X-FXP-Partner-Name", partnerName);
  return stub.fetch(new Request(request.url, { method: "GET", headers }));
}


function findPartnerRecord(shared, partnerName) {
  return (shared?.partners || []).find((partner) => normalizeStatus(partner?.name) === normalizeStatus(partnerName)) || null;
}

async function playerRoomToken(env, playerId, partnerName) {
  return base64urlBytes(await hmac(env.SESSION_SECRET, `player-chat-room:v1:${String(playerId)}:${normalizeStatus(partnerName)}`));
}

function chatRoomKey(playerId, partnerName) {
  return `player:${String(playerId)}:partner:${normalizeStatus(partnerName).replace(/[^a-z0-9]+/g, "-")}`;
}

function chatPublicRoomId(playerId, partnerName) {
  return `${String(playerId)}--${normalizeStatus(partnerName).replace(/[^a-z0-9]+/g, "-")}`;
}

function partnerSupportParticipantId(partnerName) {
  return `partner-support-${normalizeStatus(partnerName).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 90) || "partner"}`;
}

function assertChatConfig(env) {
  if (!env.CHAT_ROOMS) throw new Error("CHAT_ROOMS Durable Object binding is not configured.");
}

async function getMessageAutomations(request, env) {
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
  return json({ success: true, automations: await loadMessageAutomations(env) });
}

async function putMessageAutomations(request, env) {
  const auth = await requireTeamAdmin(request, env);
  if (!auth.ok) return json({ success: false, error: auth.error }, auth.status);
  const body = await readJson(request);
  const incoming = Array.isArray(body.automations) ? body.automations : [];
  const automations = incoming.slice(0, 50).map(sanitizeAutomation).filter(Boolean);
  await env.PORTAL_KV.put(CHAT_AUTOMATIONS_KEY, JSON.stringify(automations));
  return json({ success: true, automations });
}

async function requireTeamAdmin(request, env) {
  const identity = await requireAccessIdentity(request, env, "team");
  if (!identity.ok) return { ok: false, error: identity.error, status: 401 };
  const email = normalizeEmail(identity.email);
  if (!isAllowedTeamIdentity(identity, env)) return { ok: false, error: "Not allowed.", status: 403 };
  return { ok: true, email };
}

function sanitizeAutomation(item) {
  if (!item || typeof item !== "object") return null;
  const triggerType = ["ghl_tag", "player_field"].includes(item.triggerType) ? item.triggerType : "ghl_tag";
  const allowedFields = new Set(["cvStatus", "videoStatus", "shortlistStatus", "playerStatus", "paymentStatus", "availability"]);
  const triggerKey = triggerType === "player_field" && allowedFields.has(item.triggerKey) ? item.triggerKey : "";
  const triggerValue = String(item.triggerValue || "").trim().slice(0, 160);
  const message = String(item.message || "").trim().slice(0, 4000);
  if (!triggerValue || !message) return null;
  return {
    id: String(item.id || crypto.randomUUID()).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 120),
    name: String(item.name || "Automatic message").trim().slice(0, 120),
    enabled: Boolean(item.enabled),
    triggerType,
    triggerKey,
    triggerValue,
    message
  };
}

async function loadMessageAutomations(env) {
  return (await env.PORTAL_KV.get(CHAT_AUTOMATIONS_KEY, "json")) || structuredClone(DEFAULT_CHAT_AUTOMATIONS);
}

async function evaluateMessageAutomationsForContact(env, contact, defs, player = null) {
  if (!env.CHAT_ROOMS || !contact?.id) return;
  const automations = (await loadMessageAutomations(env)).filter((item) => item.enabled);
  if (!automations.length) return;
  const resolvedPlayer = player || await contactToPlayer(env, contact, defs);
  if (!resolvedPlayer || !(resolvedPlayer.partners || []).length) return;

  for (const automation of automations) {
    if (!automationMatches(automation, contact, resolvedPlayer)) continue;
    for (const partnerName of resolvedPlayer.partners) {
      const text = renderAutomationMessage(automation.message, resolvedPlayer, partnerName);
      const stub = env.CHAT_ROOMS.getByName(chatRoomKey(resolvedPlayer.id, partnerName));
      await stub.postSystemMessage({ automationId: `${automation.id}:${resolvedPlayer.id}:${normalizeStatus(partnerName)}`, text });
    }
  }
}

function automationMatches(automation, contact, player) {
  if (automation.triggerType === "ghl_tag") return hasContactTag(contact, automation.triggerValue);
  if (automation.triggerType === "player_field" && automation.triggerKey) {
    return normalizeStatus(player[automation.triggerKey]) === normalizeStatus(automation.triggerValue);
  }
  return false;
}

function renderAutomationMessage(template, player, partnerName) {
  const values = {
    player_name: player.name || "Player",
    partner_name: partnerName || "Partner",
    cv_status: player.cvStatus || "",
    video_status: player.videoStatus || "",
    shortlist_status: player.shortlistStatus || "",
    program_status: player.playerStatus || "",
    payment_status: player.paymentStatus || ""
  };
  return String(template).replace(/\{\{([a-z_]+)\}\}/g, (_m, key) => Object.prototype.hasOwnProperty.call(values, key) ? values[key] : `{{${key}}}`);
}

async function runMessageAutomations(env, contacts = null, defs = null) {
  if (!env.CHAT_ROOMS || !env.PORTAL_KV || !env.GHL_PRIVATE_TOKEN || !env.GHL_LOCATION_ID) return;
  try {
    const list = contacts || await listPlayerContacts(env);
    const fieldDefs = defs || await getFieldDefinitions(env);
    for (const contact of list) {
      await evaluateMessageAutomationsForContact(env, contact, fieldDefs);
    }
    console.log(JSON.stringify({ event: "chat_automation_scan_complete", checked: list.length }));
  } catch (error) {
    console.error(JSON.stringify({ event: "chat_automation_scan_failed", message: error?.message }));
  }
}

async function runScheduledMaintenance(env) {
  if (!env.PORTAL_KV || !env.GHL_PRIVATE_TOKEN || !env.GHL_LOCATION_ID) return;

  try {
    await refreshActivePlayerCacheBatch(env);
  } catch (error) {
    console.error(JSON.stringify({
      event: "active_player_cache_failed",
      message: error?.message
    }));
  }

  try {
    const contacts = await listContacts(env);
    const playerContacts = await listPlayerContacts(env);
    const defs = await getFieldDefinitions(env);
    const tagged = contacts.filter((contact) => hasAnyContactTag(contact, ["shortlist_complete", "shortlist_completed"]));
    await Promise.all(tagged.map((contact) => purgeFinishedCvForContact(env, contact)));

    if (gmailOauthConfigured(env) && await loadGmailCvConnection(env)) {
      try {
        await importGmailCvSubmissions(env, { actor: "scheduled", contacts: playerContacts });
      } catch (error) {
        console.error(JSON.stringify({ event: "gmail_cv_scheduled_import_failed", message: error?.message }));
      }
    }

    await runMessageAutomations(env, playerContacts, defs);
    console.log(JSON.stringify({ event: "scheduled_maintenance_complete", checked: contacts.length, shortlistTagged: tagged.length }));
  } catch (error) {
    console.error(JSON.stringify({ event: "scheduled_maintenance_failed", message: error?.message }));
  }
}
