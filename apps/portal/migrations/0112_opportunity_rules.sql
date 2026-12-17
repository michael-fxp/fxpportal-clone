-- Issue #593 (R3.1 spec 6.9, 7.1 and 7.2): the presentation log, the guarantee status and the declines of matched opportunities. Additive: three new tables, nothing rebuilt.
-- None of the three has a foreign key: they are FUTXPERFORM's record if a family disputes what was put in front of them or what happened after a decline, so no delete of an account
-- or an opportunity row may remove or block them, and there is no delete path in the code.

-- 1. opportunity_presentations: one row per player and opportunity, written the first time the opportunity is put in front of the player (staff match it to them, the open-board
--    alert emails them, or they first see it in the portal). kind: matched (the team judged it a fit and discussed it with the player) or open (a board post). A later write
--    merges: matched wins over open, and a second way of notifying makes channel 'both'. first_presented_at and created_by (a staff account id, or 'system') never change.
--    shown is the opportunity in words as it was put in front of the player (country, league, positions, type), written once: staff edit opportunities, the record keeps what was shown.
--    matched_at and matched_by are set once, when the row first becomes matched (a player can open it before the team matches it, so they differ from first_presented_at and created_by).
CREATE TABLE opportunity_presentations (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('matched', 'open')),
  first_presented_at TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'portal', 'both')),
  created_by TEXT NOT NULL,
  shown TEXT NOT NULL,
  matched_at TEXT,
  matched_by TEXT,
  UNIQUE (opportunity_id, account_id),
  CHECK ((kind = 'matched') = (matched_at IS NOT NULL) AND (matched_at IS NULL) = (matched_by IS NULL))
);
CREATE INDEX idx_opportunity_presentations_account ON opportunity_presentations(account_id, first_presented_at);

-- 2. player_guarantee: the guarantee status of a player. No row means active. ended_declined_matched: the player declined a matched opportunity without a reason review
-- (Decline anyway). ended_team_decision: the team ended it after reading the reason the player gave. changed_by is a staff account id, or the player's own id for Decline anyway.
CREATE TABLE player_guarantee (
  account_id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended_declined_matched', 'ended_team_decision')),
  changed_at TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  reason TEXT
);

-- 3. opportunity_declines: the player's decline of a matched opportunity, one per player and opportunity. tell_us_why carries a reason and a note and waits for the team
-- (decision NULL until staff record reason_accepted or guarantee_ended); decline_anyway has no reason and no decision. shown is the opportunity in words as it was when the player
-- declined it, so a later edit of the opportunity does not change the record.
CREATE TABLE opportunity_declines (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('tell_us_why', 'decline_anyway')),
  reason TEXT CHECK (reason IS NULL OR reason IN ('injury', 'availability_changed', 'plans_changed', 'other')),
  note TEXT CHECK (note IS NULL OR length(note) <= 500),
  created_at TEXT NOT NULL,
  -- The account that declined: the player, or the guardian's own account when a guardian declines for the player (issue #605). NULL reads as `account_id`.
  declined_by TEXT,
  shown TEXT NOT NULL,
  decision TEXT CHECK (decision IS NULL OR decision IN ('reason_accepted', 'guarantee_ended')),
  decided_by TEXT,
  decided_at TEXT,
  UNIQUE (opportunity_id, account_id),
  CHECK ((action = 'tell_us_why') = (reason IS NOT NULL)),
  CHECK (decision IS NULL OR action = 'tell_us_why'),
  CHECK ((decision IS NULL) = (decided_at IS NULL) AND (decision IS NULL) = (decided_by IS NULL))
);
CREATE INDEX idx_opportunity_declines_open ON opportunity_declines(created_at) WHERE decision IS NULL AND action = 'tell_us_why';
CREATE INDEX idx_opportunity_declines_account ON opportunity_declines(account_id, created_at);
