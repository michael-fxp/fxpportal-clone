-- Issue #381: the staff Dashboard reads live counts. These indexes let each count read an index instead of scanning its table.
-- Index-only and additive: no table, column or row changes. IF NOT EXISTS makes a second run a no-op.
CREATE INDEX IF NOT EXISTS idx_player_videos_status ON player_videos(status);
CREATE INDEX IF NOT EXISTS idx_player_extra_clips_status ON player_extra_clips(status, created_at);
CREATE INDEX IF NOT EXISTS idx_player_stages_stage ON player_stages(stage);
CREATE INDEX IF NOT EXISTS idx_opportunities_created ON opportunities(created_at);
CREATE INDEX IF NOT EXISTS idx_opportunity_requests_created ON opportunity_requests(created_at);
CREATE INDEX IF NOT EXISTS idx_player_stage_history_set_at ON player_stage_history(set_at);
