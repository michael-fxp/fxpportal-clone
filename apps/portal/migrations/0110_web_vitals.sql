-- Issue #536 (PRD #535, decision 12): web-vitals from real page loads of the 10 in-scope pages. Route pattern, metric, value and time only: no user, account, session,
-- IP or URL, by design. Rows older than 30 days are deleted when new rows are written (src/server/web-vitals.ts).
CREATE TABLE web_vitals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  route TEXT NOT NULL CHECK (route IN ('/players/[id]', '/player/home', '/player/profile', '/player/market', '/player/opportunities', '/onboarding', '/settings', '/players', '/approvals', '/messages')),
  metric TEXT NOT NULL CHECK (metric IN ('FCP', 'LCP', 'CLS', 'TTFB', 'INP')),
  value REAL NOT NULL CHECK (value >= 0),
  recorded_at TEXT NOT NULL
);
-- The p75 read is by route and metric over a time window; the clean-up is by time.
CREATE INDEX web_vitals_route_metric_time ON web_vitals(route, metric, recorded_at);
CREATE INDEX web_vitals_time ON web_vitals(recorded_at);
