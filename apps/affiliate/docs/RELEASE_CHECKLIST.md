# Pre-GitHub Release Checklist — v0.6.0

## Local stability

- [ ] Extract v0.6.0 into a new folder.
- [ ] `npm install` succeeds.
- [ ] `npm run db:local` applies migrations through `0005_player_photos_personal_notes.sql`.
- [ ] `npm run seed:local` succeeds.
- [ ] `npm test` passes.
- [ ] `npm run syntax` passes.
- [ ] `npm run dev` starts and prints a reachable local URL.
- [ ] No role/tab displays `Request failed (500)` during browser QA.

## Dashboard / attendance

- [ ] Staff Dashboard has I'm In / Break / Back / I'm Out.
- [ ] Trainee has a Dashboard and the same permitted attendance controls.
- [ ] Upper-right availability has Available / Do Not Disturb / Meeting / On Break.
- [ ] Jaden dashboard does not show the Team Availability/Staff Status block.
- [ ] Attendance shows the previous + current bi-weekly coverage (latest 28 days).
- [ ] Attendance shows Total Hours for completed shifts.

## Player Activity

- [ ] Navigation says Player Activity.
- [ ] Player Activity has exactly Signed and Trial subtabs.
- [ ] Search filters player rows.
- [ ] Notes column is visible.
- [ ] CV, Video and Transfermarkt columns show Go/Copy actions when URLs exist.
- [ ] Signed/Trial rows do not show a Remove action.
- [ ] Staff can view but cannot edit player records.
- [ ] Admin/Jaden can upload player photos.
- [ ] Photos button opens a gallery showing uploaded images and timestamps.
- [ ] Staff can view the gallery but cannot upload/delete photos.

## Personal Notes

- [ ] Meetings is not shown as a navigation tab for any role.
- [ ] Notes is visible for Admin, Jaden, Staff and Trainee.
- [ ] Notes auto-save and still exist after refresh/restart.
- [ ] Clear removes the current user's note only.
- [ ] One employee cannot see another employee's personal notes.

## Files & Links

- [ ] Upload File lets the user choose which roles can access the resource.
- [ ] Add Link lets the user choose which roles can access the resource.
- [ ] File rows provide View and Download.
- [ ] Link rows provide Go and Copy Link.
- [ ] Edit / replace / remove actions still work for permitted managers.
- [ ] Staff/Trainee cannot retrieve a resource that is not shared to their role.

## Projects

- [ ] Clicking a project navigates to a full-page project route/view, not a pop-up.
- [ ] Back button returns to Projects.
- [ ] Project Tasks are above the collaboration workspace.
- [ ] Project goal/task descriptions are visible.
- [ ] Staff Update Channel is the large left-side workspace.
- [ ] Staff currently on the project appear on the right.
- [ ] Post Project Update is at the bottom.
- [ ] Browser back/forward works with the project detail route.

## Payments / sixth-week calls

- [ ] Payment Reminders show Last Reminder Sent.
- [ ] Manual Send Reminder updates the Last reminder sent column.
- [ ] Scheduled/automatic reminder sends do not change the Last reminder sent column.
- [ ] Sixth-week Google button says Connect to `futxperform@gmail.com`.
- [ ] Sixth-week availability/timezone and booking flow still work.

## Security / GitHub

- [ ] `.dev.vars` is not committed.
- [ ] No Google OAuth client secret/token is committed.
- [ ] No GHL token is committed.
- [ ] No Cloudflare secret is committed.
- [ ] No password-vault encryption key is committed.
- [ ] Role restrictions are tested against API routes, not only hidden in the browser UI.
