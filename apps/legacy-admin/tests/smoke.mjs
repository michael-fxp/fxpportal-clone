import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workerSourceRaw = await readFile(new URL("../backend/portal-worker.js", import.meta.url), "utf8");
const teamPlayersSourceRaw = await readFile(new URL("../js/team-players.js", import.meta.url), "utf8");
const teamPlayersHtmlRaw = await readFile(new URL("../team/players.html", import.meta.url), "utf8");
const teamPaymentsSourceRaw = await readFile(new URL("../js/team-payments.js", import.meta.url), "utf8");
const teamPaymentsHtmlRaw = await readFile(new URL("../team/payments.html", import.meta.url), "utf8");
const partnerPlayersSourceRaw = await readFile(new URL("../js/partner.js", import.meta.url), "utf8");
const partnerPlayerProfileSourceRaw = await readFile(new URL("../js/partner-player-profile.js", import.meta.url), "utf8");
const stylesRaw = await readFile(new URL("../styles.css", import.meta.url), "utf8");
const playerOpportunitiesSourceRaw = await readFile(new URL("../js/player-opportunities.js", import.meta.url), "utf8");
const teamOpportunitiesSourceRaw = await readFile(new URL("../js/opportunities.js", import.meta.url), "utf8");
const teamOpportunitiesHtmlRaw = await readFile(new URL("../team/opportunities.html", import.meta.url), "utf8");
const playerCheckinSourceRaw = await readFile(new URL("../js/player-check-in.js", import.meta.url), "utf8");
const playerCheckinHtmlRaw = await readFile(new URL("../player/check-in.html", import.meta.url), "utf8");
const teamCheckinSourceRaw = await readFile(new URL("../js/biweekly-checkins.js", import.meta.url), "utf8");
const teamCheckinHtmlRaw = await readFile(new URL("../team/biweekly-checkins.html", import.meta.url), "utf8");
const playerProfileSourceRaw = await readFile(new URL("../js/player-profile.js", import.meta.url), "utf8");
const playerProfileHtmlRaw = await readFile(new URL("../player/profile.html", import.meta.url), "utf8");
const commonSourceRaw = await readFile(new URL("../js/common.js", import.meta.url), "utf8");
const teamPlayerProfileSourceRaw = await readFile(new URL("../js/team-player-profile.js", import.meta.url), "utf8");
const playerDashboardSourceRaw = await readFile(new URL("../js/player.js", import.meta.url), "utf8");
const playerDashboardHtmlRaw = await readFile(new URL("../player/dashboard.html", import.meta.url), "utf8");
const cvReviewSourceRaw = await readFile(new URL("../js/cv-review.js", import.meta.url), "utf8");
const cvReviewHtmlRaw = await readFile(new URL("../team/cv-review.html", import.meta.url), "utf8");
const videoReviewSourceRaw = await readFile(new URL("../js/video-review.js", import.meta.url), "utf8");
const dataStore = await import(new URL("../js/data-store.js?smoke=biweekly-window", import.meta.url));
const workerSource = workerSourceRaw.replace('import { DurableObject } from "cloudflare:workers";', 'class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }');
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(workerSource).toString("base64")}`);

class MemoryKV {
  map = new Map();
  async get(key, type) {
    const item = this.map.get(key);
    if (!item) return null;
    if (item.exp && item.exp <= Date.now()) { this.map.delete(key); return null; }
    return type === "json" ? JSON.parse(item.value) : item.value;
  }
  async put(key, value, options = {}) {
    this.map.set(key, { value, exp: options.expirationTtl ? Date.now() + options.expirationTtl * 1000 : 0 });
  }
  async delete(key) { this.map.delete(key); }
}

class MemoryR2 {
  map = new Map();
  async put(key, body, options = {}) {
    const bytes = new Uint8Array(await new Response(body).arrayBuffer());
    this.map.set(key, {
      bytes,
      httpMetadata: options.httpMetadata || {},
      customMetadata: options.customMetadata || {}
    });
    return { key, size: bytes.byteLength };
  }
  async get(key) {
    const item = this.map.get(key);
    if (!item) return null;
    return {
      body: new Response(item.bytes).body,
      size: item.bytes.byteLength,
      customMetadata: item.customMetadata,
      writeHttpMetadata(headers) {
        if (item.httpMetadata?.contentType) headers.set("Content-Type", item.httpMetadata.contentType);
      }
    };
  }
  async head(key) {
    const item = this.map.get(key);
    if (!item) return null;
    return { size: item.bytes.byteLength, customMetadata: item.customMetadata, httpMetadata: item.httpMetadata };
  }
  async delete(key) { this.map.delete(key); }
}

const contact = {
  id: "contact-1",
  type: "Customer",
  name: "Test Player",
  firstName: "Test",
  lastName: "Player",
  email: "player@example.com",
  phone: "+10000000000",
  dateAdded: "2026-08-01T00:00:00.000Z",
  assignedTo: "editor-user",
  customFields: [
    { id: "program", value: "Active" },
    // Contact Type is the sole eligibility rule; legacy access-field defaults do not hide Customers.
    { id: "access", value: "No" },
    { id: "position", value: ["RW", "LW"] },
    { id: "partner", value: ["Cedric"] },
    { id: "payment", value: "Fully paid" },
    { id: "payment-notes", value: "First instalment received" },
    { id: "passport-region-legacy", value: "Non-EU" },
    { id: "passport-region", value: "EU" },
    { id: "passport-country", value: ["Netherlands", "Colombia"] },
    { id: "cv-link", value: "https://drive.example/player-cv" },
    { id: "video-highlight", value: "https://youtube.example/player-highlight" },
    { id: "video-review-link", value: "https://drive.example/video-review-v2" },
    { id: "completed-video-link", value: "https://drive.example/video-completed" },
    { id: "revision-review-link", value: "https://drive.example/revision-review-v3" },
    { id: "revision-completed-link", value: "https://drive.example/revision-completed" },
    { id: "assigned-editor", value: "Linda G" },
    { id: "transfermarkt-link", value: "https://transfermarkt.example/player-profile" }
  ]
};

const manualContact = {
  id: "contact-manual",
  type: "Lead",
  name: "Manual Payment Player",
  firstName: "Manual",
  lastName: "Payment Player",
  email: "manual.player@example.com",
  phone: "+12223334444",
  customFields: [
    { id: "payment", value: "Partially paid" }
  ]
};
const customFields = [
  { id: "program", name: "Program Status", fieldKey: "contact.program_status" },
  { id: "access", name: "Portal Access Enabled", fieldKey: "contact.portal_access_enabled" },
  { id: "position", name: "Player Position", fieldKey: "contact.player_position" },
  { id: "partner", name: "Partner Access", fieldKey: "contact.partner_access" },
  { id: "payment", name: "Payment Status", fieldKey: "contact.payment_status" },
  { id: "payment-notes", name: "Payment Notes", fieldKey: "contact.payment_notes" },
  { id: "passport-region-legacy", name: "Passport-Region", fieldKey: "contact.passport_region_legacy" },
  { id: "passport-region", name: "Passport Region", fieldKey: "contact.passport_region" },
  { id: "passport-country", name: "Passport Country", fieldKey: "contact.passport_country" },
  { id: "cv-link", name: "Additional Info > CV Link", fieldKey: "contact.cv_link" },
  { id: "video-highlight", name: "Additional Info > Video Highlight", fieldKey: "contact.video_highlight" },
  { id: "video-review-link", name: "Video Review Link", fieldKey: "contact.video_review_link" },
  { id: "completed-video-link", name: "Completed Video Link", fieldKey: "contact.completed_video_link" },
  { id: "revision-review-link", name: "Revisions Review Link", fieldKey: "contact.revisions_review_link" },
  { id: "revision-completed-link", name: "Revision Completed Link", fieldKey: "contact.revision_completed_link" },
  { id: "assigned-editor", name: "Assigned Editor", fieldKey: "contact.assigned_editor" },
  { id: "transfermarkt-link", name: "Additional Info > Transfermarkt Link", fieldKey: "contact.transfermarkt_link" }
];
let sentEmail = null;
let lastTagUpdate = null;
let bulkContacts = null;
let omitSearchTags = false;
let fullContactReads = 0;
let lastContactUpdate = null;

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url === "https://oauth2.googleapis.com/token") {
    return Response.json({ access_token: "gmail-test-access-token", expires_in: 3600, token_type: "Bearer" });
  }
  if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages?")) {
    assert.equal(init.headers.Authorization, "Bearer gmail-test-access-token");
    return Response.json({ messages: [{ id: "gmail-cv-1", threadId: "gmail-thread-1" }] });
  }
  if (url.includes("https://gmail.googleapis.com/gmail/v1/users/me/messages/gmail-cv-1?format=full")) {
    assert.equal(init.headers.Authorization, "Bearer gmail-test-access-token");
    const body = [
      "FUTXPERFORM CV form submission",
      "Player Name: Test Player",
      "Email Address: player@example.com",
      "CV attachment: https://drive.google.com/file/d/test-player-cv/view\nOpen the prefilled CV editor: https://futxperform.com/pages/admin-cv-generator-2026?cv=test-prefilled-player"
    ].join("\n");
    return Response.json({
      id: "gmail-cv-1",
      internalDate: String(Date.parse("2026-09-20T10:00:00.000Z")),
      payload: {
        mimeType: "text/plain",
        headers: [
          { name: "Subject", value: "FUTXPERFORM CV Submission - Test Player" },
          { name: "From", value: "forms-receipts-noreply@google.com" },
          { name: "To", value: "futxperform@gmail.com" }
        ],
        body: { data: Buffer.from(body).toString("base64url") }
      }
    });
  }
  if (url.endsWith("/contacts/search")) {
    assert.equal(init.headers.Version, "v3");
    const searchBody = JSON.parse(init.body || "{}");
    if (bulkContacts) {
      const { page = 1, pageLimit = 100 } = searchBody;
      return Response.json({ contacts: bulkContacts.slice((page - 1) * pageLimit, page * pageLimit), total: bulkContacts.length });
    }
    if (String(searchBody.query || "").toLowerCase().includes("manual")) {
      if (omitSearchTags) {
        const { tags: _tags, ...manualSummary } = manualContact;
        return Response.json({ contacts: [manualSummary], total: 1 });
      }
      return Response.json({ contacts: [manualContact], total: 1 });
    }
    // GHL search can return a summary without the built-in Contact Type, Owner,
    // or latest workflow tags.
    const { type: _type, assignedTo: _assignedTo, ...summaryWithTags } = contact;
    if (omitSearchTags) {
      const { tags: _tags, ...summary } = summaryWithTags;
      return Response.json({ contacts: [summary] });
    }
    return Response.json({ contacts: [summaryWithTags] });
  }
  if (url.includes("/customFields")) {
    assert.equal(init.headers.Version, "v3");
    return Response.json({ customFields });
  }
  if (url.endsWith("/contacts/contact-1") && (!init.method || init.method === "GET")) {
    assert.equal(init.headers.Version, "v3");
    fullContactReads += 1;
    return Response.json({ contact });
  }
  if (url.endsWith("/contacts/contact-manual") && (!init.method || init.method === "GET")) {
    assert.equal(init.headers.Version, "v3");
    return Response.json({ contact: manualContact });
  }
  if (url.endsWith("/contacts/not-a-player") && (!init.method || init.method === "GET")) {
    return Response.json({ message: "Not found" }, { status: 404 });
  }
  if (url.endsWith("/users/editor-user")) {
    assert.equal(init.headers.Version, "v3");
    return Response.json({ id: "editor-user", firstName: "Karla", lastName: "Jones", name: "Karla Jones" });
  }
  if ((url.endsWith("/contacts/contact-1") || url.endsWith("/contacts/contact-manual")) && init.method === "PUT") {
    assert.equal(init.headers.Version, "v3");
    const target = url.endsWith("/contacts/contact-manual") ? manualContact : contact;
    const payload = JSON.parse(init.body || "{}");
    lastContactUpdate = { contactId: target.id, ...payload };
    if (Array.isArray(payload.customFields)) {
      for (const incoming of payload.customFields) {
        const existing = target.customFields.find((item) => item.id === incoming.id);
        if (existing) existing.value = incoming.value;
        else target.customFields.push({ id: incoming.id, value: incoming.value });
      }
    }
    return Response.json({ contact: target });
  }
  if (url.endsWith("/contacts/contact-1/tags") && ["POST", "DELETE"].includes(init.method)) {
    assert.equal(init.headers.Version, "v3");
    const tags = JSON.parse(init.body || "{}").tags || [];
    const currentTags = Array.isArray(contact.tags) ? contact.tags : [];
    if (init.method === "DELETE") {
      contact.tags = currentTags.filter((tag) => !tags.includes(typeof tag === "string" ? tag : tag?.name));
    } else {
      contact.tags = [...new Set([...currentTags, ...tags])];
    }
    lastTagUpdate = { method: init.method, tags };
    return Response.json({ tags: contact.tags });
  }
  if (url.endsWith("/conversations/messages")) {
    assert.equal(init.headers.Version, "v3");
    sentEmail = JSON.parse(init.body);
    return Response.json({ messageId: "msg-1" });
  }
  throw new Error(`Unexpected fetch ${url}`);
};

const kv = new MemoryKV();
const files = new MemoryR2();
const env = {
  GHL_PRIVATE_TOKEN: "test-token",
  GHL_LOCATION_ID: "loc-1",
  SESSION_SECRET: "this-is-a-long-test-secret-used-only-for-smoke-testing",
  REQUIRED_CONTACT_TYPE: "Customer",
  TEAM_EMAILS: "existing.staff@example.com",
  PORTAL_KV: kv,
  PORTAL_FILES: files,
  CHAT_SERVICE: {
    async redeemWorkspaceTicket(token, workspace) {
      assert.equal(token, "mai-ticket");
      assert.equal(workspace, "player_management");
      return { email: "mai.murakami@example.com", displayName: "Mai Murakami", role: "staff" };
    }
  },
  ASSETS: { fetch: async () => new Response("asset") }
};
const ctx = { waitUntil(promise) { return promise; } };

async function signTestSession(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return `${body}.${Buffer.from(signature).toString("base64url")}`;
}

try {
  const requestResponse = await worker.fetch(new Request("https://portal.example.com/api/auth/player/request", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.1" },
    body: JSON.stringify({ email: "player@example.com" })
  }), env, ctx);
  assert.equal(requestResponse.status, 202);
  const requested = await requestResponse.json();
  assert.equal(requested.success, true);
  assert.ok(requested.challengeId);

  const unknownResponse = await worker.fetch(new Request("https://portal.example.com/api/auth/player/request", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.2" },
    body: JSON.stringify({ email: "unknown@example.com" })
  }), env, ctx);
  assert.equal(unknownResponse.status, 202);
  const unknown = await unknownResponse.json();
  assert.equal(unknown.success, true);
  assert.ok(unknown.challengeId);
  assert.equal(unknown.message, requested.message);

  assert.ok(sentEmail?.html);
  const code = sentEmail.html.match(/letter-spacing:6px\">(\d{6})</)?.[1];
  assert.match(code || "", /^\d{6}$/);

  const verifyResponse = await worker.fetch(new Request("https://portal.example.com/api/auth/player/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ challengeId: requested.challengeId, code })
  }), env, ctx);
  assert.equal(verifyResponse.status, 200);
  const verified = await verifyResponse.json();
  assert.equal(verified.success, true);
  const setCookie = verifyResponse.headers.get("set-cookie");
  assert.match(setCookie || "", /__Host-fxp_player_session=/);
  assert.match(setCookie || "", /HttpOnly/);
  assert.match(setCookie || "", /Secure/);

  const cookie = setCookie.split(";")[0];
  // A stale portal overlay must never override authoritative GHL passport
  // fields or the CV / Video / Transfermarkt links from GHL > Additional Info.
  await kv.put("player:contact-1:overlay", JSON.stringify({
    passportRegion: "Non-EU",
    passportCountry: "Colombia",
    cvUrl: "",
    videoUrl: "https://stale.example/old-video",
    tmUrl: ""
  }));
  const bootstrapResponse = await worker.fetch(new Request("https://portal.example.com/api/player/bootstrap", {
    headers: { Cookie: cookie }
  }), env, ctx);
  assert.equal(bootstrapResponse.status, 200);
  const bootstrap = await bootstrapResponse.json();
  assert.equal(bootstrap.session.role, "player");
  assert.equal(bootstrap.data.players.length, 1);
  assert.equal(bootstrap.data.players[0].email, "player@example.com");
  assert.deepEqual(bootstrap.data.players[0].positions, ["RW", "LW"]);
  assert.equal(bootstrap.data.players[0].passportRegion, "EU");
  assert.equal(bootstrap.data.players[0].passportCountry, "Netherlands, Colombia");
  assert.equal(bootstrap.data.players[0].cvUrl, "https://drive.example/player-cv");
  assert.equal(bootstrap.data.players[0].videoUrl, "https://youtube.example/player-highlight");
  assert.equal(bootstrap.data.players[0].tmUrl, "https://transfermarkt.example/player-profile");
  assert.equal(bootstrap.data.completedPlayers.length, 0);

  // Players can upload their own CV PDF into private R2 storage. The file
  // remains scoped to the signed-in player until an assigned partner views it
  // through the dedicated partner file route.
  const ownCvUploadResponse = await worker.fetch(new Request("https://portal.example.com/api/player/files/own-cv%3Acontact-1", {
    method: "PUT",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/pdf",
      "Content-Length": "15",
      "X-FXP-File-Name": encodeURIComponent("My CV.pdf")
    },
    body: new TextEncoder().encode("%PDF-test-owncv")
  }), env, ctx);
  assert.equal(ownCvUploadResponse.status, 200);
  assert.ok(await files.head("own-cv:contact-1"));

  // A player save must not erase staff-owned overlay fields such as partner assignment.
  await kv.put("player:contact-1:overlay", JSON.stringify({ partners: ["Cedric"], paymentStatus: "Fully paid", cvStatus: "Approved", shortlistStatus: "Not submitted", editorLink: "https://video.example/final" }));
  const syncResponse = await worker.fetch(new Request("https://portal.example.com/api/player/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify({ data: {
      players: [{
        id: "contact-1",
        cvStatus: "Revision requested",
        videoStatus: "Approved",
        shortlistStatus: "Approved",
        sixthWeekCallCompletedAt: "2026-08-14T00:00:00Z",
        partners: ["Not Allowed"],
        paymentStatus: "Partially paid",
        bestVideos: [
          { id: "clip-1", title: "Best match", url: "https://youtube.com/watch?v=best", notes: "90 minutes at RW", submittedAt: "2026-09-20T08:00:00Z" },
          { id: "clip-bad", title: "Unsafe", url: "javascript:alert(1)" }
        ],
        biweeklyResponses: [{
          dueDate: "2026-09-16",
          respondedAt: "2026-09-16T08:30:00Z",
          source: "player",
          physicalRating: 7,
          motivationRating: 8,
          injuryStatus: "Injury / medical issue",
          injuryDetails: "Minor ankle soreness",
          playedMatches: "Yes",
          matchSummary: "Played 90 minutes and felt good.",
          positiveUpdates: "Started two matches.",
          newMedia: "Yes",
          mediaDriveUrl: "https://drive.google.com/drive/folders/example",
          mediaConsent: true,
          needsSupport: "Yes",
          supportDetails: "Would like recovery advice.",
          additionalUpdates: "Available this weekend."
        }]
      }],
      completedPlayers: [], applications: [], messages: [], bossCallSlots: []
    } })
  }), env, ctx);
  assert.equal(syncResponse.status, 200);
  const overlay = await kv.get("player:contact-1:overlay", "json");
  assert.deepEqual(overlay.partners, ["Cedric"]);
  assert.equal(overlay.paymentStatus, "Fully paid");
  assert.equal(overlay.cvStatus, "Revision requested");
  assert.equal(overlay.videoStatus, "Approved");
  assert.equal(overlay.shortlistStatus, "Not submitted");
  assert.equal(overlay.sixthWeekCallCompletedAt, undefined);
  assert.equal(overlay.bestVideos.length, 1);
  assert.equal(overlay.bestVideos[0].title, "Best match");
  assert.equal(overlay.bestVideos[0].url, "https://youtube.com/watch?v=best");
  assert.equal(overlay.biweeklyResponses.length, 1);
  assert.equal(overlay.biweeklyResponses[0].physicalRating, 7);
  assert.equal(overlay.biweeklyResponses[0].injuryDetails, "Minor ankle soreness");
  assert.equal(overlay.biweeklyResponses[0].needsSupport, "Yes");
  assert.equal(overlay.biweeklyResponses[0].mediaDriveUrl, "https://drive.google.com/drive/folders/example");

  // A staff member explicitly authorized by the Hub must not be rejected by
  // Player Management's legacy direct-login allowlist.
  const hubLoginResponse = await worker.fetch(new Request("https://portal.example.com/team/hub-login?ticket=mai-ticket"), env, ctx);
  assert.equal(hubLoginResponse.status, 302);
  assert.equal(hubLoginResponse.headers.get("location"), "/team/dashboard.html");
  const hubCookie = hubLoginResponse.headers.get("set-cookie").split(";")[0];

  // Opportunity updates use a dedicated shared-data endpoint so posting an
  // opportunity does not try to rewrite every player overlay in Cloudflare KV.
  const overlayBeforeOpportunitySync = await kv.get("player:contact-1:overlay", "json");
  const opportunitySyncResponse = await worker.fetch(new Request("https://portal.example.com/team/api/opportunities/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({
      opportunities: [{ id: "opp-sync-1", country: "Spain", division: "3rd", offer: "Trial", requirements: "Winger", status: "Open" }],
      applications: []
    })
  }), env, ctx);
  assert.equal(opportunitySyncResponse.status, 200);
  const opportunitySyncBootstrap = await (await worker.fetch(new Request("https://portal.example.com/team/api/bootstrap", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(opportunitySyncBootstrap.data.opportunities.some((item) => item.id === "opp-sync-1"), true);
  assert.deepEqual(await kv.get("player:contact-1:overlay", "json"), overlayBeforeOpportunitySync);
  const teamAssetOverlay = await kv.get("player:contact-1:overlay", "json") || {};
  await kv.put("player:contact-1:overlay", JSON.stringify({
    ...teamAssetOverlay,
    cvUrl: "https://stale.example/team-cv",
    videoUrl: "",
    tmUrl: "https://stale.example/team-tm"
  }));
  const teamBootstrapResponse = await worker.fetch(new Request("https://portal.example.com/team/api/bootstrap", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(teamBootstrapResponse.status, 200);
  const teamBootstrap = await teamBootstrapResponse.json();
  assert.equal(teamBootstrap.session.role, "team");
  assert.equal(teamBootstrap.session.email, "mai.murakami@example.com");
  const teamAssetPlayer = teamBootstrap.data.players.find((player) => player.id === "contact-1");
  assert.equal(teamAssetPlayer.cvUrl, "https://drive.example/player-cv");
  assert.equal(teamAssetPlayer.videoUrl, "https://youtube.example/player-highlight");
  assert.equal(teamAssetPlayer.tmUrl, "https://transfermarkt.example/player-profile");

  // Gmail CV import: staff can connect a read-only Gmail OAuth client and
  // import the link from a matching player CV-form email into the player overlay.
  env.GMAIL_CLIENT_ID = "gmail-client-id";
  env.GMAIL_CLIENT_SECRET = "gmail-client-secret";
  env.GMAIL_REFRESH_TOKEN = "gmail-refresh-token";
  const gmailImportResponse = await worker.fetch(new Request("https://portal.example.com/team/api/cv/gmail/import", {
    method: "POST",
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(gmailImportResponse.status, 200);
  const gmailImportResult = await gmailImportResponse.json();
  assert.equal(gmailImportResult.success, true);
  assert.equal(gmailImportResult.result.imported, 1);
  const gmailOverlay = await kv.get("player:contact-1:overlay", "json");
  assert.equal(gmailOverlay.gmailCvUrl, "https://futxperform.com/pages/admin-cv-generator-2026?cv=test-prefilled-player");
  assert.equal(gmailOverlay.gmailCvMatchedBy, "name");
  assert.equal(gmailOverlay.gmailCvMessageId, "gmail-cv-1");
  delete env.GMAIL_CLIENT_ID;
  delete env.GMAIL_CLIENT_SECRET;
  delete env.GMAIL_REFRESH_TOKEN;

  // Final Video is automatic from GHL tags. The only team-side manual action
  // is approving a version that is already tagged for admin review.
  contact.tags = ["vh_payment_success", "vh_form_submitted", "vh_review"];
  const videoWorkflowResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/video-workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ action: "approve" })
  }), env, ctx);
  assert.equal(videoWorkflowResponse.status, 200);
  const videoWorkflowResult = await videoWorkflowResponse.json();
  assert.equal(videoWorkflowResult.state, "delivery_ready");
  assert.ok(contact.tags.includes("vh_ready_delivery"));
  assert.ok(!contact.tags.includes("vh_review"));
  assert.ok(contact.tags.includes("vh_form_submitted"));

  const arbitraryVideoWorkflowResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/video-workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ state: "complete" })
  }), env, ctx);
  assert.equal(arbitraryVideoWorkflowResponse.status, 400);

  // Existing player-facing status sync still advances GHL to Player Review.
  contact.tags = ["vh_payment_success", "vh_form_submitted", "vh_review"];
  const deliveredWorkflowResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ patch: { videoStatus: "Ready for player review" } })
  }), env, ctx);
  assert.equal(deliveredWorkflowResponse.status, 200);
  assert.ok(contact.tags.includes("vh_delivered"));
  assert.ok(!contact.tags.includes("vh_review"));

  let savedPriority = null;
  env.CHAT_INBOX = { getByName() { return {
    async setPriority(roomId, priority) { savedPriority = { roomId, priority }; return { ok: true }; },
    async getUnread() { return { rooms: [], priorityRooms: savedPriority ? [{ roomId: savedPriority.roomId, priority: savedPriority.priority }] : [], urgentTotal: savedPriority?.priority === "urgent" ? 1 : 0, total: 0 }; }
  }; } };
  const priorityResponse = await worker.fetch(new Request("https://portal.example.com/team/api/chat/priority", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ roomId: "contact-1--futxperform-team", priority: "technical" })
  }), env, ctx);
  assert.equal(priorityResponse.status, 200);
  assert.deepEqual(savedPriority, { roomId: "contact-1--futxperform-team", priority: "technical" });
  const prioritySummary = await worker.fetch(new Request("https://portal.example.com/team/api/chat/unread", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal((await prioritySummary.json()).priorityRooms[0].priority, "technical");
  const invalidPriority = await worker.fetch(new Request("https://portal.example.com/team/api/chat/priority", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ roomId: "contact-1--futxperform-team", priority: "admin" })
  }), env, ctx);
  assert.equal(invalidPriority.status, 400);

  const delivered = [];
  env.CHAT_ROOMS = { getByName(name) { return {
    async postTeamMessage(payload) { delivered.push({ name, ...payload }); return { inserted: true }; }
  }; } };
  const broadcastResponse = await worker.fetch(new Request("https://portal.example.com/team/api/chat/broadcast", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ playerIds: ["contact-1"], text: "Team update", batchId: "batch-1" })
  }), env, ctx);
  assert.equal(broadcastResponse.status, 200);
  assert.equal((await broadcastResponse.json()).sent, 1);
  assert.equal(delivered[0].text, "Team update");
  assert.equal(delivered[0].senderId, "mai.murakami@example.com");
  const invalidBroadcast = await worker.fetch(new Request("https://portal.example.com/team/api/chat/broadcast", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ playerIds: ["not-a-player"], text: "Team update", batchId: "batch-2" })
  }), env, ctx);
  assert.equal(invalidBroadcast.status, 400);

  // GHL tags are authoritative for onboarding/video workflow. A stale Cloudflare
  // overlay must not override these values.
  contact.tags = [
    "shortlist_completed",
    "vh_payment_success",
    "vh_bundle_video_form_submitted",
    "vh_review"
  ];
  await kv.put("player:contact-1:overlay", JSON.stringify({
    shortlistComplete: false,
    videoWorkflowTags: [],
    videoEditorName: "Editor A",
    rawVideoNotes: "Raw clips received"
  }));
  const freshTeamBootstrapResponse = await worker.fetch(new Request("https://portal.example.com/team/api/bootstrap?fresh=1", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(freshTeamBootstrapResponse.status, 200);
  const freshTeamBootstrap = await freshTeamBootstrapResponse.json();
  const freshPlayer = freshTeamBootstrap.data.players.find((player) => player.id === "contact-1");
  assert.equal(freshPlayer.shortlistComplete, true);
  assert.deepEqual(freshPlayer.videoWorkflowTags, [
    "vh_payment_success",
    "vh_bundle_video_form_submitted",
    "vh_review"
  ]);
  assert.equal(freshPlayer.videoEditorName, "Linda G");
  assert.equal(freshPlayer.videoReviewUrl, "https://drive.example/video-review-v2");
  assert.equal(freshPlayer.revisionReviewUrl, "https://drive.example/revision-review-v3");
  assert.equal(freshPlayer.rawVideoNotes, "Raw clips received");
  assert.equal(freshPlayer.paymentNotes, "First instalment received");
  // Large staff lists must not fetch every full contact just to resolve an
  // absent owner in GHL search summaries; that exhausts Worker subrequests.
  bulkContacts = Array.from({ length: 160 }, (_, index) => ({
    id: `bulk-${index + 1}`, type: "Customer", name: `Player ${index + 1}`,
    email: `player${index + 1}@example.com`, tags: [], customFields: []
  }));
  const readsBeforeBulk = fullContactReads;
  const bulkResponse = await worker.fetch(new Request("https://portal.example.com/team/api/bootstrap?fresh=1", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(bulkResponse.status, 200);
  assert.equal((await bulkResponse.json()).data.players.length, 160);
  assert.equal(fullContactReads, readsBeforeBulk);
  bulkContacts = null;
  assert.match(teamPlayersSourceRaw, /Payment Status/);
  assert.doesNotMatch(teamPlayersSourceRaw, /Payment Notes/);
  assert.match(teamPlayersSourceRaw, /"Window"/);
  assert.match(teamPlayersSourceRaw, /playerWindowSelect\(player\)/);
  assert.match(teamPlayersSourceRaw, /data-player-window/);
  assert.match(teamPlayersSourceRaw, /body: JSON\.stringify\(\{ window: value \}\)/);
  assert.match(teamPlayersSourceRaw, /title="View"/);
  assert.match(teamPlayersSourceRaw, /title="Copy"/);
  assert.match(teamPlayersSourceRaw, /title="Complete"/);
  assert.match(teamPlayersSourceRaw, /title="Pause"/);
  assert.match(teamPlayersSourceRaw, /actionIcon\("pause"\)/);
  assert.doesNotMatch(teamPlayersSourceRaw, /<option value=""[^>]*disabled>Select<\/option>/);
  assert.match(teamPlayersSourceRaw, /return normalizedPlayerWindow\(player\) === "double" \? "Double" : "Single"/);
  assert.match(teamPlayersSourceRaw, /status-payment-split/);
  assert.match(teamPlayersSourceRaw, /status-approved/);
  assert.match(teamPlayersSourceRaw, /status-not-submitted/);
  assert.match(teamPlayersSourceRaw, /Synced from Payments and Go High Level/);
  assert.doesNotMatch(teamPlayersSourceRaw, /data-onboarding-field="paymentStatus"/);
  assert.match(teamPlayersSourceRaw, /Player Assets/);
  assert.match(teamPlayersSourceRaw, /onboardingAssetActions\(player\)/);
  assert.doesNotMatch(teamPlayersSourceRaw, /"Raw Videos"/);
  assert.match(teamPlayersSourceRaw, /CV Status/);
  assert.match(teamPlayersSourceRaw, /data-cv-status-option/);
  assert.match(teamPlayersSourceRaw, /data-cv-mark-complete/);
  assert.match(teamPlayersSourceRaw, /player\?\.gmailCvUrl \|\| player\?\.cvUrl/);
  assert.match(teamPlayersSourceRaw, /onboardingAssetEye\(cvUrl, "CV"\)/);
  assert.match(teamPlayersSourceRaw, /Own CV/);
  assert.doesNotMatch(teamPlayersSourceRaw, /✓ Complete/);
  assert.match(teamPlayersSourceRaw, /onboarding-video-status-readonly/);
  assert.match(teamPlayersSourceRaw, /data-video-admin-approve/);
  assert.match(teamPlayersSourceRaw, /data-video-workflow-state/);
  assert.match(teamPlayersSourceRaw, /if \(reviewActions\)/);
  assert.match(teamPlayersSourceRaw, /onboarding-video-workflow is-admin-review/);
  assert.match(teamPlayersSourceRaw, /vh_in_progress/);
  assert.match(teamPlayersSourceRaw, /vh_delivered/);
  assert.match(teamPlayersSourceRaw, /vh_revisions/);
  assert.match(teamPlayersSourceRaw, /vh_completed/);
  assert.doesNotMatch(teamPlayersHtmlRaw, /Video workflow &amp; GHL status guide/);
  assert.match(stylesRaw, /onboarding-status-select/);
  assert.match(workerSourceRaw, /teamPlayerVideoWorkflowAction/);
  assert.match(workerSourceRaw, /vh_revision_required_for_approval/);
  assert.match(workerSourceRaw, /vh_ready_delivery/);
  assert.match(stylesRaw, /onboarding-cv-icon/);
  assert.match(stylesRaw, /onboarding-cv-status-popover/);
  assert.match(stylesRaw, /background: #050505/);
  assert.match(teamPlayersSourceRaw, /Video Editor/);
  assert.match(teamPlayersSourceRaw, /onboardingVideoEditor\(player\)/);
  assert.doesNotMatch(teamPlayersSourceRaw, /onboardingPaymentFilter/);
  assert.doesNotMatch(teamPlayersSourceRaw, /onboardingEditorFilter/);
  assert.doesNotMatch(teamPlayersSourceRaw, /onboardingColumnFilter/);
  assert.match(teamPlayersHtmlRaw, /id="teamPlayerSearchField"/);
  assert.match(teamPlayersHtmlRaw, /value="passportCountry" selected>Passport Country/);
  assert.match(teamPlayersHtmlRaw, /value="partners">Partners/);
  assert.match(teamPlayersHtmlRaw, /value="window">Window/);
  assert.match(teamPlayersHtmlRaw, /value="visa">Visa/);
  assert.match(teamPlayersSourceRaw, /let searchField = "passportCountry"/);
  assert.match(teamPlayersSourceRaw, /ACTIVE_SEARCH_FIELDS/);
  assert.match(teamPlayersSourceRaw, /value: "passportCountry", label: "Passport Country"/);
  assert.match(teamPlayersSourceRaw, /value: "partners", label: "Partners"/);
  assert.match(teamPlayersSourceRaw, /value: "window", label: "Window"/);
  assert.match(teamPlayersSourceRaw, /value: "visa", label: "Visa"/);
  assert.match(teamPlayersSourceRaw, /DEFAULT_SEARCH_FIELDS/);
  assert.match(teamPlayersSourceRaw, /value: "playerName", label: "Player's name"/);
  assert.match(teamPlayersSourceRaw, /value: "paymentStatus", label: "Payment status"/);
  assert.match(teamPlayersSourceRaw, /value: "videoEditor", label: "Video editor"/);
  assert.match(teamPlayersSourceRaw, /workflow === "active" \? ACTIVE_SEARCH_FIELDS : DEFAULT_SEARCH_FIELDS/);
  assert.match(teamPlayersSourceRaw, /searchField === "passportCountry"/);
  assert.match(teamPlayersSourceRaw, /searchField === "partners"/);
  assert.match(teamPlayersSourceRaw, /searchField === "window"/);
  assert.match(teamPlayersSourceRaw, /searchField === "visa"/);
  assert.match(stylesRaw, /team-player-search-field/);
  assert.match(stylesRaw, /paused-player-note/);
  assert.match(teamPlayersSourceRaw, /paused \? "Notes" : "Partners"/);
  assert.match(teamPlayersSourceRaw, /player\.pauseReason \|\| "—"/);
  assert.match(partnerPlayersSourceRaw, /!isPausedPlayer\(player\)/);
  assert.match(partnerPlayerProfileSourceRaw, /!item\.programPaused/);
  assert.match(workerSourceRaw, /isPlayerPausedForPartner/);
  assert.doesNotMatch(teamPlayersHtmlRaw, /onboardingQuickFilters/);
  assert.match(teamPlayersSourceRaw, /videoReviewUrl\(player, current\)/);
  assert.match(teamPlayersSourceRaw, /revisionReviewUrl/);
  assert.match(workerSourceRaw, /Assigned Editor/);
  assert.match(workerSourceRaw, /Video Review Link/);
  assert.match(workerSourceRaw, /Revisions Review Link/);
  assert.match(stylesRaw, /onboarding-final-video-cell \.status::before/);
  assert.match(stylesRaw, /border-color: transparent/);
  assert.match(teamPlayersSourceRaw, /Final Video/);

  // Completing onboarding requires a recorded full-payment status. Partial
  // payment and a missing payment status must both be blocked before the GHL
  // shortlist completion tag can be added.
  contact.tags = [];
  lastTagUpdate = null;
  const paymentGuardOverlay = await kv.get("player:contact-1:overlay", "json") || {};
  await kv.put("player:contact-1:overlay", JSON.stringify({ ...paymentGuardOverlay, paymentStatus: "split" }));
  const partialPaymentCompleteResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ action: "shortlist-complete" })
  }), env, ctx);
  assert.equal(partialPaymentCompleteResponse.status, 409);
  assert.equal((await partialPaymentCompleteResponse.json()).error, "The player must be fully paid before completing the onboarding process.");
  assert.equal(lastTagUpdate, null);
  assert.equal(contact.tags.includes("shortlist_completed"), false);

  await kv.put("player:contact-1:overlay", JSON.stringify({ ...paymentGuardOverlay, paymentStatus: "" }));
  const missingPaymentCompleteResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ action: "shortlist-complete" })
  }), env, ctx);
  assert.equal(missingPaymentCompleteResponse.status, 409);
  assert.equal((await missingPaymentCompleteResponse.json()).error, "Payment status must be updated before completing the onboarding process.");
  assert.equal(lastTagUpdate, null);
  assert.equal(contact.tags.includes("shortlist_completed"), false);

  // A full-payment status allows onboarding completion and adds the canonical
  // shortlist_completed GHL tag. The front end also persists shortlistComplete
  // into the local cache so the player disappears from Onboarding immediately.
  await kv.put("player:contact-1:overlay", JSON.stringify({ ...paymentGuardOverlay, paymentStatus: "Full" }));
  const shortlistCompleteResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ action: "shortlist-complete" })
  }), env, ctx);
  assert.equal(shortlistCompleteResponse.status, 200);
  assert.deepEqual(lastTagUpdate, { method: "POST", tags: ["shortlist_completed"] });
  assert.equal(contact.tags.includes("shortlist_completed"), true);
  assert.match(teamPlayersSourceRaw, /Payment status must be updated before completing the onboarding process\./);
  assert.match(teamPlayersSourceRaw, /The player must be fully paid before completing the onboarding process\./);
  assert.match(teamPlayersSourceRaw, /hydrateData\(data\)/);

  // The Payments page auto-lists only current Onboarding players. Extra GHL
  // contacts can be added manually, but only remain listed for 48 hours.
  assert.match(teamPaymentsHtmlRaw, />Payments</);
  assert.match(teamPaymentsHtmlRaw, /id="paymentsAddPlayerButton"/);
  assert.match(teamPaymentsHtmlRaw, />Paid</);
  assert.match(teamPaymentsHtmlRaw, />Remaining</);
  assert.match(teamPaymentsHtmlRaw, />Notes<\/th>/);
  assert.match(teamPaymentsHtmlRaw, />Program<\/th>/);
  assert.match(teamPaymentsHtmlRaw, />Window<\/th>/);
  assert.match(teamPaymentsHtmlRaw, /id="paymentsTableTopScrollbar"/);
  assert.match(teamPaymentsHtmlRaw, />Follow-up \/ Reminder<\/th>/);
  assert.match(teamPaymentsHtmlRaw, /id="paymentsListSearchButton"/);
  assert.match(teamPaymentsHtmlRaw, /id="paymentsDueReminderButton"/);
  assert.match(teamPaymentsHtmlRaw, /id="paymentsDueReminderPanel"/);
  assert.match(teamPaymentsHtmlRaw, /Due Today 0 · Due in 3 Days 0/);
  assert.doesNotMatch(teamPaymentsHtmlRaw, /<h2>Player Payments<\/h2>/);
  assert.doesNotMatch(teamPaymentsHtmlRaw, /Players currently in Onboarding are included automatically/);
  assert.match(teamPaymentsSourceRaw, /Due Today \${dueToday\.length} · Due in 3 Days \${dueInThreeDays\.length}/);
  assert.match(teamPaymentsSourceRaw, /namesForDate\(today\)/);
  assert.match(teamPaymentsSourceRaw, /namesForDate\(inThreeDays\)/);
  assert.doesNotMatch(teamPaymentsHtmlRaw, /<th>Payment Status<\/th>/);
  assert.match(teamPaymentsSourceRaw, /type="date"/);
  assert.match(teamPaymentsSourceRaw, /data-remove-payment-player/);
  assert.match(teamPaymentsSourceRaw, /Mark as fully paid/);
  assert.match(teamPaymentsSourceRaw, /player-video-review-action payments-mark-paid-button/);
  assert.doesNotMatch(teamPaymentsSourceRaw, /data-tooltip="Remove"/);
  assert.match(teamPaymentsSourceRaw, /paymentActionIcon\("check"\)/);
  assert.match(teamPaymentsSourceRaw, /paymentActionIcon\("remove"\)/);
  assert.match(teamPaymentsSourceRaw, /placeholder="e.g. USD 500"/);
  assert.match(teamPaymentsSourceRaw, /data-payment-field="notes"/);
  assert.match(teamPaymentsSourceRaw, /data-payment-field="program"/);
  assert.match(teamPaymentsSourceRaw, /data-payment-field="window"/);
  assert.match(teamPaymentsSourceRaw, />Single<\/option>/);
  assert.match(teamPaymentsSourceRaw, />Double<\/option>/);
  assert.doesNotMatch(teamPaymentsSourceRaw, /<option value=""[^>]*>Select<\/option>/);
  assert.match(teamPaymentsSourceRaw, /function paymentWindowValue\(entry\)/);
  assert.match(teamPaymentsSourceRaw, />Pro-Pathway<\/option>/);
  assert.match(teamPaymentsSourceRaw, />VHS<\/option>/);
  assert.match(teamPaymentsSourceRaw, /Program needs to be selected before marking the player as fully paid\./);
  assert.doesNotMatch(teamPaymentsSourceRaw, /data-payment-field="playerNotes"/);
  assert.match(workerSourceRaw, /if \(program === "pro_pathway"\) return "pro_pathway"/);
  assert.match(workerSourceRaw, /proPathwayPaymentContactIds/);
  assert.match(workerSourceRaw, /next\.program === "pro_pathway"/);
  assert.match(workerSourceRaw, /addedToOnboarding/);
  assert.match(workerSourceRaw, /if \(program === "vhs"\) return "vh_payment_success"/);
  assert.match(workerSourceRaw, /if \(!raw \|\| raw === "single"\) return "single"/);
  assert.match(workerSourceRaw, /player\.window = normalizePaymentWindow\(player\.window\) \|\| "single"/);
  assert.match(teamPaymentsSourceRaw, /const subtitle = \[player\.email, player\.phone\]/);
  assert.match(teamPaymentsSourceRaw, /\/team\/api\/payments\/search/);
  assert.match(teamPaymentsSourceRaw, /player\.shortlistComplete/);
  assert.match(teamPaymentsSourceRaw, /bootstrap\?\.data\?\.completedPlayers/);
  assert.match(teamPaymentsSourceRaw, /\.filter\(\(player\) => player\?\.id && !player\.shortlistComplete\)/);
  assert.match(teamPaymentsSourceRaw, /shortlistCompletedContactIds/);
  assert.match(teamPaymentsSourceRaw, /\/team\/api\/payments\/verify-onboarding/);
  assert.match(teamPaymentsSourceRaw, /verifiedOnboardingIds/);
  assert.match(workerSourceRaw, /teamPaymentsVerifyOnboarding/);
  assert.match(workerSourceRaw, /PAYMENTS_MANUAL_ADD_WINDOW_MS = 48 \* 60 \* 60 \* 1000/);
  assert.match(workerSourceRaw, /manualAddedAt: now/);
  assert.match(teamPaymentsSourceRaw, /function manualPaymentAddedAtMs\(player\)/);
  assert.match(teamPaymentsSourceRaw, /const aManualAddedAt = manualPaymentAddedAtMs\(a\);[\s\S]*const bManualAddedAt = manualPaymentAddedAtMs\(b\);[\s\S]*return bManualAddedAt - aManualAddedAt/);
  assert.match(workerSourceRaw, /contactAddedAt: stringValue\(contact\.dateAdded/);
  assert.match(stylesRaw, /a\[href="payments\.html"\]::before/);
  assert.match(stylesRaw, /payments-amount-input[\s\S]*border: 0 !important/);
  assert.match(stylesRaw, /payments-amount-input[\s\S]*box-shadow: none !important/);
  assert.match(stylesRaw, /player-advanced-filter-field input,[\s\S]*background: #1b1b1b;[\s\S]*border: 0 !important/);
  assert.match(stylesRaw, /payments-actions \.player-video-review-action/);
  assert.match(stylesRaw, /onboarding-player-row \.status::before/);
  assert.match(stylesRaw, /onboarding-payment-status-pill::before/);
  assert.match(stylesRaw, /onboarding-shortlist-status::before/);
  assert.match(teamPlayersHtmlRaw, /href="payments\.html">Payments<\/a>/);

  const paymentsInitialResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(paymentsInitialResponse.status, 200);
  const paymentsInitial = await paymentsInitialResponse.json();
  assert.equal(paymentsInitial.success, true);
  assert.equal(paymentsInitial.shortlistCompletedContactIds.includes("contact-1"), true);

  // Payments must verify the full GHL contact before showing a bootstrap player.
  // This catches the production case where /contacts/search omits a newly-added
  // shortlist completion tag from its summary response.
  omitSearchTags = true;
  const verifyOnboardingResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/verify-onboarding", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ contactIds: ["contact-1"] })
  }), env, ctx);
  assert.equal(verifyOnboardingResponse.status, 200);
  const verifiedOnboarding = await verifyOnboardingResponse.json();
  assert.deepEqual(verifiedOnboarding.contacts[0], {
    id: "contact-1",
    onboarding: false,
    shortlistComplete: true,
    found: true
  });
  omitSearchTags = false;

  // Both accepted GHL shortlist completion tags remove a contact from Payments.
  // Search must not offer the contact again, and the add endpoint must enforce
  // the same rule even if called directly.
  manualContact.tags = ["Shortlist_complete"];
  omitSearchTags = true;
  const completedPaymentsSearchResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/search?q=manual", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(completedPaymentsSearchResponse.status, 200);
  assert.equal((await completedPaymentsSearchResponse.json()).contacts.length, 0);
  const completedPaymentsAddResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ contactId: "contact-manual" })
  }), env, ctx);
  assert.equal(completedPaymentsAddResponse.status, 409);
  assert.match((await completedPaymentsAddResponse.json()).error, /Shortlist_complete or Shortlist_completed/);
  omitSearchTags = false;
  manualContact.tags = [];
  contact.tags = [];

  const paymentsSearchResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/search?q=manual", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(paymentsSearchResponse.status, 200);
  const paymentsSearch = await paymentsSearchResponse.json();
  assert.equal(paymentsSearch.contacts[0].id, "contact-manual");
  assert.equal(paymentsSearch.contacts[0].name, "Manual Payment Player");

  const addManualPaymentResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ contactId: "contact-manual" })
  }), env, ctx);
  assert.equal(addManualPaymentResponse.status, 200);
  const addedManualPayment = await addManualPaymentResponse.json();
  assert.equal(addedManualPayment.contact.id, "contact-manual");
  assert.equal(addedManualPayment.contact.contactType, "Lead");
  assert.ok(addedManualPayment.entry.manualAddedAt);
  assert.equal(addedManualPayment.addedToOnboarding, true);

  const manualOnboardingBootstrapResponse = await worker.fetch(new Request("https://portal.example.com/team/api/bootstrap?fresh=1", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(manualOnboardingBootstrapResponse.status, 200);
  const manualOnboardingBootstrap = await manualOnboardingBootstrapResponse.json();
  assert.equal(manualOnboardingBootstrap.data.players.some((player) => player.id === "contact-manual"), true);

  // Selecting Pro-Pathway in Payments must itself register the contact for
  // Player Portal > Onboarding, even if the contact is a non-Customer lead.
  const proPathwayLedger = await kv.get("payments:ledger:v1", "json");
  delete proPathwayLedger.onboardingContactIds["contact-manual"];
  await kv.put("payments:ledger:v1", JSON.stringify(proPathwayLedger));
  const proPathwayPatchResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-manual", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ program: "pro_pathway" })
  }), env, ctx);
  assert.equal(proPathwayPatchResponse.status, 200);
  const proPathwayPatch = await proPathwayPatchResponse.json();
  assert.equal(proPathwayPatch.addedToOnboarding, true);
  const proPathwayLedgerAfter = await kv.get("payments:ledger:v1", "json");
  assert.ok(proPathwayLedgerAfter.onboardingContactIds["contact-manual"]);
  const proPathwayVerify = await (await worker.fetch(new Request("https://portal.example.com/team/api/payments/verify-onboarding", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ contactIds: ["contact-manual"] })
  }), env, ctx)).json();
  assert.equal(proPathwayVerify.contacts[0].onboarding, true);

  // Manual additions remain in Payments for 48 hours. After that they disappear
  // unless they are part of the current Onboarding list supplied by the portal.
  const manualLedger = await kv.get("payments:ledger:v1", "json");
  const stillRecentManualAddedAt = new Date(Date.now() - (25 * 60 * 60 * 1000)).toISOString();
  manualLedger.entries["contact-manual"].manualAddedAt = stillRecentManualAddedAt;
  manualLedger.manualContacts["contact-manual"].manualAddedAt = stillRecentManualAddedAt;
  await kv.put("payments:ledger:v1", JSON.stringify(manualLedger));
  const recentManualPayments = await (await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(recentManualPayments.manualContacts.some((item) => item.id === "contact-manual"), true);

  const expiredManualAddedAt = new Date(Date.now() - (49 * 60 * 60 * 1000)).toISOString();
  manualLedger.entries["contact-manual"].manualAddedAt = expiredManualAddedAt;
  manualLedger.manualContacts["contact-manual"].manualAddedAt = expiredManualAddedAt;
  await kv.put("payments:ledger:v1", JSON.stringify(manualLedger));
  const expiredManualPayments = await (await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(expiredManualPayments.manualContacts.some((item) => item.id === "contact-manual"), false);

  const refreshManualPaymentResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ contactId: "contact-manual" })
  }), env, ctx);
  assert.equal(refreshManualPaymentResponse.status, 200);
  const refreshedManualPayment = await refreshManualPaymentResponse.json();
  assert.ok(Date.parse(refreshedManualPayment.entry.manualAddedAt) > Date.parse(expiredManualAddedAt));

  const manualAmountResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-manual", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ paid: "USD 750.50", remaining: "PHP 249.50", notes: "Follow up after payday", program: "vhs", window: "double", followUpDate: "2026-10-15" })
  }), env, ctx);
  assert.equal(manualAmountResponse.status, 200);
  const manualAmount = await manualAmountResponse.json();
  assert.equal(manualAmount.entry.paid, "USD 750.50");
  assert.equal(manualAmount.entry.remaining, "PHP 249.50");
  assert.equal(manualAmount.entry.notes, "Follow up after payday");
  assert.equal(manualAmount.entry.program, "vhs");
  assert.equal(manualAmount.entry.window, "double");
  assert.equal(manualAmount.entry.followUpDate, "2026-10-15");
  const windowOverlay = await kv.get("player:contact-manual:overlay", "json");
  assert.equal(windowOverlay.window, "double");

  const windowBootstrapResponse = await worker.fetch(new Request("https://portal.example.com/team/api/bootstrap?fresh=1", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(windowBootstrapResponse.status, 200);
  const windowBootstrap = await windowBootstrapResponse.json();
  assert.equal(windowBootstrap.data.players.find((player) => player.id === "contact-manual")?.window, "double");

  const invalidWindowResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-manual", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ window: "triple" })
  }), env, ctx);
  assert.equal(invalidWindowResponse.status, 400);
  assert.match((await invalidWindowResponse.json()).error, /Window must be Single or Double/);

  const invalidCurrencyResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-manual", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ paid: "USD five hundred" })
  }), env, ctx);
  assert.equal(invalidCurrencyResponse.status, 400);

  const invalidReminderResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-manual", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ followUpDate: "2026-02-31" })
  }), env, ctx);
  assert.equal(invalidReminderResponse.status, 400);

  const removeManualPaymentResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-manual", {
    method: "DELETE",
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(removeManualPaymentResponse.status, 200);
  assert.equal((await removeManualPaymentResponse.json()).excluded, false);

  const paymentsAfterManualRemove = await (await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(paymentsAfterManualRemove.manualContacts.some((item) => item.id === "contact-manual"), false);

  const reAddManualPaymentResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ contactId: "contact-manual" })
  }), env, ctx);
  assert.equal(reAddManualPaymentResponse.status, 200);

  const restoreManualAmountResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-manual", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ paid: "USD 750.50", remaining: "PHP 249.50", notes: "Follow up after payday", program: "vhs", window: "double", followUpDate: "2026-10-15" })
  }), env, ctx);
  assert.equal(restoreManualAmountResponse.status, 200);

  const partialOverlayBeforePayment = await kv.get("player:contact-1:overlay", "json") || {};
  await kv.put("player:contact-1:overlay", JSON.stringify({ ...partialOverlayBeforePayment, paymentStatus: "Partially paid" }));
  const contactPaymentField = contact.customFields.find((item) => item.id === "payment");
  contactPaymentField.value = "Partially paid";

  const removePortalPaymentResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-1", {
    method: "DELETE",
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(removePortalPaymentResponse.status, 200);
  assert.equal((await removePortalPaymentResponse.json()).excluded, true);

  const paymentsAfterPortalRemove = await (await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(paymentsAfterPortalRemove.excludedContactIds.includes("contact-1"), true);

  const reAddPortalPaymentResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ contactId: "contact-1" })
  }), env, ctx);
  assert.equal(reAddPortalPaymentResponse.status, 200);

  const paymentsAfterPortalReAdd = await (await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(paymentsAfterPortalReAdd.excludedContactIds.includes("contact-1"), false);

  lastTagUpdate = null;
  const missingProgramFullyPaidResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-1/fully-paid", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ program: "" })
  }), env, ctx);
  assert.equal(missingProgramFullyPaidResponse.status, 400);
  assert.equal((await missingProgramFullyPaidResponse.json()).error, "Program needs to be selected before marking the player as fully paid.");
  assert.equal(lastTagUpdate, null);

  const portalAmountResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ paid: "USD 1,250.00", remaining: "USD 500.00", notes: "Portal payment note", program: "pro_pathway", followUpDate: "2026-10-20" })
  }), env, ctx);
  assert.equal(portalAmountResponse.status, 200);
  lastContactUpdate = null;

  const fullyPaidResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-1/fully-paid", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ program: "pro_pathway" })
  }), env, ctx);
  assert.equal(fullyPaidResponse.status, 200);
  const fullyPaid = await fullyPaidResponse.json();
  assert.equal(fullyPaid.paymentStatus, "Fully paid");
  assert.equal(fullyPaid.entry.paid, "USD 1,250.00");
  assert.equal(fullyPaid.entry.remaining, "USD 0");
  assert.equal(fullyPaid.entry.program, "pro_pathway");
  assert.equal(fullyPaid.programTag, "pro_pathway");
  assert.deepEqual(lastTagUpdate, { method: "POST", tags: ["pro_pathway"] });
  assert.deepEqual(lastContactUpdate.customFields, [{ id: "payment", value: "Fully paid" }]);
  assert.equal((await kv.get("player:contact-1:overlay", "json")).paymentStatus, "Fully paid");

  // Staff notifications are shared across the team, personalized for the actor,
  // and retain per-staff unread state.
  const selfNotificationsResponse = await worker.fetch(new Request("https://portal.example.com/team/api/notifications", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(selfNotificationsResponse.status, 200);
  const selfNotifications = await selfNotificationsResponse.json();
  const paidNotification = selfNotifications.notifications.find((item) => item.type === "payment-fully-paid");
  assert.ok(paidNotification);
  assert.equal(paidNotification.unread, true);
  assert.equal(
    paidNotification.message,
    "You have marked Test Player as fully paid under Payments. This player will be under Onboarding and marked as fully paid."
  );

  const nowSeconds = Math.floor(Date.now() / 1000);
  const otherTeamToken = await signTestSession({
    sub: "other.staff@example.com",
    email: "other.staff@example.com",
    name: "Other Staff",
    role: "team",
    source: "hub",
    iat: nowSeconds,
    exp: nowSeconds + 3600
  });
  const otherTeamCookie = `__Host-fxp_player_session=${otherTeamToken}`;
  const otherNotifications = await (await worker.fetch(new Request("https://portal.example.com/team/api/notifications", {
    headers: { Cookie: otherTeamCookie }
  }), env, ctx)).json();
  const otherPaidNotification = otherNotifications.notifications.find((item) => item.id === paidNotification.id);
  assert.equal(
    otherPaidNotification.message,
    "Mai Murakami has marked Test Player as fully paid under Payments. This player will be under Onboarding and marked as fully paid."
  );
  assert.equal(otherPaidNotification.unread, true);

  const readNotificationResponse = await worker.fetch(new Request("https://portal.example.com/team/api/notifications/read", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ ids: [paidNotification.id] })
  }), env, ctx);
  assert.equal(readNotificationResponse.status, 200);
  const readNotificationResult = await readNotificationResponse.json();
  assert.equal(readNotificationResult.success, true);
  const selfNotificationsAfterRead = await (await worker.fetch(new Request("https://portal.example.com/team/api/notifications", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(selfNotificationsAfterRead.notifications.find((item) => item.id === paidNotification.id).unread, false);

  const unreadNotificationResponse = await worker.fetch(new Request("https://portal.example.com/team/api/notifications/state", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ ids: [paidNotification.id], action: "unread" })
  }), env, ctx);
  assert.equal(unreadNotificationResponse.status, 200);
  const selfNotificationsAfterUnread = await (await worker.fetch(new Request("https://portal.example.com/team/api/notifications", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(selfNotificationsAfterUnread.notifications.find((item) => item.id === paidNotification.id).unread, true);

  const reReadNotificationResponse = await worker.fetch(new Request("https://portal.example.com/team/api/notifications/state", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ ids: [paidNotification.id], action: "read" })
  }), env, ctx);
  assert.equal(reReadNotificationResponse.status, 200);

  const deleteNotificationResponse = await worker.fetch(new Request("https://portal.example.com/team/api/notifications/state", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ ids: [paidNotification.id], action: "delete" })
  }), env, ctx);
  assert.equal(deleteNotificationResponse.status, 200);
  const selfNotificationsAfterDelete = await (await worker.fetch(new Request("https://portal.example.com/team/api/notifications", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  assert.equal(selfNotificationsAfterDelete.notifications.some((item) => item.id === paidNotification.id), false);
  const otherNotificationsAfterSelfDelete = await (await worker.fetch(new Request("https://portal.example.com/team/api/notifications", {
    headers: { Cookie: otherTeamCookie }
  }), env, ctx)).json();
  assert.equal(otherNotificationsAfterSelfDelete.notifications.some((item) => item.id === paidNotification.id), true);

  // Fully paid can be reversed for 24 hours. The undo restores the prior
  // payment status and remaining amount in both GHL and the portal overlay.
  lastContactUpdate = null;
  const undoFullyPaidResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-1/undo-fully-paid", {
    method: "POST",
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(undoFullyPaidResponse.status, 200);
  const undonePayment = await undoFullyPaidResponse.json();
  assert.equal(undonePayment.paymentStatus, "Partially paid");
  assert.equal(undonePayment.entry.remaining, "USD 500.00");
  assert.equal(undonePayment.entry.fullyPaidAt, undefined);
  assert.deepEqual(lastContactUpdate.customFields, [{ id: "payment", value: "Partially paid" }]);
  assert.equal((await kv.get("player:contact-1:overlay", "json")).paymentStatus, "Partially paid");

  const undoNotifications = await (await worker.fetch(new Request("https://portal.example.com/team/api/notifications", {
    headers: { Cookie: hubCookie }
  }), env, ctx)).json();
  const undoNotification = undoNotifications.notifications.find((item) => item.type === "payment-fully-paid-undone");
  assert.ok(undoNotification);
  assert.equal(
    undoNotification.message,
    "You have reversed the fully paid status for Test Player under Payments. The previous payment status was restored."
  );

  // Mark it fully paid again so later workflow checks still exercise the fully-paid state.
  const fullyPaidAgainResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-1/fully-paid", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ program: "pro_pathway" })
  }), env, ctx);
  assert.equal(fullyPaidAgainResponse.status, 200);
  assert.equal((await fullyPaidAgainResponse.json()).paymentStatus, "Fully paid");

  const removeFullyPaidResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments/contact-1", {
    method: "DELETE",
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(removeFullyPaidResponse.status, 200);
  assert.equal((await removeFullyPaidResponse.json()).excluded, true);

  const paymentsLedgerResponse = await worker.fetch(new Request("https://portal.example.com/team/api/payments", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  const paymentsLedger = await paymentsLedgerResponse.json();
  assert.equal(paymentsLedger.manualContacts.some((item) => item.id === "contact-manual"), true);
  assert.equal(paymentsLedger.entries.find((item) => item.id === "contact-manual").remaining, "PHP 249.50");
  assert.equal(paymentsLedger.entries.find((item) => item.id === "contact-manual").notes, "Follow up after payday");
  assert.equal(paymentsLedger.entries.find((item) => item.id === "contact-manual").program, "vhs");
  assert.equal(paymentsLedger.entries.find((item) => item.id === "contact-manual").followUpDate, "2026-10-15");

  const paymentsSyncedBootstrapResponse = await worker.fetch(new Request("https://portal.example.com/team/api/bootstrap?fresh=1", {
    headers: { Cookie: hubCookie }
  }), env, ctx);
  assert.equal(paymentsSyncedBootstrapResponse.status, 200);
  const paymentsSyncedBootstrap = await paymentsSyncedBootstrapResponse.json();
  assert.equal(paymentsSyncedBootstrap.data.players.find((player) => player.id === "contact-1").paymentStatus, "Fully paid");
  assert.equal(paymentsLedger.excludedContactIds.includes("contact-1"), true);
  assert.equal(paymentsSyncedBootstrap.data.players.some((player) => player.id === "contact-manual"), true);

  // Partner access uses the same signed session format as the portal. Cedric is
  // the existing assigned partner on contact-1, so the player should disappear
  // from Cedric's bootstrap while paused and return when unpaused.
  const partnerSession = await signTestSession({
    role: "partner",
    sub: "contact-1",
    email: "cedric@futxperform.com",
    exp: Math.floor(Date.now() / 1000) + 3600
  });
  const partnerCookie = `__Host-fxp_player_session=${partnerSession}`;

  // Active players can be paused with a required reason. The Worker must add
  // the GHL pause tag and return the state expected by the portal UI.
  contact.tags = ["shortlist_completed"];
  lastTagUpdate = null;
  const pauseResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ action: "pause", reason: "Player requested a temporary pause." })
  }), env, ctx);
  assert.equal(pauseResponse.status, 200);
  const paused = await pauseResponse.json();
  assert.equal(paused.success, true);
  assert.equal(paused.playerStatus, "Pause");
  assert.equal(paused.pauseReason, "Player requested a temporary pause.");
  assert.deepEqual(lastTagUpdate, { method: "POST", tags: ["program_paused"] });
  assert.equal(contact.tags.includes("program_paused"), true);
  const pauseOverlay = await kv.get("player:contact-1:overlay", "json");
  assert.ok(pauseOverlay.pauseStartedAt);
  assert.equal(pauseOverlay.pauseReason, "Player requested a temporary pause.");
  assert.deepEqual(contact.customFields.find((field) => field.id === "partner")?.value, ["Cedric"]);

  const pausedPartnerBootstrapResponse = await worker.fetch(new Request("https://portal.example.com/partner/api/bootstrap", {
    headers: { Cookie: partnerCookie }
  }), env, ctx);
  assert.equal(pausedPartnerBootstrapResponse.status, 200);
  const pausedPartnerBootstrap = await pausedPartnerBootstrapResponse.json();
  assert.equal(pausedPartnerBootstrap.session.partnerName, "Cedric");
  assert.equal(pausedPartnerBootstrap.data.players.length, 0);

  const unpauseResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ action: "unpause" })
  }), env, ctx);
  assert.equal(unpauseResponse.status, 200);
  assert.equal((await unpauseResponse.json()).playerStatus, "Active");
  assert.deepEqual(lastTagUpdate, { method: "DELETE", tags: ["program_paused"] });
  const resumedOverlay = await kv.get("player:contact-1:overlay", "json");
  assert.equal(resumedOverlay.pauseStartedAt, "");
  assert.equal(resumedOverlay.pauseReason, "");
  assert.deepEqual(contact.customFields.find((field) => field.id === "partner")?.value, ["Cedric"]);
  assert.equal(resumedOverlay.pauseHistory.length, 1);
  assert.equal(resumedOverlay.pauseHistory[0].reason, "Player requested a temporary pause.");

  const resumedPartnerBootstrapResponse = await worker.fetch(new Request("https://portal.example.com/partner/api/bootstrap", {
    headers: { Cookie: partnerCookie }
  }), env, ctx);
  assert.equal(resumedPartnerBootstrapResponse.status, 200);
  const resumedPartnerBootstrap = await resumedPartnerBootstrapResponse.json();
  assert.equal(resumedPartnerBootstrap.data.players.length, 1);
  assert.equal(resumedPartnerBootstrap.data.players[0].id, "contact-1");

  const partnerOwnCvResponse = await worker.fetch(new Request("https://portal.example.com/partner/api/files/own-cv%3Acontact-1", {
    headers: { Cookie: partnerCookie }
  }), env, ctx);
  assert.equal(partnerOwnCvResponse.status, 200);
  assert.equal(partnerOwnCvResponse.headers.get("content-type"), "application/pdf");

  const partnerReceiptResponse = await worker.fetch(new Request("https://portal.example.com/partner/api/files/payment-receipt%3Acontact-1", {
    headers: { Cookie: partnerCookie }
  }), env, ctx);
  assert.equal(partnerReceiptResponse.status, 404);

  // Completing a player removes their stored bi-weekly responses from the
  // Cloudflare overlay so completed records do not keep consuming KV storage.
  const beforeProgrammeComplete = await kv.get("player:contact-1:overlay", "json") || {};
  await kv.put("player:contact-1:overlay", JSON.stringify({
    ...beforeProgrammeComplete,
    biweeklyResponses: [{
      dueDate: "2026-09-16",
      respondedAt: "2026-09-16T08:30:00Z",
      physicalRating: 8,
      motivationRating: 8
    }]
  }));
  contact.tags = ["shortlist_completed"];
  lastTagUpdate = null;
  const programmeCompleteResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ action: "complete" })
  }), env, ctx);
  assert.equal(programmeCompleteResponse.status, 200);
  assert.deepEqual(lastTagUpdate, { method: "POST", tags: ["program_completed"] });
  const completedOverlay = await kv.get("player:contact-1:overlay", "json");
  assert.equal(Object.prototype.hasOwnProperty.call(completedOverlay, "biweeklyResponses"), false);

  // Completed players can be renewed from the team portal. Renewal removes
  // the GHL completion tag so the player returns to the active workflow.
  contact.tags = ["shortlist_complete", "program_complete"];
  lastTagUpdate = null;
  const renewResponse = await worker.fetch(new Request("https://portal.example.com/team/api/player/contact-1/workflow", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: hubCookie },
    body: JSON.stringify({ action: "renew" })
  }), env, ctx);
  assert.equal(renewResponse.status, 200);
  const renewed = await renewResponse.json();
  assert.equal(renewed.success, true);
  assert.equal(renewed.action, "renew");
  assert.deepEqual(lastTagUpdate, { method: "DELETE", tags: ["program_complete"] });
  assert.equal(contact.tags.includes("program_complete"), false);
  assert.match(teamPlayersSourceRaw, />Renew Player<\/button>/);
  assert.match(teamPlayersSourceRaw, /data-player-workflow-action="renew"/);

  // Changing the built-in GHL Contact Type immediately removes portal eligibility.
  contact.type = "Lead";
  sentEmail = null;
  const leadResponse = await worker.fetch(new Request("https://portal.example.com/api/auth/player/request", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.3" },
    body: JSON.stringify({ email: "player@example.com" })
  }), env, ctx);
  assert.equal(leadResponse.status, 202);
  assert.equal(sentEmail, null);

  // A check-in opens one day before its scheduled bi-weekly date. The
  // previous unanswered check-in becomes Missed / Not fulfilled on that same
  // day, so players cannot keep submitting old periods indefinitely.
  const schedulePlayer = {
    programStartDate: "2026-08-20",
    playerStatus: "Active",
    biweeklyResponses: []
  };
  const scheduleConfig = { enabled: true, anchorDate: "2026-08-05" };
  const sep14Pending = dataStore.getPendingBiweeklyOccurrences(schedulePlayer, scheduleConfig, new Date("2026-09-14T12:00:00"));
  assert.equal(sep14Pending.length, 1);
  assert.equal(sep14Pending[0].dueDate, "2026-09-02");
  assert.equal(sep14Pending[0].checkinState.status, "overdue");

  const sep15Pending = dataStore.getPendingBiweeklyOccurrences(schedulePlayer, scheduleConfig, new Date("2026-09-15T12:00:00"));
  assert.equal(sep15Pending.length, 1);
  assert.equal(sep15Pending[0].dueDate, "2026-09-16");
  assert.equal(sep15Pending[0].checkinState.status, "ready");
  assert.equal(
    dataStore.getBiweeklyOccurrenceState(schedulePlayer, scheduleConfig, { dueDate: "2026-09-02", response: null }, new Date("2026-09-15T12:00:00")).status,
    "missed"
  );

  const sep29Pending = dataStore.getPendingBiweeklyOccurrences(schedulePlayer, scheduleConfig, new Date("2026-09-29T12:00:00"));
  assert.equal(sep29Pending.length, 1);
  assert.equal(sep29Pending[0].dueDate, "2026-09-30");

  assert.equal(
    dataStore.getBiweeklyOccurrences({ ...schedulePlayer, programCompleted: true }, scheduleConfig, new Date("2026-09-30T12:00:00")).length,
    0
  );


  assert.match(workerSourceRaw, /export class ChatRoom extends DurableObject/);
  assert.match(workerSourceRaw, /this\.ctx\.acceptWebSocket\(server\)/);
  assert.match(workerSourceRaw, /\/api\/chat\/ws/);
  assert.match(workerSourceRaw, /\/partner\/api\/chat\/ws/);
  assert.match(workerSourceRaw, /evaluateMessageAutomationsForContact/);
  assert.match(workerSourceRaw, /const TEAM_CHAT_NAME = "Futxperform Team"/);
  assert.match(workerSourceRaw, /filters:\s*\[\{ field: "type", operator: "eq", value: requiredContactTypeFilter\(env\) \}\]/);
  assert.match(playerOpportunitiesSourceRaw, /You can browse all live opportunities/);
  assert.match(playerOpportunitiesSourceRaw, /Complete your CV first/);
  assert.match(playerOpportunitiesSourceRaw, /Complete your Video Highlights first/);
  assert.doesNotMatch(playerOpportunitiesSourceRaw, /Opportunities locked/);
  assert.match(playerCheckinHtmlRaw, /Bi-Weekly Player Check-In/);
  assert.match(playerCheckinHtmlRaw, /id="matchSummaryWrap" hidden/);
  assert.match(playerCheckinSourceRaw, /matches === "Yes"/);
  assert.match(playerCheckinSourceRaw, /mediaDriveUrl/);
  assert.match(playerCheckinSourceRaw, /This check-in can be submitted until/);
  assert.match(teamPlayerProfileSourceRaw, /Missed \/ Not fulfilled/);
  assert.match(teamPlayerProfileSourceRaw, /state\.canSubmit/);
  assert.match(teamCheckinHtmlRaw, /Needs Attention/);
  assert.match(teamCheckinSourceRaw, /Players flagged on latest check-in/);
  assert.match(teamCheckinSourceRaw, /Injury \/ medical/);
  assert.match(teamCheckinSourceRaw, /Needs support/);
  assert.match(playerProfileSourceRaw, /bestVideos/);
  assert.match(playerProfileSourceRaw, /profile-details-list/);
  assert.match(playerProfileSourceRaw, /profile-detail-label">CV/);
  assert.match(playerProfileSourceRaw, /profile-detail-label">Video/);
  assert.match(playerProfileSourceRaw, /profile-detail-label">Payment Status/);
  assert.match(playerProfileSourceRaw, /profile-detail-label">Status/);
  assert.match(playerProfileSourceRaw, /profile-detail-description profile-detail-plain-value/);
  assert.match(playerProfileSourceRaw, /profile-detail-state">\$\{badge\(player\.cvStatus/);
  assert.match(playerProfileSourceRaw, /profile-detail-state">\$\{badge\(player\.videoStatus/);
  assert.doesNotMatch(playerProfileSourceRaw, /badge\(player\.paymentStatus \|\| "Not recorded"\)/);
  assert.doesNotMatch(playerProfileSourceRaw, /badge\(player\.playerStatus \|\| "Active"\)/);
  assert.match(playerProfileHtmlRaw, /FUTXPERFORM can use these when a partner asks for supporting footage\./);
  assert.match(stylesRaw, /grid-template-columns: 132px minmax\(180px, 1fr\) minmax\(150px, 0\.78fr\)/);
  assert.match(commonSourceRaw, /Available Opportunities/);
  assert.match(commonSourceRaw, /shortlistApproved \|\| player\?\.shortlistComplete/);
  assert.match(commonSourceRaw, /window\.location\.replace\("opportunities\.html"\)/);
  assert.match(workerSourceRaw, /playerOverlay[\s\S]*shortlistApproved/);
  assert.match(workerSourceRaw, /onboardingComplete[\s\S]*\/player\/opportunities\.html/);
  assert.match(teamPlayerProfileSourceRaw, /Player-submitted supporting videos/);
  assert.match(stylesRaw, /a\[href="biweekly-checkins\.html"\]/);

  // Player dashboard now keeps the bi-weekly prompt compact and supports
  // player-owned CV/video routes plus payment-proof review.
  assert.match(playerDashboardHtmlRaw, /id="biweeklyPanel" class="dashboard-checkin-reminder"/);
  assert.doesNotMatch(playerDashboardHtmlRaw, /biweekly-player-card/);
  assert.match(playerDashboardSourceRaw, /id="ownCvForm"/);
  assert.match(playerDashboardSourceRaw, /Assess my CV first/);
  assert.match(playerDashboardSourceRaw, /Use this CV on my profile/);
  assert.match(playerDashboardSourceRaw, /id="ownVideoForm"/);
  assert.match(playerDashboardSourceRaw, /Assess my video first/);
  assert.match(playerDashboardSourceRaw, /Use this video on my profile/);
  assert.match(playerDashboardSourceRaw, /programme includes one video edit/);
  assert.match(playerDashboardSourceRaw, /id="paymentReceiptForm"/);
  assert.match(playerDashboardSourceRaw, /function paymentReceiptMarkup\(player\) \{[\s\S]*if \(isFullyPaid\(player\)\) return "";/);
  assert.match(playerCheckinHtmlRaw, /class="checkin-player-name-value"/);
  assert.doesNotMatch(playerCheckinHtmlRaw, /id="checkinPlayerName" type="text" readonly/);
  assert.match(stylesRaw, /fieldset\.checkin-question \{[\s\S]*padding-top: 22px/);
  assert.match(teamPaymentsHtmlRaw, /id="paymentsReceiptReminderButton"/);
  assert.match(teamPaymentsHtmlRaw, /Receipt sent for approval/);
  assert.match(teamPaymentsSourceRaw, /data-mark-receipt-received/);
  assert.match(teamPaymentsSourceRaw, /paymentReceiptStatus: "Received"/);
  assert.match(cvReviewSourceRaw, /Approve own CV/);
  assert.match(cvReviewSourceRaw, /No replacement PDF is required/);
  assert.match(cvReviewSourceRaw, /For assessment/);
  assert.match(cvReviewSourceRaw, /Form Filled/);
  assert.match(cvReviewSourceRaw, />Open CV<\/a>/);
  assert.match(cvReviewSourceRaw, /\/team\/api\/cv\/gmail\/import/);
  assert.match(cvReviewHtmlRaw, /Connect Gmail/);
  assert.match(cvReviewHtmlRaw, /Import Gmail CVs/);
  assert.match(workerSourceRaw, /\/team\/api\/cv\/gmail\/oauth\/callback/);
  assert.match(workerSourceRaw, /gmail\.googleapis\.com\/gmail\/v1\/users\/me/);
  assert.match(workerSourceRaw, /https:\/\/www\.googleapis\.com\/auth\/gmail\.readonly/);
  assert.match(workerSourceRaw, /player\.cvFormSubmitted \|\| player\.gmailCvUrl/);
  assert.match(playerDashboardSourceRaw, /CV file \(PDF or JPG\)/);
  assert.match(workerSourceRaw, /Your CV must be a PDF or JPG file/);
  assert.match(videoReviewSourceRaw, /Approve own video/);
  assert.match(workerSourceRaw, /partnerFileRoute/);
  assert.match(partnerPlayersSourceRaw, /partnerCvUrl/);
  assert.match(partnerPlayerProfileSourceRaw, /partnerVideoUrl/);

  assert.match(commonSourceRaw, /team-notification-bell/);
  assert.match(commonSourceRaw, /\/team\/api\/notifications\/state/);
  assert.match(commonSourceRaw, /data-notification-action="unread"/);
  assert.match(commonSourceRaw, /data-notification-action="read"/);
  assert.match(commonSourceRaw, /data-notification-action="delete"/);
  assert.match(workerSourceRaw, /teamNotificationsState/);
  assert.match(workerSourceRaw, /deletedBy/);
  assert.match(workerSourceRaw, /playerPatchNotificationHref/);
  assert.match(stylesRaw, /\.team-notification-badge/);
  assert.match(stylesRaw, /\.team-notification-menu-toggle/);
  assert.match(stylesRaw, /\.team-notification-menu/);
  assert.match(stylesRaw, /\.team-notification-center \{[\s\S]*right: 98px/);
  assert.match(teamPlayersHtmlRaw, /class="team-player-search-field-arrow"[^>]*>▾<\/span>/);
  assert.match(stylesRaw, /\.team-player-search-field-arrow/);

  // Fully-paid actions remain undoable for 24 hours, then leave Payments.
  assert.match(teamPaymentsSourceRaw, /FULLY_PAID_UNDO_WINDOW_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(teamPaymentsSourceRaw, /data-undo-fully-paid/);
  assert.match(teamPaymentsSourceRaw, /remain under Payments for the next 24 hours/);
  assert.match(teamPaymentsSourceRaw, /fullyPaidRetentionExpired/);
  assert.match(workerSourceRaw, /PAYMENTS_FULLY_PAID_UNDO_WINDOW_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(workerSourceRaw, /teamPaymentsUndoFullyPaid/);
  assert.match(workerSourceRaw, /payment-fully-paid-undone/);

  // Opportunity writes use a dedicated shared-data endpoint instead of the
  // expensive full team sync that writes every player overlay.
  assert.match(teamOpportunitiesSourceRaw, /\/team\/api\/opportunities\/sync/);
  assert.match(workerSourceRaw, /teamOpportunitiesSync/);
  assert.match(teamOpportunitiesHtmlRaw, /opportunities\.js\?v=12/);

  console.log("Smoke test passed: auth/profile isolation, Gmail CV import wiring, staff notifications, 24-hour payment undo, opportunity persistence, CV assessment states, player-owned CV/video, receipt review, opportunity gating, bi-weekly submission windows and completion cleanup, partner file access, supporting videos and real-time chat routing checks.");
} finally {
  globalThis.fetch = realFetch;
}
