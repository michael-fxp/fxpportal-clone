# Changelog

## 0.6.0

- Added player photo upload and gallery support backed by R2/D1.
- Added persistent per-login Notes workspace for Admin, Jaden, Staff and Trainee.
- Replaced the standalone Meetings navigation tab with Notes for every role.
- Kept manual meeting creation available from Jaden Calendar and sixth-week workflows.
- Payment Reminders now calculate Last reminder sent only from successful manual Send reminder actions by Jaden/Admin.
- Added migration `0005_player_photos_personal_notes.sql`.

## 0.5.0

- Added role-based visibility controls to shared files and web links.
- Added file View/Download actions and link Go/Copy Link actions.
- Player Activity now has Signed and Trial subtabs with search, notes, CV, Video and Transfermarkt links.
- Added latest reminder timestamp to Payment Reminders.
- Added Dashboard clock-in/break/back/clock-out controls and employee availability states: Available, Do Not Disturb, Meeting and On Break.
- Attendance now covers the latest 28 days and calculates total shift hours.
- Restored the Trainee Dashboard while preserving restricted role access.
- Removed Team Availability/Staff Status from Jaden's dashboard surface.
- Replaced project detail pop-ups with full-page project navigation, project tasks, staff update workspace and project staffing panel.
- Updated sixth-week Google connection wording to futxperform@gmail.com.
- Added schema migration `0004_visibility_player_attendance.sql`.

## 0.4.0

- Renamed visible Jaden-facing role from Client to Jaden.
- Player Activity reduced to signed players only.
- Vault restricted to Admin/Jaden.
- Manual payment payer entry.
- Added Jaden manual Meetings workflow with editable Gmail send action.
- Added Jaden-selected 6th-week availability and timezone-aware booking links.
- Added shared web links alongside R2 files.
- Added multi-staff task claim/take-over collaboration and timestamped notes.
- Expanded project detail/update workspace and project-goal presentation.
- Fixed compatibility date for current local Wrangler execution.

## 0.3.0

Operations refresh with EOD reporting, retention, payment reminders, Google OAuth, and project updates.
