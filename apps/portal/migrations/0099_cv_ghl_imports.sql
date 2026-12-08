-- Issue #488 (epic #474 W3): the contacts whose approved CV could not be imported from the GHL "Approved CV Link". One row per contact, so a later press of
-- Import approved CVs moves on to the next contacts and the report lists who needs "Attach approved CV". link_hash is a SHA-256 of the link (never the link):
-- when GHL holds a new link the contact is tried again. A successful import or attach leaves its row here; the CV row decides. Additive; nothing else changes.
CREATE TABLE player_cv_imports (
  contact_id TEXT PRIMARY KEY,
  link_hash TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('host', 'status', 'timeout', 'fetch', 'redirect', 'too_large', 'empty', 'not_pdf', 'protected', 'storage', 'private')),
  actor_user_id TEXT NOT NULL,
  attempted_at TEXT NOT NULL
);
