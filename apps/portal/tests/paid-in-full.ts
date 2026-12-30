/**
 * Issue #897: the last payment of a new-flow plan is confirmed, so the Shortlist form is open to the player. The rows the staff actions write (`fundsReceived`, `club_outreach_started_at`), with none
 * of their emails, notices or events.
 */
export const payInFull = (database: D1Database, submissionId: string, at = "2026-11-18T10:00:00.000Z") => database.batch([
  database.prepare("UPDATE onboarding_submissions SET status = 'funds_received' WHERE id = ?").bind(submissionId),
  database.prepare("UPDATE payment_plans SET funds_received_at = COALESCE(funds_received_at, ?) WHERE submission_id = ?").bind(at, submissionId),
  database.prepare("INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at").bind(submissionId, at),
]);
