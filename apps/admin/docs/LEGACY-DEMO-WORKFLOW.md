# Futxperform Demo Recording Flow

Use **Reset demo** before recording. The demo player starts with CV and Video Highlights not submitted, Payment partially paid, and Shortlist not submitted.

1. Log in as `player@demo.futxperform.com`.
2. On **Onboarding Status**, click **Open CV form**. The configured GHL form opens in a new tab.
3. Return to the portal and click **I completed the CV form**. CV becomes **Submitted**.
4. Log in as admin and open **CV Review**. Upload the completed PDF and click **Upload & send PDF**. The CV becomes **Approved**.
5. Return to the player. Preview/download the finished CV. Optionally demonstrate **Request CV revision** before continuing.
6. Once the CV is approved, click **Submit Google Drive folder**. The player is instructed to add football clips, the finished CV, and 2–3 game photos, and to make the folder accessible by link.
7. Paste a Drive folder URL, confirm access, and submit. Video Highlights becomes **Submitted**.
8. Open the Admin portal. The player is now visible as a video action on the Admin Dashboard and in **Video Highlights**, with the Drive folder link.
9. In Admin **Video Highlights**, paste the final video URL and click **Send to player**.
10. Return to the player dashboard. The finished-video link is now visible. Click **Good to go** to approve it, or demonstrate **Request revision**.
11. While the player is **Partially paid**, save the player's expected next-payment date. The date is also shown in Admin **Player Portal Management**.
12. In Admin **Player Portal Management**, change Payment to **Fully paid**.
13. Return to the player dashboard. With video approved + full payment, the **Open shortlist form** button appears.
14. Open the shortlist GHL form, return to the portal, and click **I completed the shortlist form**.
15. In Admin **Shortlist Review**, approve the player's shortlist. Opportunities then unlock for the player.

## Finished CV PDF handoff

1. Log in as the player and complete/confirm the CV form. The CV status becomes **Submitted**.
2. Log in as admin and open **CV Review**. Optionally click **Start review**.
3. Choose the completed CV PDF and click **Upload & send PDF**.
4. The CV is automatically marked **Approved** and the PDF is stored for the demo.
5. Log back in as the player. **Your finished CV** now includes an embedded PDF preview plus **Open CV PDF** and **Download CV PDF** buttons.
6. The **Video Highlights** submission step is now unlocked. The player downloads the finished CV and adds it to the shared Google Drive folder with clips and 2–3 game photos.

> Demo note: uploaded PDF files are stored in the browser's IndexedDB for this static demo. Use the same browser/origin when switching between admin and player roles. Production should store uploaded files in persistent server/object storage.


## Optional CV revision demo

After the admin sends the first finished CV PDF:

1. Log in as the player and open **Your finished CV**.
2. Click **Request CV revision**, enter the requested changes, and submit.
3. The CV status becomes **Revision requested** and the Video Highlights step pauses until the revised CV is returned.
4. Log in as admin and open **CV Review**. The player's revision notes are displayed directly in the table.
5. Choose the revised PDF and click **Replace & send PDF**.
6. Return to the player. The new PDF is available to open/download and Video Highlights is unlocked again.

## Admin payment reminders

- Players marked **Partially paid** with a next payment date appear on the Admin Dashboard starting **7 days before the due date**.
- The card changes to **Due today** on the due date and **Overdue** after the due date.
- An overdue payment stays visible until Admin changes the payment to **Fully paid** from Player Portal Management or clicks **Mark as fully paid** on the reminder card.
- The seeded Noah Mensah record has a demo due date of **2026-08-12** so the reminder is visible during this demo cycle.

## Adding partners

1. Go to **Admin → Partner Portal**.
2. Click **+ Add partner**.
3. Enter the partner name and partner login email, then click **Add partner**.
4. The new partner immediately appears as a Partner Portal Management tab.
5. Go to **Admin → Player Portal** and open any player's Partner dropdown. The newly added partner is immediately available as an assignment option.
6. In demo mode, the new partner can also log in using the email entered when the partner was created.

## Admin player management status/profile behavior

- `Completed - Signed` asks for country signed, division, and notes.
- `Completed - Unresponsive` asks for notes only.
- Players with either completed status are sorted to the bottom of Admin > Player Portal Management.
- The old Partner column is now a Profile link. The admin player profile shows payment status, partner listing, player status, documents, and completed-status details.
- Partner visibility can be changed from the admin player profile.
- The player-facing Profile page shows the player's payment status and player status. Partner assignments remain admin-only.

## Admin player profile and messaging

- **Admin → Player Portal** now keeps the list focused on player/contact details and CV/Video/TM links. Use **View Profile** for management controls.
- Inside **View Profile**, Admin can change **Payment Status**, edit the next partial-payment date, assign partners, and change **Player Status**.
- Completed - Signed asks for country, division and notes. Completed - Unresponsive asks for notes only.
- Partner assignments are admin-only and are not shown in the player's own profile.
- **Admin → Player Messaging** and **Player → Messages** provide a two-way demo conversation stored in the browser demo data.



## Programme expiry, opportunities, trials and messaging

- Once a player has submitted/completed the shortlist step, that player is removed from **Admin → CV Review** and **Admin → Video Highlights** so those queues only show players who still need production work.
- The admin **View Profile** page shows the player's programme start date, standard 30-day end date, extension end date, active opportunity request, opportunity history, and admin-only trial record (country, division and notes).
- A programme appears on the Admin Dashboard starting **3 days before its current end date** and remains visible if overdue. Admin can extend it or mark the player **Completed - Unresponsive** or **Completed - Signed** directly from the dashboard.
- The seeded Noah Mensah record starts on **2026-07-13**, so its standard 30-day programme end date is **2026-08-12** and the expiry card can be demonstrated during this demo cycle.
- **Admin → Player Messaging** shows player names with unread-message counts. Opening a conversation marks incoming player messages read; **Mark as unread** marks the latest player message unread again for follow-up.

## Pause / resume automation

- In **Admin → Player Portal → View Profile**, change the player's status to **Pause**.
- Admin must enter a **reason for the pause** before the pause is saved.
- While paused, the player's active programme-day counter is frozen and the effective end date automatically moves forward one day for each paused day.
- The player dashboard shows the pause reason, frozen active-day count, remaining days, and adjusted end date.
- Click **Resume programme** (or choose Active/Extended). The pause interval is added to Pause History and the remaining programme days continue automatically from where they stopped.

## 6th-week call scheduling

- **Admin Dashboard → 6th-week call scheduling** lets Admin add/remove the boss's available call dates and times.
- Once a player reaches **35 active programme days** (pause days do not count), the player dashboard unlocks the **6th-week call** scheduler.
- The player can book one open slot. That slot becomes unavailable to other players.
- A booked call appears on the Admin Dashboard **one day before the call** and remains visible on the day of the call.
- Admin can open the player profile or mark the call complete from the reminder.

## Bi-weekly Wednesday check-ins

- **Admin Dashboard → Bi-weekly check-in settings** controls the every-other-Wednesday cadence and optional external form URL.
- The demo cadence starts on **2026-08-05**. If no external form URL is configured, the player can use the built-in check-in confirmation.
- If a due check-in is unanswered after its Wednesday due date, the player sees a responsiveness warning explaining that continued non-responsiveness may forfeit their place in the programme.
- No new check-in is due while the player's programme is paused.
- **Admin → View Profile → Bi-weekly check-in history** shows every due check-in and whether it was answered. Admin can also mark a missing response as answered when completion is confirmed outside the portal.
