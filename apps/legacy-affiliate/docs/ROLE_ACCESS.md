# Futxperform Affiliate — Role Access (v0.6.0)

A legacy internal compatibility role key is retained for Jaden. All visible role labels use **Jaden**.

| Area | Jaden | Admin | Staff | Trainee |
|---|---:|---:|---:|---:|
| Dashboard | ✓ | ✓ | ✓ | ✓ |
| Jaden Calendar | ✓ | ✓ | — | — |
| 6th-Week Calls / availability links | ✓ | ✓ | — | — |
| Personal Notes | own | own | own | own |
| Payment Reminders | ✓ | ✓ | — | — |
| Tasks | ✓ | ✓ | ✓ | ✓ |
| Projects | — | ✓ | ✓ | ✓ |
| Player Activity — Signed / Trial | ✓ | ✓ | view | — |
| Player photo gallery | ✓ | ✓ | view | — |
| Upload/delete player photos | ✓ | ✓ | — | — |
| Attendance | all staff | all staff | own | own |
| EOD Reports | all staff | all staff | own | own |
| Weekly Report | organization | organization | own | own |
| Files + shared links | permitted resources | all resources | permitted resources | permitted resources |
| Passwords | ✓ | ✓ | — | — |
| Task & Audit History | — | ✓ | — | filtered |
| Access / Maintenance | — | ✓ | — | — |

## Personal Notes

Each account has one private persistent scratchpad. It auto-saves while typing, can be saved manually, and stays across days until that account clears or edits it. Notes are not shared between employees and do not reset with EOD or weekly reports.

## Player Activity photos

Player photos are stored in Cloudflare R2 and indexed in D1. Staff can view photos for players visible in Player Activity. Only Admin/Jaden can upload or delete player photos.

## Payment reminder timestamp

The **Last reminder sent** value is based only on a successful manual **Send reminder** action from Jaden/Admin. Automated scheduled reminders do not change that column.
