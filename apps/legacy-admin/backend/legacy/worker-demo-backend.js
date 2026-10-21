/*
  FUTXPERFORM CLOUDFLARE WORKER — NEXT PHASE TEMPLATE

  Your existing Worker already proves GHL connectivity. Keep these routes:
  /api/health
  /api/config-check
  /api/ghl/futxperform-fields
  /api/ghl/contact-check

  Do not expose real player data until authentication is added.

  Production routes to add after Supabase setup:
  POST /api/auth/resolve-role
  GET  /api/team/players
  PATCH /api/team/players/:contactId
  GET  /api/player/me
  GET  /api/partner/players
  GET/POST/DELETE /api/opportunities

  Cloudflare bindings:
  GHL_PRIVATE_TOKEN (secret)
  GHL_LOCATION_ID (secret)
  TEAM_EMAILS
  SUPABASE_URL (later)
  SUPABASE_ANON_KEY (later)
*/
