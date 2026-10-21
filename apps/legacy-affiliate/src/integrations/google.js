import { randomId } from '../lib/crypto.js';
import { getGoogleAccessToken } from './google-auth.js';

async function googleHeaders(env, workspaceId='ws_futxperform') {
  const token = await getGoogleAccessToken(env, workspaceId);
  if (!token) throw new Error('Google account is not connected');
  return { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' };
}

async function googleJson(env, workspaceId, url, init = {}) {
  const response = await fetch(url, { ...init, headers: { ...(await googleHeaders(env, workspaceId)), ...(init.headers || {}) } });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Google API ${response.status}: ${text.slice(0, 500)}`);
  }
  if (response.status === 204) return null;
  return response.json();
}

export async function createCalendarMeeting(env, meeting, player, client) {
  let token;
  try { token = await getGoogleAccessToken(env, meeting.workspace_id); } catch {}
  if (!token) {
    return { googleEventId: `demo_${meeting.id}`, meetUrl: `https://meet.google.com/demo-${meeting.id.slice(-8)}`, demo: true };
  }
  const calendarId = encodeURIComponent(env.GOOGLE_CALENDAR_ID || 'primary');
  const url = `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?conferenceDataVersion=1&sendUpdates=all`;
  const body = {
    summary: meeting.title,
    description: `Hi ${player.first_name},

You have been invited to a meeting with Futxperform.

Please use the Google Meet link included in this calendar invitation to join at the scheduled time.

Meeting type: ${String(meeting.meeting_type || 'standard').replaceAll('_', ' ')}
Timezone: ${meeting.timezone || 'Asia/Manila'}

If you need to reschedule, please contact the Futxperform team.

Futxperform
Built by Players. For Players.`,
    start: { dateTime: meeting.start_at, timeZone: meeting.timezone || env.APP_TIMEZONE || 'Asia/Manila' },
    end: { dateTime: meeting.end_at, timeZone: meeting.timezone || env.APP_TIMEZONE || 'Asia/Manila' },
    attendees: [meeting.player_email_snapshot || player.email, meeting.client_email_snapshot || client.email].filter(Boolean).map((email) => ({ email })),
    conferenceData: { createRequest: { requestId: randomId('meet'), conferenceSolutionKey: { type: 'hangoutsMeet' } } }
  };
  const event = await googleJson(env, meeting.workspace_id, url, { method: 'POST', body: JSON.stringify(body) });
  const meetUrl = event.hangoutLink || event.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri || null;
  return { googleEventId: event.id, meetUrl, raw: event };
}

export async function getCalendarEvent(env, googleEventId, workspaceId='ws_futxperform') {
  if (!googleEventId || googleEventId.startsWith('demo_')) return null;
  const token = await getGoogleAccessToken(env, workspaceId);
  if (!token) return null;
  const calendarId = encodeURIComponent(env.GOOGLE_CALENDAR_ID || 'primary');
  const eventId = encodeURIComponent(googleEventId);
  const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${eventId}`, { headers: await googleHeaders(env, workspaceId) });
  if (response.status === 404 || response.status === 410) return { status:'cancelled', missing:true };
  if (!response.ok) throw new Error(`Google API ${response.status}: ${(await response.text()).slice(0,500)}`);
  return response.json();
}

export async function cancelCalendarMeeting(env, googleEventId, workspaceId='ws_futxperform') {
  if (!googleEventId || googleEventId.startsWith('demo_')) return { demo: true };
  const token = await getGoogleAccessToken(env, workspaceId);
  if (!token) return { skipped:true };
  const calendarId = encodeURIComponent(env.GOOGLE_CALENDAR_ID || 'primary');
  const eventId = encodeURIComponent(googleEventId);
  await googleJson(env, workspaceId, `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${eventId}?sendUpdates=all`, { method: 'DELETE' });
  return { cancelled: true };
}

export async function getFreeBusy(env, timeMin, timeMax, workspaceId='ws_futxperform') {
  const token = await getGoogleAccessToken(env, workspaceId);
  if (!token) return null;
  const calendarId = env.GOOGLE_CALENDAR_ID || 'primary';
  return googleJson(env, workspaceId, 'https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST', body: JSON.stringify({ timeMin, timeMax, items: [{ id: calendarId }] })
  });
}

export async function listActiveMeetParticipants(env, conferenceRecord, workspaceId='ws_futxperform') {
  if (!conferenceRecord) return [];
  const token = await getGoogleAccessToken(env, workspaceId); if (!token) return [];
  const parent = conferenceRecord.startsWith('conferenceRecords/') ? conferenceRecord : `conferenceRecords/${conferenceRecord}`;
  const url = `https://meet.googleapis.com/v2/${parent}/participants?filter=${encodeURIComponent('latest_end_time IS NULL')}&pageSize=250`;
  const data = await googleJson(env, workspaceId, url);
  return (data.participants || []).map((participant) => ({
    key: participant.name,
    displayName: participant.signedinUser?.displayName || participant.anonymousUser?.displayName || participant.phoneUser?.displayName || 'Participant',
    joinedAt: participant.earliestStartTime,
    active: !participant.latestEndTime
  }));
}

export function meetingCodeFromUrl(meetUrl) {
  if (!meetUrl) return null;
  try { return new URL(meetUrl).pathname.split('/').filter(Boolean)[0] || null; } catch { return null; }
}

export async function findConferenceRecordByMeetUrl(env, meetUrl, workspaceId='ws_futxperform') {
  const token = await getGoogleAccessToken(env, workspaceId); if (!token) return null;
  const meetingCode = meetingCodeFromUrl(meetUrl);
  if (!meetingCode || meetingCode.startsWith('demo-')) return null;
  const filter = `space.meeting_code = "${meetingCode}"`;
  const data = await googleJson(env, workspaceId, `https://meet.googleapis.com/v2/conferenceRecords?filter=${encodeURIComponent(filter)}&pageSize=10`);
  return (data.conferenceRecords || [])[0] || null;
}

export async function listMeetParticipants(env, conferenceRecord, activeOnly = false, workspaceId='ws_futxperform') {
  if (!conferenceRecord) return [];
  const token = await getGoogleAccessToken(env, workspaceId); if (!token) return [];
  const parent = conferenceRecord.startsWith('conferenceRecords/') ? conferenceRecord : `conferenceRecords/${conferenceRecord}`;
  const query = new URLSearchParams({ pageSize: '250' });
  if (activeOnly) query.set('filter', 'latest_end_time IS NULL');
  const data = await googleJson(env, workspaceId, `https://meet.googleapis.com/v2/${parent}/participants?${query.toString()}`);
  return (data.participants || []).map((participant) => ({
    key: participant.name,
    displayName: participant.signedinUser?.displayName || participant.anonymousUser?.displayName || participant.phoneUser?.displayName || 'Participant',
    joinedAt: participant.earliestStartTime,
    leftAt: participant.latestEndTime || null,
    active: !participant.latestEndTime
  }));
}
