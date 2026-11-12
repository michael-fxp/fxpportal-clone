-- Backfill (staging): approved submissions whose contact ID is a `skipped-` placeholder from read-only GHL get their Players list row, as a new approval now adds it
-- (src/server/portal-only-players.ts, same statement). Production has no such IDs, so this adds nothing there. Idempotent: ON CONFLICT DO NOTHING.
INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at)
  SELECT s.ghl_contact_id, trim(coalesce(json_extract(s.answers_json, '$.firstName'), '')), trim(coalesce(json_extract(s.answers_json, '$.lastName'), '')), s.player_email, 'onboarding',
    json_object('name', trim(trim(coalesce(json_extract(s.answers_json, '$.firstName'), '')) || ' ' || trim(coalesce(json_extract(s.answers_json, '$.lastName'), ''))), 'window', 'Single', 'passportRegion', '', 'passportCountry', json('[]'), 'positions', json('[]'),
      'partners', json('[]'), 'cvUrl', '', 'videoUrl', '', 'tmUrl', '', 'preferredCountries', json('[]'), 'club', '',
      'paymentPlan', CASE WHEN trim(coalesce(json_extract(s.answers_json, '$.paymentPlan'), '')) IN ('full', 'split', 'custom') THEN trim(coalesce(json_extract(s.answers_json, '$.paymentPlan'), '')) ELSE '' END, 'dateOfBirth', NULL),
    'portal-approval', coalesce(s.decided_at, s.updated_at, s.submitted_at), coalesce(s.decided_at, s.updated_at, s.submitted_at)
  FROM onboarding_submissions s WHERE s.status = 'approved' AND s.ghl_contact_id LIKE 'skipped-%'
  ON CONFLICT (contact_id) DO NOTHING;
