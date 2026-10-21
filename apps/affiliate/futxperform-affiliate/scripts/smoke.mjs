import { readFileSync, existsSync } from 'node:fs';

const requiredFiles = [
  'wrangler.jsonc','migrations/0001_initial.sql','migrations/0002_operations_refresh.sql','migrations/0003_jaden_workflow.sql','migrations/0004_visibility_player_attendance.sql','migrations/0005_player_photos_personal_notes.sql','seed.sql',
  'public/index.html','public/booking.html','public/app.js','public/styles.css',
  'src/index.js','src/jobs/scheduler.js','src/integrations/ghl.js','src/integrations/google.js',
  'src/integrations/google-auth.js','src/integrations/email.js'
];
for (const file of requiredFiles) if (!existsSync(file)) throw new Error(`Missing required file: ${file}`);
if (existsSync('src/chat-room.js')) throw new Error('Instant messaging Durable Object should remain removed');

const seed = readFileSync('seed.sql','utf8');
for (const email of ['aydeloreabaquitafxp@gmail.com','futxperform@gmail.com','fxpnicoleholandes@gmail.com','reynoldfxp@gmail.com','yajilie17@gmail.com','jaysonalcaydefxp@gmail.com','trainee@demo.futxperform.local']) {
  if (!seed.includes(email)) throw new Error(`Seed email missing: ${email}`);
}
if (!seed.includes("'Jaden Gasking', 'client'")) throw new Error('Jaden seeded display name is missing');
if (!seed.includes("'signed','Signed after trial period.'") || !seed.includes("'trial','Currently on trial.'")) throw new Error('Signed/trial demo player activity is missing');

const schema = ['migrations/0001_initial.sql','migrations/0002_operations_refresh.sql','migrations/0003_jaden_workflow.sql','migrations/0004_visibility_player_attendance.sql','migrations/0005_player_photos_personal_notes.sql'].map(f=>readFileSync(f,'utf8')).join('\n');
for (const table of ['users','meetings','sixth_week_links','payment_schedules','tasks','task_assignees','projects','project_updates','attendance','shift_plans','eod_reports','email_templates','reminder_sends','vault_entries','files','weekly_reports','player_photos','personal_notes']) {
  if (!schema.includes(`TABLE IF NOT EXISTS ${table}`)) throw new Error(`Schema table missing: ${table}`);
}
for (const col of ['availability_json','external_url','resource_type','visibility_roles','activity_type','notes','cv_url','video_url','transfermarkt_url','availability_status']) {
  if (!schema.includes(col)) throw new Error(`v0.5 schema addition missing: ${col}`);
}

const permissions = readFileSync('src/lib/permissions.js','utf8');
if (!permissions.includes("client: ['dashboard','calendar','sixth-week','notes','payments','tasks','player-activity','attendance','eod','weekly-report','files','vault']")) throw new Error('Jaden tabs do not match v0.6');
if (!permissions.includes("staff: ['dashboard','tasks','projects','player-activity','notes','attendance','eod','weekly-report','files']")) throw new Error('Staff tabs should include Notes and exclude Meetings/vault');
if (!permissions.includes("trainee: ['dashboard','tasks','projects','audit','files','weekly-report','attendance','eod','notes']")) throw new Error('Trainee Notes/dashboard tabs missing');
if (!permissions.includes("view_vault: ['admin','client']")) throw new Error('Vault must be Admin/Jaden only');
if (!permissions.includes("update_presence: ['admin','staff','trainee']")) throw new Error('Trainee availability status permission missing');

const worker = readFileSync('src/index.js','utf8');
for (const route of ['/api/notes','/api/players/:id/photos','/api/player-photos/:id','/api/sixth-week/links','/api/sixth-week/remind','/api/meetings/:id/remind','/api/tasks/:id/updates','/api/files/links','/api/files/:id/view','/api/payments','/api/projects','/api/eod','/api/google/connect']) {
  if (!worker.includes(route)) throw new Error(`Expected route missing: ${route}`);
}
for (const feature of ['getPersonalNote','savePersonalNote','uploadPlayerPhoto','viewPlayerPhoto','ensureManualPlayer','sendMeetingReminder','listTaskUpdates','createSharedLink','zonedLocalToIso','normalizeVisibilityRoles','canViewSharedItem','last_reminder_at','total_shift_minutes','availability_status']) {
  if (!worker.includes(feature)) throw new Error(`Worker feature missing: ${feature}`);
}
if (!worker.includes("datetime(t.created_at)>=datetime('now','-90 days')")) throw new Error('90-day task history window missing');
if (!worker.includes("keep_p.status IN ('ongoing','blocked')")) throw new Error('Open-project task retention exception missing');
if (!worker.includes("date(a.shift_date)>=date('now','-28 days')")) throw new Error('28-day attendance view missing');

const app = readFileSync('public/app.js','utf8');
for (const ui of ['View as Jaden','Your private persistent scratchpad','Upload photo','Photos (','Jaden Calendar','Player Activity','data-player-tab="signed"','data-player-tab="trial"','Search name, email, country, division or notes','CV link','Transfermarkt link','Last reminder sent','Connect to futxperform@gmail.com','I\'m In','Meeting</option>','Available to','>View</a>','>Download</a>','>Go</a>','Copy link','Staff Currently on Project','Post Project Update','← Back to Projects']) {
  if (!app.includes(ui)) throw new Error(`Expected v0.5 UI text missing: ${ui}`);
}
for (const removed of ['<button class="danger-btn delete-signed"','View as Client']) if (app.includes(removed)) throw new Error(`Removed UI still present: ${removed}`);

const booking = readFileSync('public/booking.html','utf8');
if (!booking.includes('Jaden’s selected timezone')) throw new Error('Booking timezone guidance missing');
if (!booking.includes('Your time:')) throw new Error('Player-local booking time display missing');

const scheduler = readFileSync('src/jobs/scheduler.js','utf8');
for (const feature of ['processPaymentReminders','processCalendarCancellations','processEndedMeetings','archiveAndPurgeMeetings','createWeeklyReport','pruneOperationalHistory']) if (!scheduler.includes(feature)) throw new Error(`Scheduler feature missing: ${feature}`);
if (!scheduler.includes("date(shift_date)<date('now','-28 days')")) throw new Error('Attendance retention should remain 28 days');

const wrangler = readFileSync('wrangler.jsonc','utf8');
if (!wrangler.includes('"compatibility_date": "2026-08-15"')) throw new Error('Compatibility date should be 2026-08-15');
if (wrangler.includes('durable_objects')) throw new Error('Durable Objects chat binding should remain removed');

if (permissions.includes("'meetings'")) throw new Error('Meetings should not appear in any role tab list in v0.6');
if (!worker.includes("rs.reminder_type='payment_manual'")) throw new Error('Last payment reminder must be based on manual Send reminder activity');
console.log('Smoke checks passed: v0.6 persistent Notes, player photo gallery/upload, manual payment reminder timestamp, role tabs and existing operations features are present.');
