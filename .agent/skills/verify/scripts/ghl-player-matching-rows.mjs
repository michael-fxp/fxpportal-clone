// The rows the ghl-player-matching walk makes (prefix verify876), as the statements that remove them, in order. In its own file so that a portal test runs them.
export const CLEAN = [
  // The team's notice of a request links to the request by its id, so it goes before the request does.
  "DELETE FROM notifications WHERE kind = 'opportunity_request_new' AND EXISTS (SELECT 1 FROM opportunity_requests r WHERE r.opportunity_id LIKE 'verify876%' AND notifications.href LIKE '%request=' || r.id)",
  "DELETE FROM opportunity_requests WHERE opportunity_id LIKE 'verify876%'",
  "DELETE FROM opportunities WHERE id LIKE 'verify876%'",
  "DELETE FROM notifications WHERE account_id LIKE 'verify876%' OR href LIKE '%verify876%'",
  "DELETE FROM player_cv_answers WHERE contact_id LIKE 'verify876%'",
  "DELETE FROM player_level_ranges WHERE contact_id LIKE 'verify876%'",
  "DELETE FROM onboarding_submissions WHERE id LIKE 'verify876%'",
  "DELETE FROM player_pause WHERE contact_id LIKE 'verify876%'",
  "DELETE FROM player_account_contacts WHERE contact_id LIKE 'verify876%'",
  "DELETE FROM player_contacts WHERE contact_id LIKE 'verify876%'",
  "DELETE FROM audit_events WHERE metadata_json LIKE '%verify876%' OR affected_user_id LIKE 'verify876%'",
  "DELETE FROM session WHERE userId LIKE 'verify876%'",
  "DELETE FROM credential WHERE userId LIKE 'verify876%'",
  "DELETE FROM account WHERE id LIKE 'verify876%'",
  "DELETE FROM ghl_fields WHERE id LIKE 'verify876%'",
];
