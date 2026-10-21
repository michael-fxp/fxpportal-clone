INSERT OR IGNORE INTO workspaces (id, name, affiliate_code, timezone)
VALUES ('ws_futxperform', 'Futxperform Affiliate', 'FUTXPERFORM', 'Asia/Manila');

INSERT OR IGNORE INTO users (id, workspace_id, email, display_name, role, active)
VALUES
  ('u_admin_ayde', 'ws_futxperform', 'aydeloreabaquitafxp@gmail.com', 'Aydelore Abaquita', 'admin', 1),
  ('u_client_futx', 'ws_futxperform', 'futxperform@gmail.com', 'Jaden Gasking', 'client', 1),
  ('u_admin_nicole', 'ws_futxperform', 'fxpnicoleholandes@gmail.com', 'Nicole Holandes', 'admin', 1),
  ('u_staff_reynold', 'ws_futxperform', 'reynoldfxp@gmail.com', 'Reynold', 'staff', 1),
  ('u_staff_yajilie', 'ws_futxperform', 'yajilie17@gmail.com', 'Yajilie', 'staff', 1),
  ('u_admin_jayson', 'ws_futxperform', 'jaysonalcaydefxp@gmail.com', 'Jayson Alcayde', 'admin', 1),
  ('u_admin_chpecson', 'ws_futxperform', 'chpecson@gmail.com', 'CH Pecson', 'admin', 1),
  ('u_trainee_demo', 'ws_futxperform', 'trainee@demo.futxperform.local', 'Demo Trainee', 'trainee', 1);

INSERT OR IGNORE INTO players (id, workspace_id, first_name, last_name, email, signed_at, program_start_date, player_status, country, division, activity_type, notes, cv_url, video_url, transfermarkt_url)
VALUES
  ('p_demo_1','ws_futxperform','Marcus','Reed','marcus.player@example.com','2026-07-01','2026-07-06','active','United Kingdom','U23','signed','Signed after trial period.','https://example.com/marcus-cv','https://example.com/marcus-video','https://www.transfermarkt.com/'),
  ('p_demo_2','ws_futxperform','Andre','Lewis','andre.player@example.com','2026-07-20','2026-07-20','active','United States','NCAA Division I','signed','Active signed player.','https://example.com/andre-cv','https://example.com/andre-video','https://www.transfermarkt.com/'),
  ('p_demo_3','ws_futxperform','Jordan','Miles','jordan.player@example.com',NULL,NULL,'lead',NULL,NULL,'trial','Currently on trial.','https://example.com/jordan-cv','https://example.com/jordan-video','https://www.transfermarkt.com/');

INSERT OR IGNORE INTO projects (id, workspace_id, name, description, status, owner_user_id, due_at)
VALUES ('proj_demo_1','ws_futxperform','Player Onboarding Improvements','Tighten onboarding follow-ups and week-six scheduling.','ongoing','u_staff_reynold','2026-08-31T17:00:00+08:00');

INSERT OR IGNORE INTO tasks (id, workspace_id, project_id, title, description, task_type, priority, status, created_by_user_id, due_at, needs_client_action)
VALUES
  ('task_demo_1','ws_futxperform','proj_demo_1','Confirm Marcus 6th-week prep','Check availability and confirm player materials before the week-six call.','follow_up','high','open','u_client_futx','2026-08-17T12:00:00+08:00',0),
  ('task_demo_2','ws_futxperform',NULL,'Approve revised player welcome email','Staff prepared a revised email and needs client approval.','client_action','normal','waiting_client','u_staff_reynold','2026-08-16T17:00:00+08:00',1),
  ('task_demo_3','ws_futxperform',NULL,'Update player payment tracker','Review past-due players and confirm promised payment dates.','adhoc','normal','ongoing','u_admin_nicole','2026-08-18T17:00:00+08:00',0);

INSERT OR IGNORE INTO task_assignees(task_id,user_id,assignment_type,assigned_by_user_id)
VALUES ('task_demo_3','u_staff_yajilie','direct','u_admin_nicole');

INSERT OR IGNORE INTO payment_schedules(id,workspace_id,player_id,amount_cents,currency,due_date,promised_payment_date,status,notes)
VALUES
  ('pay_demo_1','ws_futxperform','p_demo_1',75000,'USD','2026-08-18',NULL,'pending','Installment 2'),
  ('pay_demo_2','ws_futxperform','p_demo_2',50000,'USD','2026-08-14','2026-08-17','promised','Player promised payment Monday');

INSERT OR IGNORE INTO opportunities(id,workspace_id,player_id,name,stage_name,status,monetary_value_cents,owner_user_id)
VALUES
  ('opp_demo_1','ws_futxperform','p_demo_3','Jordan Miles Enrollment','Follow-up','open',250000,'u_client_futx'),
  ('opp_demo_2','ws_futxperform','p_demo_1','Marcus Reed','Signed','signed',300000,'u_client_futx');


INSERT OR IGNORE INTO email_templates(id,workspace_id,template_key,subject,body)
VALUES
('tpl_sixth_week','ws_futxperform','sixth_week','Your Futxperform 6th-week call reminder','Hi {{first_name}},

It is time to schedule your 6th-week Futxperform call. Use this booking link: {{booking_link}}

Futxperform'),
('tpl_payment','ws_futxperform','payment','Futxperform payment reminder','Hi {{first_name}},

This is a reminder about your payment due on {{due_date}}. {{notes}}

Futxperform');

INSERT OR IGNORE INTO project_updates(id,project_id,user_id,body)
VALUES ('pupd_demo_1','proj_demo_1','u_staff_reynold','Reviewed the week-six follow-up flow and prepared the player checklist.');

INSERT OR IGNORE INTO shift_plans(id,workspace_id,user_id,shift_date,title,completed)
VALUES
('shift_demo_1','ws_futxperform','u_staff_reynold',date('now'),'Review today''s sixth-week call list',0),
('shift_demo_2','ws_futxperform','u_staff_yajilie',date('now'),'Check pending player payments',1);
