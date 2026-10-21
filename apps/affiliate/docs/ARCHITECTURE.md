# Architecture — Futxperform Affiliate v0.3

## Data ownership

### GHL is the CRM source

Use GHL for:
- Players/contacts
- CRM opportunity records
- Pipeline/stage IDs
- Contact email/phone used for player communications

The portal mirrors the identifiers it needs so the UI stays responsive and operational features can reference players.

### Cloudflare D1 is the operational source

Use D1 for:
- Workspace users and role access
- OTP/session metadata
- Player mirror identifiers
- Meetings and sixth-week booking links
- Payment reminder schedules
- Tasks, multi-assignee relationships and task updates
- Projects and project progress updates
- Attendance/breaks/presence
- Shift plans and carry-over
- EOD and weekly reports
- File metadata
- Audit history
- Email templates and reminder-send logs
- Encrypted credential-vault metadata

### R2

R2 stores shared file objects; D1 stores metadata and audit history.

### Google Workspace

A connected Google account is used for:
- Calendar events
- Google Meet conference links
- Meeting attendee invites
- Gmail player reminder emails
- Meet conference/participant lookup where the API and permissions allow it

## Retention

- Active/open project work is retained while the project remains open.
- Completed/cancelled task history: 90 days.
- General non-project audit history: 90 days.
- Attendance visible in the UI: latest 14 days.
- Attendance raw operational records: purge after 28 days.
- EOD reports and shift-plan history: 90 days.
- Reminder-send logs: 90 days.
- Completed/cancelled/no-show meeting archive: 7 days after archive before purge.

These are application retention rules, not a replacement for any accounting/legal retention requirement that may apply to the business.

## No general instant messaging

The previous workspace-wide chat/Announcements model is removed. A project has a focused progress thread in `project_updates`; this is intended as a project work log rather than a general chat service.
