import { randomId } from '../lib/crypto.js';
import { notifyUser } from '../lib/notifications.js';
import { deliverPlayerReminder, deliverUserEmail } from '../integrations/email.js';
import { findConferenceRecordByMeetUrl, listMeetParticipants, getFreeBusy, getCalendarEvent } from '../integrations/google.js';

function localDate(date=new Date(),zone='Asia/Manila'){
  return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
}
function daysBetween(a,b){return Math.round((Date.parse(`${b}T00:00:00Z`)-Date.parse(`${a}T00:00:00Z`))/86400000);}

export async function runHourly(env){
  await processPaymentReminders(env);
  await processMeetingReminders(env);
  await processSixthWeekPrompts(env);
  await processCalendarCancellations(env);
  await processEndedMeetings(env);
  await archiveAndPurgeMeetings(env);
  await purgeTaskPhotos(env);
  await pruneOperationalHistory(env);
  await pruneSessionsAndOtps(env);
}

export async function processPaymentReminders(env){
  const today=localDate();
  const rows=await env.DB.prepare(`SELECT ps.*,p.first_name,p.last_name,p.email,p.ghl_contact_id FROM payment_schedules ps JOIN players p ON p.id=ps.player_id WHERE ps.status NOT IN ('paid','waived')`).all();
  for(const row of rows.results||[]){
    const effective=row.promised_payment_date||row.due_date,delta=daysBetween(today,effective);let type=null;
    if(!row.promised_payment_date&&delta===3)type='three_days_before';
    if(delta===0)type=row.promised_payment_date?'promised_date':'due_today';
    if(delta<0)type=row.promised_payment_date?'promised_overdue':'overdue';
    if(!type)continue;const key=`${today}:${type}`;if(row.last_reminder_key===key)continue;
    const amount=row.amount_cents?`${row.currency} ${(row.amount_cents/100).toFixed(2)}`:'your scheduled payment';
    let msg=`Hi ${row.first_name}, this is a reminder that ${amount} is due on ${effective}.`;
    if(type.includes('overdue'))msg=`Hi ${row.first_name}, ${amount} was due on ${effective}. Please arrange payment or contact Futxperform with a promised payment date.`;
    if(type==='promised_date')msg=`Hi ${row.first_name}, this is a reminder of your promised payment date today (${effective}).`;
    const sent=await deliverPlayerReminder(env,row,'Futxperform payment reminder',msg,row.workspace_id).catch(e=>({skipped:true,reason:e.message,provider:'error'}));
    await env.DB.batch([
      env.DB.prepare(`UPDATE payment_schedules SET last_reminder_key=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(key,delta<0?'overdue':(row.promised_payment_date?'promised':row.status),row.id),
      env.DB.prepare(`INSERT INTO reminder_sends(id,workspace_id,player_id,payment_id,reminder_type,recipient_email,provider,status,detail) VALUES(?,?,?,?,?,?,?,?,?)`).bind(randomId('rem'),row.workspace_id,row.player_id,row.id,type,row.email||null,sent.provider||'unknown',sent.delivered?'sent':'skipped',sent.reason||'')
    ]);
  }
}

export async function processMeetingReminders(env){
  const rows=await env.DB.prepare(`SELECT m.*,p.first_name,p.last_name,p.email,p.ghl_contact_id,u.id client_id,u.email client_email,u.display_name client_name FROM meetings m JOIN players p ON p.id=m.player_id JOIN users u ON u.id=m.client_user_id WHERE m.status='scheduled' AND datetime(m.start_at)>datetime('now') AND datetime(m.start_at)<datetime('now','+26 hours')`).all();
  const now=Date.now();
  for(const m of rows.results||[]){
    const hours=(Date.parse(m.start_at)-now)/3600000,bucket=hours<=1.1?'1h':(hours>=23&&hours<=24.5?'24h':null);if(!bucket)continue;
    const kind=`meeting_${bucket}_${m.id}`;const exists=await env.DB.prepare(`SELECT id FROM notifications WHERE user_id=? AND kind=? LIMIT 1`).bind(m.client_id,kind).first();if(exists)continue;
    const when=new Date(m.start_at).toLocaleString('en-US',{timeZone:m.timezone||'Asia/Manila'}),subject=`Futxperform meeting ${bucket==='1h'?'in about 1 hour':'tomorrow'}`,msg=`${m.first_name} ${m.last_name} • ${when} (${m.timezone})${m.meet_url?` • ${m.meet_url}`:''}`;
    await notifyUser(env,m.client_id,m.workspace_id,kind,subject,msg);await deliverUserEmail(env,{id:m.client_id,email:m.client_email,display_name:m.client_name},subject,msg).catch(()=>{});await deliverPlayerReminder(env,m,subject,`Reminder: your Futxperform call is ${bucket==='1h'?'in about 1 hour':'tomorrow'} at ${when} (${m.timezone}).${m.meet_url?` Join: ${m.meet_url}`:''}`,m.workspace_id).catch(()=>{});
  }
}

export async function processSixthWeekPrompts(env){
  const today=localDate(),clients=await env.DB.prepare(`SELECT id,workspace_id FROM users WHERE role='client' AND active=1`).all(),players=await env.DB.prepare(`SELECT * FROM players WHERE program_start_date IS NOT NULL AND player_status='active'`).all();
  for(const p of players.results||[]){const due=new Date(`${p.program_start_date}T00:00:00Z`);due.setUTCDate(due.getUTCDate()+42);const sixth=due.toISOString().slice(0,10),delta=daysBetween(today,sixth);if(delta<0||delta>10)continue;const meeting=await env.DB.prepare(`SELECT id FROM meetings WHERE player_id=? AND meeting_type='sixth_week' AND status IN ('scheduled','live') LIMIT 1`).bind(p.id).first();if(meeting)continue;for(const c of clients.results||[]){const kind=`sixth_week_clear_${p.id}_${today}`,ex=await env.DB.prepare(`SELECT id FROM notifications WHERE user_id=? AND kind=?`).bind(c.id,kind).first();if(!ex)await notifyUser(env,c.id,c.workspace_id,kind,'Clear time for a 6th-week call',`${p.first_name} ${p.last_name}'s 6th-week call is due around ${sixth}. Create a booking link or send a reminder.`);}}
}

export async function processCalendarCancellations(env){
  const rows=await env.DB.prepare(`SELECT m.*,p.first_name,p.last_name,p.email,p.ghl_contact_id,u.id client_id,u.email client_email,u.display_name client_name FROM meetings m JOIN players p ON p.id=m.player_id JOIN users u ON u.id=m.client_user_id WHERE m.status='scheduled' AND m.google_event_id IS NOT NULL AND m.google_event_id NOT LIKE 'demo_%' AND datetime(m.start_at)>datetime('now','-1 day')`).all();
  for(const m of rows.results||[]){const event=await getCalendarEvent(env,m.google_event_id,m.workspace_id).catch(()=>null);if(!event||event.status!=='cancelled')continue;await env.DB.prepare(`UPDATE meetings SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(m.id).run();const slots=await suggestedSlots(env,m.workspace_id),text=slots.slice(0,3).map(s=>new Date(s.start).toLocaleString('en-US',{timeZone:m.timezone||'Asia/Manila'})).join(' • '),msg=`${m.first_name} ${m.last_name}'s meeting was cancelled. Suggested reschedule times: ${text||'choose a new time'}`;await notifyUser(env,m.client_id,m.workspace_id,'meeting_cancelled','Meeting cancelled — reschedule needed',msg);await deliverUserEmail(env,{id:m.client_id,email:m.client_email,display_name:m.client_name},'Futxperform meeting cancelled',msg).catch(()=>{});await deliverPlayerReminder(env,m,'Let’s reschedule your Futxperform call',`Your meeting was cancelled. Suggested times: ${text||'Please contact the team.'}`,m.workspace_id).catch(()=>{});}
}

export async function processEndedMeetings(env){
  const rows=await env.DB.prepare(`SELECT m.*,p.first_name,p.last_name,p.email,p.ghl_contact_id,u.id client_id,u.email client_email,u.display_name client_name FROM meetings m JOIN players p ON p.id=m.player_id JOIN users u ON u.id=m.client_user_id WHERE m.status IN ('scheduled','live') AND datetime(m.end_at)<datetime('now','-15 minutes')`).all();
  for(const m of rows.results||[]){let record=m.google_conference_record?{name:m.google_conference_record}:await findConferenceRecordByMeetUrl(env,m.meet_url,m.workspace_id).catch(()=>null);if(!record?.name){await env.DB.prepare(`UPDATE meetings SET status='completed',updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(m.id).run();continue;}if(!m.google_conference_record)await env.DB.prepare(`UPDATE meetings SET google_conference_record=? WHERE id=?`).bind(record.name,m.id).run();const participants=await listMeetParticipants(env,record.name,false,m.workspace_id).catch(()=>[]),status=participants.length>=2?'completed':'no_show_unknown';await env.DB.prepare(`UPDATE meetings SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(status,m.id).run();if(status==='no_show_unknown'){const slots=await suggestedSlots(env,m.workspace_id),text=slots.slice(0,3).map(s=>new Date(s.start).toLocaleString('en-US',{timeZone:m.timezone||'Asia/Manila'})).join(' • '),msg=`${m.first_name} ${m.last_name}'s meeting appears to have had fewer than two attendees. Suggested reschedule times: ${text}`;await notifyUser(env,m.client_id,m.workspace_id,'meeting_no_show','No-show detected — reschedule needed',msg);await deliverUserEmail(env,{email:m.client_email},'Futxperform no-show detected',msg).catch(()=>{});await deliverPlayerReminder(env,m,'Let’s reschedule your Futxperform call',`We could not confirm both attendees. Suggested times: ${text}`,m.workspace_id).catch(()=>{});}}
}

export async function archiveAndPurgeMeetings(env){
  await env.DB.prepare(`UPDATE meetings SET status='archived',archived_at=CURRENT_TIMESTAMP,purge_after=datetime('now','+7 days') WHERE status IN ('completed','cancelled','no_show_player','no_show_client','no_show_unknown') AND datetime(updated_at)<datetime('now','-2 hours')`).run();
  await env.DB.prepare(`DELETE FROM meetings WHERE status='archived' AND purge_after IS NOT NULL AND datetime(purge_after)<=datetime('now')`).run();
}

export async function createDailyEodSnapshots(env){
  const date=localDate();const users=await env.DB.prepare(`SELECT * FROM users WHERE active=1 AND role IN ('admin','staff','trainee')`).all();
  for(const u of users.results||[]){const att=await env.DB.prepare(`SELECT * FROM attendance WHERE user_id=? AND shift_date=? ORDER BY clock_in_at DESC LIMIT 1`).bind(u.id,date).first();const tasks=await env.DB.prepare(`SELECT t.id,t.title,t.status,t.updated_at FROM tasks t JOIN task_assignees ta ON ta.task_id=t.id WHERE ta.user_id=? AND date(t.updated_at)=?`).bind(u.id,date).all();const updates=await env.DB.prepare(`SELECT t.title,tu.message,tu.status_to,tu.created_at FROM task_updates tu JOIN tasks t ON t.id=tu.task_id WHERE tu.user_id=? AND date(tu.created_at)=?`).bind(u.id,date).all();const projects=await env.DB.prepare(`SELECT p.name,pu.body,pu.created_at FROM project_updates pu JOIN projects p ON p.id=pu.project_id WHERE pu.user_id=? AND date(pu.created_at)=?`).bind(u.id,date).all();const files=await env.DB.prepare(`SELECT filename,created_at FROM files WHERE uploaded_by_user_id=? AND date(created_at)=?`).bind(u.id,date).all();const shift=await env.DB.prepare(`SELECT title,completed,completed_at FROM shift_plans WHERE user_id=? AND shift_date=?`).bind(u.id,date).all();const audits=await env.DB.prepare(`SELECT action,entity_type,entity_id,created_at FROM audit_logs WHERE actor_user_id=? AND date(created_at)=? AND entity_type NOT IN ('task','project','file','attendance','eod_report','shift_plan','vault') ORDER BY created_at`).bind(u.id,date).all();const activity={tasks:tasks.results||[],taskUpdates:updates.results||[],projectUpdates:projects.results||[],files:files.results||[],shiftPlan:shift.results||[],auditActivity:audits.results||[]};await env.DB.prepare(`INSERT INTO eod_reports(id,workspace_id,user_id,report_date,attendance_id,clock_in_at,clock_out_at,activity_json,updated_at) VALUES(?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id,report_date) DO UPDATE SET attendance_id=excluded.attendance_id,clock_in_at=excluded.clock_in_at,clock_out_at=excluded.clock_out_at,activity_json=excluded.activity_json,updated_at=CURRENT_TIMESTAMP`).bind(`eod_${u.id}_${date}`,u.workspace_id,u.id,date,att?.id||null,att?.clock_in_at||null,att?.clock_out_at||null,JSON.stringify(activity)).run();}
}

export async function createWeeklyReport(env,friday=false){
  await createDailyEodSnapshots(env);const workspaces=await env.DB.prepare(`SELECT id FROM workspaces`).all();for(const ws of workspaces.results||[]){const today=new Date(),day=today.getUTCDay(),diff=(day+6)%7,start=new Date(today);start.setUTCDate(today.getUTCDate()-diff);const weekStart=start.toISOString().slice(0,10),end=new Date(start);end.setUTCDate(start.getUTCDate()+6);const weekEnd=end.toISOString().slice(0,10);const statuses=await env.DB.prepare(`SELECT status,COUNT(*) count FROM tasks WHERE workspace_id=? AND date(updated_at)>=date(?) AND date(updated_at)<=date(?) GROUP BY status`).bind(ws.id,weekStart,weekEnd).all();const completed=await env.DB.prepare(`SELECT u.display_name,COUNT(DISTINCT t.id) count FROM tasks t JOIN task_assignees ta ON ta.task_id=t.id JOIN users u ON u.id=ta.user_id WHERE t.workspace_id=? AND t.status='done' AND date(t.completed_at)>=date(?) AND date(t.completed_at)<=date(?) GROUP BY u.id ORDER BY count DESC`).bind(ws.id,weekStart,weekEnd).all();const follow=await env.DB.prepare(`SELECT id,title,status,due_at FROM tasks WHERE workspace_id=? AND status IN ('open','ongoing','waiting_client','follow_up','claimed') ORDER BY due_at LIMIT 100`).bind(ws.id).all();const eod=await env.DB.prepare(`SELECT e.report_date,e.clock_in_at,e.clock_out_at,e.summary,e.activity_json,u.display_name,u.role FROM eod_reports e JOIN users u ON u.id=e.user_id WHERE e.workspace_id=? AND date(e.report_date)>=date(?) AND date(e.report_date)<=date(?) ORDER BY e.report_date,u.display_name`).bind(ws.id,weekStart,weekEnd).all();const data={weekStart,weekEnd,generatedFor:friday?'friday_staff_summary':'weekly_operations',statuses:statuses.results||[],completedByStaff:completed.results||[],followUps:follow.results||[],dailyStaffReports:(eod.results||[]).map(r=>({...r,activity:JSON.parse(r.activity_json||'{}')}))};await env.DB.prepare(`INSERT INTO weekly_reports(id,workspace_id,week_start,week_end,report_json,created_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(workspace_id,week_start) DO UPDATE SET week_end=excluded.week_end,report_json=excluded.report_json,created_at=CURRENT_TIMESTAMP`).bind(`weekly_${ws.id}_${weekStart}`,ws.id,weekStart,weekEnd,JSON.stringify(data)).run();}
}

export async function purgeTaskPhotos(env){
  const rows = await env.DB.prepare(
    `SELECT id,r2_key,task_id
     FROM task_photos
     WHERE purge_after IS NOT NULL
       AND datetime(purge_after)<=datetime('now')
     ORDER BY purge_after
     LIMIT 100`
  ).all();

  for (const row of rows.results || []) {
    try {
      await env.FILES.delete(row.r2_key);

      await env.DB.prepare(
        `DELETE FROM task_photos
         WHERE id=?`
      ).bind(row.id).run();

      console.log(JSON.stringify({
        event: 'task_photo_purged',
        taskId: row.task_id,
        photoId: row.id
      }));
    } catch (err) {
      console.error(JSON.stringify({
        event: 'task_photo_purge_failed',
        taskId: row.task_id,
        photoId: row.id,
        error: err?.message
      }));
    }
  }
}

export async function pruneOperationalHistory(env){
  // Preserve open-project work indefinitely; completed/cancelled task history is kept for 90 days.
  await env.DB.prepare(`DELETE FROM tasks WHERE status IN ('done','cancelled') AND datetime(updated_at)<datetime('now','-90 days') AND (project_id IS NULL OR project_id IN (SELECT id FROM projects WHERE status IN ('completed','archived')))` ).run();
  await env.DB.prepare(`DELETE FROM audit_logs WHERE datetime(created_at)<datetime('now','-90 days') AND entity_type NOT IN ('project')`).run();
  await env.DB.prepare(`DELETE FROM attendance WHERE date(shift_date)<date('now','-28 days')`).run();
  await env.DB.prepare(`DELETE FROM eod_reports WHERE date(report_date)<date('now','-90 days')`).run();
  await env.DB.prepare(`DELETE FROM shift_plans WHERE date(shift_date)<date('now','-90 days')`).run();
  await env.DB.prepare(`DELETE FROM reminder_sends WHERE datetime(created_at)<datetime('now','-90 days')`).run();
}

async function pruneSessionsAndOtps(env){await env.DB.batch([env.DB.prepare(`DELETE FROM sessions WHERE expires_at<CURRENT_TIMESTAMP`),env.DB.prepare(`DELETE FROM otp_codes WHERE expires_at<CURRENT_TIMESTAMP OR used_at IS NOT NULL`),env.DB.prepare(`DELETE FROM webhook_events WHERE datetime(received_at)<datetime('now','-30 days')`)]);}
async function suggestedSlots(env,workspaceId){const start=new Date();start.setUTCDate(start.getUTCDate()+1);const slots=[];for(let d=0;d<7&&slots.length<6;d++){const day=new Date(start);day.setUTCDate(start.getUTCDate()+d);for(const h of [9,11,14,16]){const s=new Date(day);s.setUTCHours(h,0,0,0);const e=new Date(s.getTime()+3600000),fb=await getFreeBusy(env,s.toISOString(),e.toISOString(),workspaceId).catch(()=>null),busy=fb?.calendars?.[env.GOOGLE_CALENDAR_ID||'primary']?.busy||[];if(!busy.length)slots.push({start:s.toISOString(),end:e.toISOString()});}}return slots;}
