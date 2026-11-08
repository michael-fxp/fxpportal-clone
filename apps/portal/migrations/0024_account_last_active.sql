-- When an account was last active, written by the dashboard plugin's activity tracking on staging (plan 0082). Additive and nullable, applied everywhere; production never writes it,
-- because the plugin never runs there. An ISO date string, as the library writes its other dates. No index: the plugin counts by it only for the dashboard's stats.
ALTER TABLE account ADD COLUMN lastActiveAt TEXT;
