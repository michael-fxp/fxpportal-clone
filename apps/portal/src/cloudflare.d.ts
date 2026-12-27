interface CloudflareEnv {
  DB: D1Database;
  /** Private R2 bucket for the onboarding payment receipts (submissions/<id>/<random>.<ext>). Never served publicly. */
  PORTAL_FILES: R2Bucket;
  /** Issue #817: Workers AI, for the CV facts the rules miss. Bound in staging and production only (no local version exists), and used only while the `cv_ai` setting is on. */
  AI?: Ai;
  APP_URL?: string;
  BUSINESS_TIME_ZONE?: string;
  /** Resend API key and the sender address for the approvers' notification email (plan 0039). Without both, no email is sent. Read through envValue, which decrypts them. */
  RESEND_API_KEY?: string;
  RESEND_MAIL_FROM?: string;
  /** Issue #225: the Acceptance Letter emails' sender (FutXPerform <onboarding@futxperform.com>; falls back to RESEND_MAIL_FROM) and one BCC (Jaden; unset: none). Not secrets. */
  LETTER_MAIL_FROM?: string;
  LETTER_MAIL_BCC?: string;
  /** Outside production the portal emails only these addresses (comma separated, exact, case-insensitive), plan 0067. Unset or empty: nothing is sent. Read through envValue. */
  /** Plain-text support contact (an email and a phone number) shown in the Welcome PDF and the approval email, plan 0067. Read through envValue. */
  SUPPORT_CONTACT?: string;
  /** Issue #177: the WhatsApp support number (E.164, such as +447700900123), linked as https://wa.me/<digits> in the player email footer, the payment screen's "Message us" (#180) and the player's contacts card (#181). Unset: no WhatsApp link. Read through envValue. */
  SUPPORT_WHATSAPP?: string;
  /** Service binding to the welcome-pdf Worker (apps/welcome-pdf, plan 0067): the portal's only way to make the Welcome PDF. Absent when the Worker is not running locally. */
  WELCOME_PDF?: Fetcher;
  /** Service binding to the cv-info-redact Worker (apps/cv-info-redact, plan 0113): removes contact details from approved CVs and assembles partner copies. Absent = not available (fail closed). */
  CV_REDACT?: Fetcher;
  /** Issue #375: service binding to the portal-chat Worker (apps/portal-chat): socket upgrades (`/connect`) and publishes (`/publish`). Absent locally when it is not running: the socket route answers 503 and a publish only logs `chat_publish_failed`. */
  CHAT?: Fetcher;
  /** Issue #375: the HMAC key shared with portal-chat (dotenvx-encrypted in .env.staging; production has none yet, so live chat refuses connections there and pages fall back to the 30-second reload, issue #507). Read through envValue. A local run uses a constant development key. */
  CHAT_SIGNING_KEY?: string;
  /** Issue #375: "on" turns on group chats and live messages, like the portal_settings key `messages_v2`. Read through envValue. */
  MESSAGES_V2?: string;
  GHL_PRIVATE_TOKEN?: string;
  GHL_LOCATION_ID?: string;
  REQUIRED_CONTACT_TYPE?: string;
  /** Service binding to the portal-search-engine Worker (plan 0034): the portal's only way to its suggest, status and seed routes. Absent when the Worker is not running locally. */
  SEARCH_ENGINE?: Fetcher;
  /** Bearer token for the engine; also in the engine's encrypted .env. Read through envValue, which decrypts it. */
  SEARCH_ENGINE_TOKEN?: string;
  /** Shared secret of the nightly contact sync (plan 0083, PR C): the ghl-contact-sync Worker sends it in `x-fxp-cron`. dotenvx-encrypted in .env.staging/.env.production, read through envValue. Unset: the cron route refuses everything. */
  SYNC_CRON_SECRET?: string;
  /** Issue #175: Airwallex API credentials for the offer exchange rates (dotenvx-encrypted, provided by the owner). Without them no offer can be created. Read through envValue. */
  AIRWALLEX_CLIENT_ID?: string;
  AIRWALLEX_API_KEY?: string;
  AIRWALLEX_BASE_URL?: string;
  /** Issue #448: the Airwallex web app base and page paths of the staff links (plain settings, no secret). Unset: live in production, the sandbox elsewhere. */
  AIRWALLEX_WEB_URL?: string;
  AIRWALLEX_WEB_BALANCE_PATH?: string;
  AIRWALLEX_WEB_CONVERSION_PATH?: string;
  /** "on": fixed test rates instead of Airwallex (local and staging only; ignored in production). */
  FX_FAKE_RATES?: string;
}
