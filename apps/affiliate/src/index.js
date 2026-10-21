import { json, error, readJson, cookie, pathMatch } from './lib/http.js';
import { loginWithPassword, setInitialPassword, createPasswordReset, resetPassword, getSessionUser, createHubLoginTicket, redeemHubLoginTicket, logout } from './lib/auth.js';
import { randomId, randomToken, sha256, encryptSecret, decryptSecret } from './lib/crypto.js';
import { ROLE_TABS, assertCan } from './lib/permissions.js';
import { audit } from './lib/audit.js';
import { notifyUser } from './lib/notifications.js';
import { deliverPlayerReminder, deliverUserEmail } from './integrations/email.js';
import { createCalendarMeeting, cancelCalendarMeeting, getFreeBusy, listActiveMeetParticipants } from './integrations/google.js';
import { createGoogleAuthUrl, finishGoogleOAuth, googleConnectionStatus, sendGmail } from './integrations/google-auth.js';
import { upsertLocalPlayerFromGhl, upsertLocalOpportunityFromGhl, upsertGhlContact, upsertGhlOpportunity, deleteGhlOpportunity, verifyGhlSignature, searchGhlContacts, syncGhlPlayers, updateGhlPaymentStatus } from './integrations/ghl.js';
import { runHourly, createDailyEodSnapshots, createWeeklyReport } from './jobs/scheduler.js';
import { WorkerEntrypoint } from 'cloudflare:workers';

const SESSION_COOKIE = 'fxp_session';
const DEFAULT_CLIENT_EMAIL = 'futxperform@gmail.com';

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url);

      if (url.pathname === '/oauth/google/callback') {
        return handleGoogleCallback(request, env, url);
      }

      if (url.pathname.startsWith('/webhooks/ghl')) {
        return handleGhlWebhook(request, env, ctx);
      }

      if (url.pathname.startsWith('/api/public/booking/')) {
        return handlePublicBooking(request, env, url);
      }

      if (url.pathname.startsWith('/api/')) {
        return handleApi(request, env, ctx, url);
      }

      if (!url.searchParams.has('reset') && request.headers.get('accept')?.includes('text/html')) {
        const user = await getSessionUser(env, request);
        if (!user) {
          return Response.redirect('https://futxperform-hub.futxperform.workers.dev/', 302);
        }
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(JSON.stringify({
        event: 'request_error',
        error: err?.message,
        stack: err?.stack
      }));

      return error(
        err?.message || 'Unexpected error',
        err?.status || 500
      );
    }
  },

  async scheduled(controller, env, ctx) {
    const job = async () => {
      if (controller.cron === '0 * * * *') {
        await runHourly(env);
        await purgeExpiredChat(env);
      }

      if (controller.cron === '0 14 * * *') {
        await createDailyEodSnapshots(env);
      }

      if (controller.cron === '0 15 * * FRI') {
        await createWeeklyReport(env, true);
      }

      if (controller.cron === '0 15 * * SUN') {
        await createWeeklyReport(env, false);
      }
    };

    ctx.waitUntil(job());
  }
};

async function handleApi(request, env, ctx, url) {
  const method = request.method.toUpperCase();

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const origin = request.headers.get('Origin');

    if (origin && origin !== url.origin) {
      return error('Cross-origin write rejected', 403);
    }
  }

  // PASSWORD LOGIN
  if (url.pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJson(request);

    try {
      const result = await loginWithPassword(
        env,
        body.email,
        body.password
      );

      if (result.requiresPasswordChange) {
        return json({
          ok: true,
          requiresPasswordChange: true,
          email: result.email,
          displayName: result.displayName,
          role: result.role
        });
      }

      return json(
        {
          ok: true,
          requiresPasswordChange: false,
          user: publicUser(result.user)
        },
        200,
        {
          'set-cookie': cookie(
            SESSION_COOKIE,
            result.token,
            { maxAge: result.maxAge }
          )
        }
      );
    } catch (err) {
      return json(
        {
          ok: false,
          error: err?.message || 'Login failed.'
        },
        err?.status || 401
      );
    }
  }

  // FIRST LOGIN - CREATE PERSONAL PASSWORD
  if (url.pathname === '/api/auth/set-password' && method === 'POST') {
    const body = await readJson(request);

    try {
      const result = await setInitialPassword(
        env,
        body.email,
        body.temporaryPassword,
        body.newPassword
      );

      return json(
        {
          ok: true,
          user: publicUser(result.user)
        },
        200,
        {
          'set-cookie': cookie(
            SESSION_COOKIE,
            result.token,
            { maxAge: result.maxAge }
          )
        }
      );
    } catch (err) {
      return json(
        {
          ok: false,
          error: err?.message || 'Unable to create password.'
        },
        err?.status || 400
      );
    }
  }

  // FORGOT PASSWORD - ALWAYS RETURN THE SAME PUBLIC MESSAGE
  if (url.pathname === '/api/auth/forgot-password' && method === 'POST') {
    const body = await readJson(request);
    const publicMessage =
      'If that email has an active Futxperform account, a password reset link has been sent.';

    try {
      const reset = await createPasswordReset(
        env,
        body.email
      );

      if (reset?.token && !reset.throttled) {
        const resetUrl = new URL(url.origin);
        resetUrl.pathname = '/';
        resetUrl.search = '';
        resetUrl.searchParams.set(
          'reset',
          reset.token
        );

        const greeting = reset.user.display_name
          ? `Hi ${reset.user.display_name},\n\n`
          : '';

        const delivery = await deliverUserEmail(
          env,
          reset.user,
          'Reset your Futxperform Affiliate password',
          `${greeting}` +
          'A password reset was requested for your Futxperform Affiliate account.\n\n' +
          `Reset your password here:\n${resetUrl.toString()}\n\n` +
          'This link expires in 15 minutes and can only be used once.\n\n' +
          'If you did not request this reset, you can ignore this email.'
        );

        if (!delivery?.delivered) {
          console.warn(JSON.stringify({
            event: 'password_reset_email_not_delivered',
            userId: reset.user.id,
            reason: delivery?.reason || 'unknown'
          }));
        }
      }
    } catch (err) {
      // Do not reveal whether an account exists or whether email delivery failed.
      console.error(JSON.stringify({
        event: 'password_reset_request_failed',
        error: err?.message
      }));
    }

    return json({
      ok: true,
      message: publicMessage
    });
  }

  // COMPLETE PASSWORD RESET
  if (url.pathname === '/api/auth/reset-password' && method === 'POST') {
    const body = await readJson(request);

    try {
      await resetPassword(
        env,
        body.token,
        body.newPassword
      );

      return json({
        ok: true,
        message: 'Password updated. You can now sign in.'
      });
    } catch (err) {
      return json(
        {
          ok: false,
          error:
            err?.message ||
            'Unable to reset password.'
        },
        err?.status || 400
      );
    }
  }

  // LOGOUT
  if (url.pathname === '/api/auth/logout' && method === 'POST') {
    await logout(env, request);

    return json(
      { ok: true },
      200,
      {
        'set-cookie': cookie(
          SESSION_COOKIE,
          '',
          { maxAge: 0 }
        )
      }
    );
  }

  // HUB SSO - CREATE A SHORT-LIVED, ONE-TIME AFFILIATE LOGIN TICKET
  if (url.pathname === '/api/auth/hub-ticket' && method === 'POST') {
    try {
      const result = await createHubLoginTicket(env, request);
      return json({ ok: true, ticket: result.token, expiresAt: result.expiresAt });
    } catch (err) {
      return error(err?.message || 'Unable to open Affiliate.', err?.status || 401);
    }
  }

  // HUB SSO - REDEEM THE TICKET ON THE AFFILIATE DOMAIN
  if (url.pathname === '/api/auth/hub-login' && method === 'GET') {
    try {
      const result = await redeemHubLoginTicket(env, url.searchParams.get('ticket'));
      return new Response(null, {
        status: 302,
        headers: {
          'Location': '/',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Set-Cookie': cookie(SESSION_COOKIE, result.token, { maxAge: result.maxAge })
        }
      });
    } catch {
      return Response.redirect('https://futxperform-hub.futxperform.workers.dev/', 302);
    }
  }

  const user = await getSessionUser(env, request);

  if (!user) {
    return error('Authentication required', 401);
  }

  if (url.pathname === '/api/chat-profile-avatar' && method === 'GET') {
    const profile = await env.DB.prepare(`SELECT chat_avatar_key FROM users WHERE id=? AND active=1`)
      .bind(user.id).first();
    if (!profile?.chat_avatar_key) return error('Profile picture not found', 404);
    const avatar = await env.FILES.get(profile.chat_avatar_key);
    if (!avatar?.body) return error('Profile picture not found', 404);
    return new Response(avatar.body, { headers: {
      'Content-Type': avatar.httpMetadata?.contentType || 'image/jpeg',
      'Cache-Control': 'private, max-age=300'
    }});
  }

  if (url.pathname.startsWith('/api/shared-chat/')) {
    return sharedChatHttp(request, env, url, user);
  }

  if (
    user.role === 'trainee' &&
    !traineeRouteAllowed(url.pathname)
  ) {
    return error(
      'This feature is not available to trainee accounts',
      403
    );
  }

  let params;

  if (url.pathname === '/api/bootstrap' && method === 'GET') {
    return bootstrap(env, user);
  }

  if (url.pathname === '/api/dashboard' && method === 'GET') {
    return dashboard(env, user);
  }

  if (url.pathname === '/api/debug/ghl-fields' && method === 'GET') {
  const response = await fetch(
    `${env.GHL_API_BASE}/locations/${encodeURIComponent(env.GHL_LOCATION_ID)}/customFields?model=contact`,
    {
      headers: {
        Authorization: `Bearer ${env.GHL_ACCESS_TOKEN}`,
        Version: '2021-07-28',
        Accept: 'application/json'
      }
    }
  );

  const text = await response.text();

  if (!response.ok) {
    return new Response(text, {
      status: response.status,
      headers: {
        'content-type': 'application/json'
      }
    });
  }

  const data = JSON.parse(text);

  const fields =
    data.customFields ||
    data.fields ||
    [];

  const matches = fields
    .map(field => ({
      id: field.id,
      name:
        field.name ||
        field.fieldName ||
        '',
      fieldKey:
        field.fieldKey ||
        field.key ||
        ''
    }))
    .filter(field =>
      String(field.name)
        .toLowerCase()
        .includes('opportunity') ||
      String(field.fieldKey)
        .toLowerCase()
        .includes('opportunity')
    );

  return new Response(
    JSON.stringify(
      { fields: matches },
      null,
      2
    ),
    {
      headers: {
        'content-type': 'application/json'
      }
    }
  );
}

  if (url.pathname === '/api/chat/users' && method === 'GET') {
  return listChatUsers(env, user);
}

let dmMessagesMatch = pathMatch(
  url.pathname,
  '/api/chat/dm/:userId/messages'
);

if (dmMessagesMatch && method === 'GET') {
  return listDirectMessages(
    env,
    user,
    dmMessagesMatch.userId
  );
}

if (dmMessagesMatch && method === 'POST') {
  return postDirectMessage(
    request,
    env,
    user,
    dmMessagesMatch.userId
  );
}

let dmSocketMatch = pathMatch(
  url.pathname,
  '/api/chat/dm/:userId/ws'
);

if (dmSocketMatch && method === 'GET') {
  return openDirectMessageSocket(
    request,
    env,
    user,
    dmSocketMatch.userId
  );
}

  if (url.pathname === '/api/status' && method === 'POST') {
    return updatePresence(request, env, user);
  }

  if (url.pathname === '/api/staff' && method === 'GET') {
    return listStaff(env, user);
  }

  if (url.pathname === '/api/google/status' && method === 'GET') {
    return json({
      ok: true,
      ...await googleConnectionStatus(
        env,
        user.workspace_id
      )
    });
  }

  if (url.pathname === '/api/google/connect' && method === 'POST') {
    if (!['admin', 'client'].includes(user.role)) {
      return error(
        'Only Admin or Jaden can connect Google',
        403
      );
    }

    const authUrl = await createGoogleAuthUrl(
      env,
      user,
      url.origin
    );

    return json({
      ok: true,
      url: authUrl
    });
  }

  if (url.pathname === '/api/players' && method === 'GET') {
    return listPlayers(env, user, url);
  }

  if (url.pathname === '/api/players/sync-ghl' && method === 'POST') {
    return syncPlayersFromGhl(
      request,
      env,
      user
    );
  }
  if (url.pathname === '/api/players/search' && method === 'GET') {
    return searchPlayers(env, user, url);
  }

  if (url.pathname === '/api/players' && method === 'POST') {
    return createPlayer(request, env, user);
  }

  params = pathMatch(url.pathname, '/api/players/:id/photos');

  if (params && method === 'GET') {
    return listPlayerPhotos(env, user, params.id);
  }

  if (params && method === 'POST') {
    return uploadPlayerPhoto(request, env, user, params.id);
  }

  params = pathMatch(url.pathname, '/api/player-photos/:id');

  if (params && method === 'GET') {
    return viewPlayerPhoto(env, user, params.id);
  }

  if (params && method === 'DELETE') {
    return deletePlayerPhoto(env, user, params.id);
  }

  params = pathMatch(url.pathname, '/api/players/:id');

  if (params && method === 'PATCH') {
    return updatePlayer(request, env, user, params.id);
  }

  if (params && method === 'DELETE') {
    return deletePlayer(env, user, params.id);
  }

  if (url.pathname === '/api/meetings' && method === 'GET') {
    return listMeetings(env, user, url);
  }

  if (url.pathname === '/api/meetings' && method === 'POST') {
    return createMeeting(request, env, user, ctx);
  }

  params = pathMatch(url.pathname, '/api/meetings/:id/status');

  if (params && method === 'POST') {
    return updateMeetingStatus(
      request,
      env,
      user,
      params.id,
      ctx
    );
  }

  params = pathMatch(url.pathname, '/api/meetings/:id/presence');

  if (params && method === 'GET') {
    return meetingPresence(env, user, params.id);
  }

  params = pathMatch(url.pathname, '/api/meetings/:id/reschedule-slots');

  if (params && method === 'GET') {
    return rescheduleSlots(env, user, params.id);
  }

  params = pathMatch(url.pathname, '/api/meetings/:id/remind');

  if (params && method === 'POST') {
    return sendMeetingReminder(
      request,
      env,
      user,
      params.id
    );
  }

  if (url.pathname === '/api/sixth-week/links' && method === 'POST') {
    return createSixthWeekLink(
      request,
      env,
      user,
      url
    );
  }

  if (url.pathname === '/api/sixth-week/remind' && method === 'POST') {
    return sendSixthWeekReminder(
      request,
      env,
      user
    );
  }
  if (url.pathname === '/api/sixth-week/outcomes' && method === 'GET') {
    return listSixthWeekOutcomes(
      env,
      user
    );
  }

  params = pathMatch(
    url.pathname,
    '/api/sixth-week/:playerId/done'
  );

  if (params && method === 'POST') {
    return markSixthWeekDone(
      request,
      env,
      user,
      params.playerId
    );
  }

  params = pathMatch(
    url.pathname,
    '/api/sixth-week/:playerId/reschedule'
  );

  if (params && method === 'POST') {
    return markSixthWeekReschedule(
      request,
      env,
      user,
      params.playerId
    );
  }

  if (url.pathname === '/api/email-templates' && method === 'GET') {
    return listEmailTemplates(env, user);
  }

  params = pathMatch(url.pathname, '/api/email-templates/:key');

  if (params && method === 'PATCH') {
    return updateEmailTemplate(
      request,
      env,
      user,
      params.key
    );
  }

  if (url.pathname === '/api/payments' && method === 'GET') {
    return listPayments(env, user);
  }

  if (url.pathname === '/api/payments' && method === 'POST') {
    return createPayment(request, env, user);
  }

  params = pathMatch(url.pathname, '/api/payments/:id');

  if (params && method === 'PATCH') {
    return updatePayment(
      request,
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/payments/:id/remind');

  if (params && method === 'POST') {
    return sendPaymentReminder(
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/payments/:id/paid-in-full');

  if (params && method === 'POST') {
    return markPaymentPaidInFull(
      env,
      user,
      params.id
    );
  }


  if (url.pathname === '/api/tasks' && method === 'GET') {
    return listTasks(env, user, url);
  }

  if (url.pathname === '/api/tasks' && method === 'POST') {
    return createTask(request, env, user);
  }

  params = pathMatch(url.pathname, '/api/tasks/:id/claim');

  if (params && method === 'POST') {
    return claimTask(
      request,
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/tasks/:id/assign');

  if (params && method === 'POST') {
    return assignTask(
      request,
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/tasks/:id/update');

  if (params && method === 'POST') {
    return postTaskUpdate(
      request,
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/tasks/:id/updates');

  if (params && method === 'GET') {
    return listTaskUpdates(
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/tasks/:id/photo');

  if (params && method === 'POST') {
    return uploadTaskPhoto(
      request,
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/task-photos/:id');

  if (params && method === 'GET') {
    return viewTaskPhoto(
      env,
      user,
      params.id
    );
  }

  if (url.pathname === '/api/projects' && method === 'GET') {
    return listProjects(env, user);
  }

  if (url.pathname === '/api/projects' && method === 'POST') {
    return createProject(request, env, user);
  }

  params = pathMatch(url.pathname, '/api/projects/:id');

  if (params && method === 'GET') {
    return getProject(env, user, params.id);
  }

  if (params && method === 'PATCH') {
    return updateProject(
      request,
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/projects/:id/updates');

  if (params && method === 'POST') {
    return postProjectUpdate(
      request,
      env,
      user,
      params.id
    );
  }

  if (url.pathname === '/api/opportunities' && method === 'GET') {
    return listOpportunities(env, user);
  }

  if (url.pathname === '/api/opportunities' && method === 'POST') {
    return createOpportunity(
      request,
      env,
      user
    );
  }

  params = pathMatch(url.pathname, '/api/opportunities/:id');

  if (params && method === 'PATCH') {
    return updateOpportunity(
      request,
      env,
      user,
      params.id
    );
  }

  if (params && method === 'DELETE') {
    return deleteOpportunity(
      env,
      user,
      params.id
    );
  }

  if (url.pathname === '/api/shift-plan' && method === 'GET') {
    return listShiftPlan(env, user, url);
  }

  if (url.pathname === '/api/shift-plan' && method === 'POST') {
    return addShiftPlanItem(
      request,
      env,
      user
    );
  }

  params = pathMatch(url.pathname, '/api/shift-plan/:id');

  if (params && method === 'PATCH') {
    return updateShiftPlanItem(
      request,
      env,
      user,
      params.id
    );
  }

  if (params && method === 'DELETE') {
    return deleteShiftPlanItem(
      env,
      user,
      params.id
    );
  }

  if (url.pathname === '/api/attendance' && method === 'GET') {
    return listAttendance(env, user, url);
  }

  if (url.pathname === '/api/attendance/clock-in' && method === 'POST') {
    return clockIn(env, user);
  }

  if (url.pathname === '/api/attendance/clock-out' && method === 'POST') {
    return clockOut(request, env, user);
  }

  if (url.pathname === '/api/attendance/break-start' && method === 'POST') {
    return startBreak(env, user);
  }

  if (url.pathname === '/api/attendance/break-end' && method === 'POST') {
    return endBreak(env, user);
  }

  if (url.pathname === '/api/eod' && method === 'GET') {
    return listEodReports(env, user, url);
  }

  if (url.pathname === '/api/eod' && method === 'POST') {
    return saveEodReport(request, env, user);
  }

  if (url.pathname === '/api/reports/weekly' && method === 'GET') {
    return weeklyReport(env, user, url);
  }

  if (url.pathname === '/api/notes' && method === 'GET') {
    return getPersonalNote(env, user);
  }

  if (url.pathname === '/api/notes' && method === 'PATCH') {
    return savePersonalNote(request, env, user);
  }

  if (url.pathname === '/api/notes' && method === 'DELETE') {
    return clearPersonalNote(env, user);
  }

  if (url.pathname === '/api/vault' && method === 'GET') {
    return listVault(env, user);
  }

  if (url.pathname === '/api/vault' && method === 'POST') {
    return createVaultEntry(
      request,
      env,
      user
    );
  }

  params = pathMatch(url.pathname, '/api/vault/:id/reveal');

  if (params && method === 'POST') {
    return revealVaultEntry(
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/vault/:id');

  if (params && method === 'PATCH') {
    return updateVaultEntry(
      request,
      env,
      user,
      params.id
    );
  }

  if (url.pathname === '/api/files' && method === 'GET') {
    return listFiles(env, user);
  }

  if (url.pathname === '/api/files' && method === 'POST') {
    return uploadFile(
      request,
      env,
      user
    );
  }

  if (url.pathname === '/api/files/links' && method === 'POST') {
    return createSharedLink(
      request,
      env,
      user
    );
  }

  params = pathMatch(url.pathname, '/api/files/:id/view');

  if (params && method === 'GET') {
    return downloadFile(
      env,
      user,
      params.id,
      true
    );
  }

  params = pathMatch(url.pathname, '/api/files/:id');

  if (params && method === 'GET') {
    return downloadFile(
      env,
      user,
      params.id,
      false
    );
  }

  if (params && method === 'PUT') {
    return replaceFile(
      request,
      env,
      user,
      params.id
    );
  }

  if (params && method === 'PATCH') {
    return updateFile(
      request,
      env,
      user,
      params.id
    );
  }

  if (params && method === 'DELETE') {
    return deleteFile(
      env,
      user,
      params.id
    );
  }

  if (url.pathname === '/api/audit' && method === 'GET') {
    return listAudit(env, user, url);
  }

  if (url.pathname === '/api/admin/access' && method === 'GET') {
    return adminAccessList(env, user);
  }

  if (url.pathname === '/api/admin/hub-access' && method === 'POST') {
    return updateHubAccess(request, env, user);
  }

  if (url.pathname === '/api/admin/access' && method === 'POST') {
    return adminCreateAccess(
      request,
      env,
      user
    );
  }

  params = pathMatch(
    url.pathname,
    '/api/admin/access/:id/reset-password'
  );

  if (params && method === 'POST') {
    return adminResetAccessPassword(
      env,
      user,
      params.id
    );
  }

  params = pathMatch(url.pathname, '/api/admin/access/:id');

  if (params && method === 'PATCH') {
    return adminUpdateAccess(
      request,
      env,
      user,
      params.id
    );
  }

  if (params && method === 'DELETE') {
    return adminRemoveAccess(
      env,
      user,
      params.id
    );
  }

  if (url.pathname === '/api/admin/maintenance' && method === 'GET') {
    return adminMaintenance(env, user);
  }

  return error('Route not found', 404);
}

function traineeRouteAllowed(path) {
  return path === '/api/bootstrap' ||
    path === '/api/dashboard' ||
    path === '/api/auth/logout' ||
    path === '/api/tasks' ||
    path.startsWith('/api/tasks/') ||
    path.startsWith('/api/task-photos/') ||
    path === '/api/projects' ||
    path.startsWith('/api/projects/') ||
    path === '/api/files' ||
    path.startsWith('/api/files/') ||
    path === '/api/reports/weekly' ||
    path === '/api/audit' ||
    path === '/api/attendance' ||
    path.startsWith('/api/attendance/') ||
    path === '/api/eod' ||
    path === '/api/notes' ||
    path === '/api/shift-plan' ||
    path.startsWith('/api/shift-plan/');
}

async function bootstrap(env, user) {
  const workspace = await env.DB.prepare(
    `SELECT id,name,affiliate_code,timezone
     FROM workspaces
     WHERE id=?`
  ).bind(user.workspace_id).first();

  const hubAccess = await effectiveHubAccess(env, user);

  return json({
    ok: true,
    user: { ...publicUser(user), hubAccess },
    workspace,
    tabs: ROLE_TABS[user.role]
  });
}

async function dashboard(env, user) {
  const ws = user.workspace_id;

  const staffPromise = env.DB.prepare(
    `SELECT id,display_name,email,role,presence_status,
            availability_status,last_seen_at
     FROM users
     WHERE workspace_id=?
       AND active=1
       AND role IN ('admin','staff','trainee')
     ORDER BY display_name`
  ).bind(ws).all();

  const tasksPromise = env.DB.prepare(
    `SELECT
       t.*,
       GROUP_CONCAT(u.display_name, ', ') assignees
     FROM tasks t
     LEFT JOIN task_assignees ta ON ta.task_id=t.id
     LEFT JOIN users u ON u.id=ta.user_id
     WHERE t.workspace_id=?
       AND t.status NOT IN ('done','cancelled')
     GROUP BY t.id
     ORDER BY
       CASE t.priority
         WHEN 'urgent' THEN 0
         WHEN 'high' THEN 1
         ELSE 2
       END,
       t.due_at
     LIMIT 30`
  ).bind(ws).all();

  const meetingsPromise =
    user.role === 'trainee'
      ? Promise.resolve({ results: [] })
      : env.DB.prepare(
          `SELECT m.*,p.first_name,p.last_name
           FROM meetings m
           JOIN players p ON p.id=m.player_id
           WHERE m.workspace_id=?
             AND m.status IN ('scheduled','live')
             AND datetime(m.start_at)>=datetime('now','-2 hours')
           ORDER BY m.start_at
           LIMIT 12`
        ).bind(ws).all();

  const [staff, tasks, meetings] = await Promise.all([
    staffPromise,
    tasksPromise,
    meetingsPromise
  ]);

  const shift = await loadShiftForUser(
    env,
    user,
    localDateInZone(new Date(), 'Asia/Manila')
  );

  return json({
    ok: true,
    staff: staff.results || [],
    tasks: tasks.results || [],
    meetings: meetings.results || [],
    shiftPlan: shift
  });
}

async function updatePresence(request, env, user) {
  assertCan(user, 'update_presence');

  const body = await readJson(request);

  const status = [
    'available',
    'dnd',
    'meeting',
    'break'
  ].includes(body.status)
    ? body.status
    : 'available';

  await env.DB.prepare(
    `UPDATE users
     SET availability_status=?,
         last_seen_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(status, user.id).run();

  await audit(
    env,
    user,
    'presence.update',
    'user',
    user.id,
    { status }
  );

  return json({
    ok: true,
    status
  });
}

async function listStaff(env, user) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const rows = await env.DB.prepare(
    `SELECT id,display_name,email,role,presence_status,
            availability_status,last_seen_at
     FROM users
     WHERE workspace_id=?
       AND active=1
       AND role IN ('admin','staff','trainee')
     ORDER BY display_name`
  ).bind(user.workspace_id).all();

  return json({
    ok: true,
    staff: rows.results || []
  });
}

async function listPlayers(env, user, url) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }


  const activity = String(
    url?.searchParams.get('activity') || ''
  ).trim();

  const q = String(
    url?.searchParams.get('q') || ''
  ).trim();

  let sql =
    `SELECT p.*,
      (SELECT COUNT(*)
       FROM player_photos pp
       WHERE pp.player_id=p.id) AS photo_count
     FROM players p
     WHERE p.workspace_id=?`;

  const binds = [user.workspace_id];

  if (['signed', 'trial'].includes(activity)) {
    sql += ` AND p.activity_type=?`;
    binds.push(activity);
  }

  if (q) {
    const like = `%${q}%`;

    sql +=
      ` AND (
          p.first_name LIKE ?
          OR p.last_name LIKE ?
          OR p.email LIKE ?
          OR p.country LIKE ?
          OR p.division LIKE ?
          OR p.notes LIKE ?
        )`;

    binds.push(
      like,
      like,
      like,
      like,
      like,
      like
    );
  }

  sql +=
    ` ORDER BY
        p.updated_at DESC,
        p.first_name,
        p.last_name`;

  const rows = await env.DB.prepare(sql)
    .bind(...binds)
    .all();

  return json({
    ok: true,
    players: rows.results || []
  });
}

async function syncPlayersFromGhl(
  request,
  env,
  user
) {
  assertCan(
    user,
    'manage_players'
  );

  const body =
    await readJson(request);

  const page =
    Math.max(
      1,
      Number(body?.page || 1)
    );

  const pageLimit =
    Math.min(
      Math.max(
        Number(
          body?.pageLimit || 10
        ),
        1
      ),
      10
    );

  const result =
    await syncGhlPlayers(
      env,
      {
        page,
        pageLimit
      }
    );

  await audit(
    env,
    user,
    'players.ghl_sync',
    'workspace',
    user.workspace_id,
    {
      page:
        result.page,

      synced:
        result.synced,

      active:
        result.active,

      withProgramStartDate:
        result.withProgramStartDate,

      total:
        result.total
    }
  );

  return json(result);
}
async function searchPlayers(env, user, url) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const q = String(
    url.searchParams.get('q') || ''
  ).trim();

  if (q.length < 1) {
    return json({
      ok: true,
      players: []
    });
  }

  if (
    env.GHL_ACCESS_TOKEN &&
    env.GHL_LOCATION_ID
  ) {
    const contacts = await searchGhlContacts(
  env,
  q,
  12
).catch(err => {
  console.error('GHL CONTACT SEARCH ERROR:', err?.message || err);
  throw err;
});

    for (const contact of contacts) {
      await upsertLocalPlayerFromGhl(
        env,
        contact
      ).catch(() => {});
    }
  }

  const like = `%${q}%`;

  const rows = await env.DB.prepare(
    `SELECT *
     FROM players
     WHERE workspace_id=?
       AND (
         first_name LIKE ?
         OR last_name LIKE ?
         OR email LIKE ?
       )
     ORDER BY first_name,last_name
     LIMIT 12`
  ).bind(
    user.workspace_id,
    like,
    like,
    like
  ).all();

  return json({
    ok: true,
    players: rows.results || [],
    source: env.GHL_ACCESS_TOKEN
      ? 'ghl-mirror'
      : 'local'
  });
}

async function createPlayer(request, env, user) {
  assertCan(user, 'manage_players');

  const b = await readJson(request);

  if (!b.firstName) {
    return error('First name required');
  }

  const activityType =
    ['signed', 'trial'].includes(b.activityType)
      ? b.activityType
      : b.signedAt
        ? 'signed'
        : 'trial';

  const id = randomId('player');

  await env.DB.prepare(
    `INSERT INTO players(
       id,
       workspace_id,
       first_name,
       last_name,
       email,
       phone,
       signed_at,
       program_start_date,
       player_status,
       country,
       division,
       activity_type,
       notes,
       cv_url,
       video_url,
       transfermarkt_url
     )
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    id,
    user.workspace_id,
    b.firstName,
    b.lastName || '',
    b.email || null,
    b.phone || null,
    activityType === 'signed'
      ? (
          b.signedAt ||
          new Date().toISOString().slice(0, 10)
        )
      : null,
    b.programStartDate || null,
    b.status || 'active',
    b.country || null,
    b.division || null,
    activityType,
    b.notes || null,
    normalizeHttpUrl(b.cvUrl) || null,
    normalizeHttpUrl(b.videoUrl) || null,
    normalizeHttpUrl(b.transfermarktUrl) || null
  ).run();

  const player = await env.DB.prepare(
    `SELECT *
     FROM players
     WHERE id=?`
  ).bind(id).first();

  const sync = await upsertGhlContact(
    env,
    player
  ).catch(() => null);

  if (sync?.id) {
    await env.DB.prepare(
      `UPDATE players
       SET ghl_contact_id=?
       WHERE id=?`
    ).bind(sync.id, id).run();
  }

  await audit(
    env,
    user,
    'player.create',
    'player',
    id,
    {
      email: b.email,
      country: b.country,
      division: b.division,
      activityType
    }
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function updatePlayer(request, env, user, id) {
  assertCan(user, 'manage_players');

  const b = await readJson(request);

  const player = await env.DB.prepare(
    `SELECT *
     FROM players
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!player) {
    return error('Player not found', 404);
  }

  const activityType =
    ['signed', 'trial'].includes(b.activityType)
      ? b.activityType
      : player.activity_type;

  const signedAt =
    activityType === 'signed'
      ? (
          b.signedAt ??
          player.signed_at ??
          new Date().toISOString().slice(0, 10)
        )
      : null;

  await env.DB.prepare(
    `UPDATE players
     SET
       first_name=?,
       last_name=?,
       email=?,
       phone=?,
       signed_at=?,
       program_start_date=?,
       player_status=?,
       country=?,
       division=?,
       activity_type=?,
       notes=?,
       cv_url=?,
       video_url=?,
       transfermarkt_url=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    b.firstName ?? player.first_name,
    b.lastName ?? player.last_name,
    b.email ?? player.email,
    b.phone ?? player.phone,
    signedAt,
    b.programStartDate ?? player.program_start_date,
    b.status ?? player.player_status,
    b.country ?? player.country,
    b.division ?? player.division,
    activityType,
    b.notes ?? player.notes,
    b.cvUrl !== undefined
      ? normalizeHttpUrl(b.cvUrl) || null
      : player.cv_url,
    b.videoUrl !== undefined
      ? normalizeHttpUrl(b.videoUrl) || null
      : player.video_url,
    b.transfermarktUrl !== undefined
      ? normalizeHttpUrl(b.transfermarktUrl) || null
      : player.transfermarkt_url,
    id
  ).run();

  await audit(
    env,
    user,
    'player.update',
    'player',
    id,
    {
      ...b,
      activityType
    }
  );

  return json({
    ok: true
  });
}

async function deletePlayer(env, user, id) {
  assertCan(user, 'manage_players');

  await env.DB.prepare(
    `DELETE FROM players
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).run();

  await audit(
    env,
    user,
    'player.delete',
    'player',
    id,
    {}
  );

  return json({
    ok: true
  });
}

async function listPlayerPhotos(env, user, playerId) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const player = await env.DB.prepare(
    `SELECT id
     FROM players
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    playerId,
    user.workspace_id
  ).first();

  if (!player) {
    return error('Player not found', 404);
  }

  const rows = await env.DB.prepare(
    `SELECT
       pp.id,
       pp.player_id,
       pp.filename,
       pp.content_type,
       pp.size_bytes,
       pp.created_at,
       u.display_name uploaded_by
     FROM player_photos pp
     LEFT JOIN users u
       ON u.id=pp.uploaded_by_user_id
     WHERE pp.player_id=?
       AND pp.workspace_id=?
     ORDER BY pp.created_at DESC`
  ).bind(
    playerId,
    user.workspace_id
  ).all();

  return json({
    ok: true,
    photos: rows.results || []
  });
}

async function uploadPlayerPhoto(
  request,
  env,
  user,
  playerId
) {
  assertCan(user, 'manage_players');

  const player = await env.DB.prepare(
    `SELECT id,first_name,last_name
     FROM players
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    playerId,
    user.workspace_id
  ).first();

  if (!player) {
    return error('Player not found', 404);
  }

  const form = await request.formData();
  const file = form.get('file');

  if (!(file instanceof File)) {
    return error('Photo file required');
  }

  if (
    !String(file.type || '').startsWith('image/')
  ) {
    return error(
      'Only image files can be uploaded',
      415
    );
  }

  if (file.size > 12 * 1024 * 1024) {
    return error(
      'Photo must be 12 MB or smaller',
      413
    );
  }

  const id = randomId('photo');

  const safe = String(
    file.name || 'photo'
  ).replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );

  const key =
    `${user.workspace_id}/player-photos/` +
    `${playerId}/${id}-${safe}`;

  await env.FILES.put(
    key,
    file.stream(),
    {
      httpMetadata: {
        contentType:
          file.type || 'image/jpeg'
      },
      customMetadata: {
        playerId,
        uploadedBy: user.id
      }
    }
  );

  await env.DB.prepare(
    `INSERT INTO player_photos(
       id,
       workspace_id,
       player_id,
       r2_key,
       filename,
       content_type,
       size_bytes,
       uploaded_by_user_id
     )
     VALUES(?,?,?,?,?,?,?,?)`
  ).bind(
    id,
    user.workspace_id,
    playerId,
    key,
    file.name || 'Player photo',
    file.type || 'image/jpeg',
    file.size,
    user.id
  ).run();

  await audit(
    env,
    user,
    'player.photo_upload',
    'player',
    playerId,
    {
      photoId: id,
      filename: file.name,
      size: file.size
    }
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function viewPlayerPhoto(env, user, id) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const row = await env.DB.prepare(
    `SELECT pp.*
     FROM player_photos pp
     JOIN players p
       ON p.id=pp.player_id
     WHERE pp.id=?
       AND pp.workspace_id=?
       AND p.workspace_id=?`
  ).bind(
    id,
    user.workspace_id,
    user.workspace_id
  ).first();

  if (!row) {
    return error('Photo not found', 404);
  }

  const obj = await env.FILES.get(row.r2_key);

  if (!obj) {
    return error('Photo object missing', 404);
  }

  return new Response(
    obj.body,
    {
      headers: {
        'content-type':
          row.content_type || 'image/jpeg',

        'content-disposition':
          `inline; filename="${String(
            row.filename || 'photo'
          ).replaceAll('"', '')}"`,

        'cache-control':
          'private, max-age=300'
      }
    }
  );
}

async function deletePlayerPhoto(env, user, id) {
  assertCan(user, 'manage_players');

  const row = await env.DB.prepare(
    `SELECT *
     FROM player_photos
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!row) {
    return error('Photo not found', 404);
  }

  await env.FILES.delete(row.r2_key);

  await env.DB.prepare(
    `DELETE FROM player_photos
     WHERE id=?`
  ).bind(id).run();

  await audit(
    env,
    user,
    'player.photo_delete',
    'player',
    row.player_id,
    {
      photoId: id,
      filename: row.filename
    }
  );

  return json({
    ok: true
  });
}

async function listMeetings(env, user, url) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const archived =
    url.searchParams.get('archived') === '1';

  const where = archived
    ? `m.status='archived'
       AND datetime(m.purge_after)>datetime('now')`
    : `m.status!='archived'`;

  const rows = await env.DB.prepare(
    `SELECT
       m.*,
       p.first_name,
       p.last_name,
       p.email
     FROM meetings m
     JOIN players p
       ON p.id=m.player_id
     WHERE m.workspace_id=?
       AND ${where}
     ORDER BY m.start_at`
  ).bind(user.workspace_id).all();

  return json({
    ok: true,
    meetings: rows.results || []
  });
}

async function createMeeting(
  request,
  env,
  user,
  ctx
) {
  assertCan(user, 'create_meeting');

  const b = await readJson(request);

  if (!b.startLocal) {
    return error('Start date/time required');
  }

  const player = b.playerId
    ? await env.DB.prepare(
        `SELECT *
         FROM players
         WHERE id=?
           AND workspace_id=?`
      ).bind(
        b.playerId,
        user.workspace_id
      ).first()
    : await ensureManualPlayer(
        env,
        user,
        {
          name: b.participantName,
          email: b.playerEmail
        }
      );

  if (!player) {
    return error(
      'Player or recipient not found',
      404
    );
  }

  const jaden =
    await env.DB.prepare(
      `SELECT *
       FROM users
       WHERE workspace_id=?
         AND role='client'
         AND active=1
       ORDER BY created_at
       LIMIT 1`
    ).bind(
      user.workspace_id
    ).first() || user;

  const timezone =
    b.timezone || 'Asia/Manila';

  const startAt = zonedLocalToIso(
    b.startLocal,
    timezone
  );

  const endAt = new Date(
    Date.parse(startAt) + 60 * 60000
  ).toISOString();

  const playerEmail = String(
    b.playerEmail ||
    player.email ||
    ''
  ).trim();

  const jadenEmail = String(
    b.clientEmail ||
    DEFAULT_CLIENT_EMAIL
  ).trim();

  if (!playerEmail) {
    return error('Recipient email required');
  }

  const id = randomId('meeting');

  const title = String(
    b.title ||
    `${player.first_name} ` +
    `${player.last_name} • Futxperform Meeting`
  ).trim();

  const meeting = {
    id,
    workspace_id: user.workspace_id,
    player_id: player.id,
    client_user_id: jaden.id,
    title,
    meeting_type:
      b.meetingType || 'standard',
    start_at: startAt,
    end_at: endAt,
    timezone,
    player_email_snapshot:
      playerEmail,
    client_email_snapshot:
      jadenEmail
  };

  await env.DB.prepare(
    `INSERT INTO meetings(
       id,
       workspace_id,
       player_id,
       client_user_id,
       title,
       meeting_type,
       start_at,
       end_at,
       timezone,
       status,
       player_email_snapshot,
       client_email_snapshot
     )
     VALUES(
       ?,?,?,?,?,?,?,?,?,
       'scheduled',?,?
     )`
  ).bind(
    id,
    user.workspace_id,
    player.id,
    jaden.id,
    title,
    meeting.meeting_type,
    startAt,
    endAt,
    timezone,
    playerEmail,
    jadenEmail
  ).run();

  const google = await createCalendarMeeting(
    env,
    meeting,
    player,
    {
      ...jaden,
      email: jadenEmail
    }
  );

  await env.DB.prepare(
    `UPDATE meetings
     SET
       google_event_id=?,
       meet_url=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    google.googleEventId || null,
    google.meetUrl || null,
    id
  ).run();

  if (player.email !== playerEmail) {
    await env.DB.prepare(
      `UPDATE players
       SET
         email=?,
         updated_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(
      playerEmail,
      player.id
    ).run();
  }

  await audit(
    env,
    user,
    'meeting.create',
    'meeting',
    id,
    {
      playerId: player.id,
      startAt,
      timezone,
      playerEmail,
      jadenEmail,
      title
    }
  );

  return json({
    ok: true,
    id,
    meetUrl: google.meetUrl,
    demo: !!google.demo,
    startAt,
    endAt,
    timezone
  }, 201);
}

async function updateMeetingStatus(
  request,
  env,
  user,
  id,
  ctx
) {
  assertCan(user, 'create_meeting');

  const b = await readJson(request);

  const m = await env.DB.prepare(
    `SELECT *
     FROM meetings
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!m) {
    return error('Meeting not found', 404);
  }

  const status = [
    'scheduled',
    'live',
    'completed',
    'cancelled',
    'no_show_player',
    'no_show_client',
    'no_show_unknown'
  ].includes(b.status)
    ? b.status
    : null;

  if (!status) {
    return error('Invalid status');
  }

  await env.DB.prepare(
    `UPDATE meetings
     SET
       status=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    status,
    id
  ).run();

  if (status === 'cancelled') {
    ctx.waitUntil(
      cancelCalendarMeeting(
        env,
        m.google_event_id,
        user.workspace_id
      ).catch(() => {})
    );

    ctx.waitUntil(
      sendRescheduleNotifications(
        env,
        m
      ).catch(() => {})
    );
  }

  await audit(
    env,
    user,
    'meeting.status',
    'meeting',
    id,
    { status }
  );

  return json({
    ok: true
  });
}

async function meetingPresence(
  env,
  user,
  id
) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const m = await env.DB.prepare(
    `SELECT *
     FROM meetings
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!m) {
    return error('Meeting not found', 404);
  }

  const participants =
    await listActiveMeetParticipants(
      env,
      m.google_conference_record,
      user.workspace_id
    ).catch(() => []);

  return json({
    ok: true,
    participants,
    source:
      m.google_conference_record
        ? 'google_meet'
        : 'not-linked'
  });
}

async function rescheduleSlots(
  env,
  user,
  id
) {
  const m = await env.DB.prepare(
    `SELECT *
     FROM meetings
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!m) {
    return error('Meeting not found', 404);
  }

  return json({
    ok: true,
    slots: await computeSuggestedSlots(
      env,
      m
    )
  });
}

async function createSixthWeekLink(
  request,
  env,
  user,
  url
) {
  if (!['admin', 'client'].includes(user.role)) {
    return error(
      'Only Admin or Jaden can create 6th-week booking links',
      403
    );
  }

  const b = await readJson(request);

  const p = await env.DB.prepare(
    `SELECT *
     FROM players
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    b.playerId,
    user.workspace_id
  ).first();

  if (!p) {
    return error('Player not found', 404);
  }

  const jaden = await env.DB.prepare(
    `SELECT id
     FROM users
     WHERE workspace_id=?
       AND role='client'
       AND active=1
     ORDER BY created_at
     LIMIT 1`
  ).bind(
    user.workspace_id
  ).first();

  if (!jaden) {
    return error(
      'Jaden account is missing',
      400
    );
  }

  const timezone = String(
    b.timezone || 'Asia/Manila'
  );

  const localSlots =
    Array.isArray(b.availability)
      ? b.availability.filter(Boolean)
      : [];

  if (!localSlots.length) {
    return error(
      'Select at least one available time for Jaden'
    );
  }

  const slots = [];

  for (
    const local of localSlots.slice(0, 20)
  ) {
    const start = zonedLocalToIso(
      local,
      timezone
    );

    if (Date.parse(start) > Date.now()) {
      slots.push({
        start,
        timezone
      });
    }
  }

  if (!slots.length) {
    return error(
      'Availability must contain a future time'
    );
  }

  const token = randomToken(24);
  const hash = await sha256(token);
  const id = randomId('week6');

  await env.DB.prepare(
    `INSERT INTO sixth_week_links(
       id,
       workspace_id,
       player_id,
       client_user_id,
       token_hash,
       expires_at,
       availability_json,
       timezone
     )
     VALUES(
       ?,?,?,?,?,
       datetime('now','+14 days'),
       ?,?
     )`
  ).bind(
    id,
    user.workspace_id,
    p.id,
    jaden.id,
    hash,
    JSON.stringify(slots),
    timezone
  ).run();

  const expires = await env.DB.prepare(
    `SELECT expires_at
     FROM sixth_week_links
     WHERE id=?`
  ).bind(id).first();

  const bookingUrl =
    `${url.origin}/booking.html?token=` +
    encodeURIComponent(token);

  await audit(
    env,
    user,
    'sixth_week.link',
    'player',
    p.id,
    {
      linkId: id,
      timezone,
      slotCount: slots.length
    }
  );

  return json({
    ok: true,
    url: bookingUrl,
    expiresAt: expires.expires_at,
    timezone,
    slots
  });
}

async function sendSixthWeekReminder(
  request,
  env,
  user
) {
  assertCan(user, 'send_player_reminder');

  const b = await readJson(request);

  const p = await env.DB.prepare(
    `SELECT *
     FROM players
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    b.playerId,
    user.workspace_id
  ).first();

  if (!p) {
    return error('Player not found', 404);
  }

  if (!p.email) {
    return error(
      'Player has no email',
      400
    );
  }

  const tpl = await getTemplate(
    env,
    user.workspace_id,
    'sixth_week'
  );

  const text = renderTemplate(
    tpl.body,
    p,
    {
      booking_link:
        b.bookingUrl || ''
    }
  );

  const result = await deliverPlayerReminder(
    env,
    p,
    tpl.subject,
    text,
    user.workspace_id
  );

  await env.DB.prepare(
    `INSERT INTO reminder_sends(
       id,
       workspace_id,
       player_id,
       reminder_type,
       recipient_email,
       provider,
       status,
       detail,
       sent_by_user_id
     )
     VALUES(?,?,?,?,?,?,?,?,?)`
  ).bind(
    randomId('rem'),
    user.workspace_id,
    p.id,
    'sixth_week_manual',
    p.email,
    result.provider || 'unknown',
    result.delivered ? 'sent' : 'skipped',
    result.reason || '',
    user.id
  ).run();

  await audit(
    env,
    user,
    'sixth_week.reminder',
    'player',
    p.id,
    {
      email: p.email,
      provider: result.provider
    }
  );

  return json({
    ok: true,
    result
  });
}

async function listSixthWeekOutcomes(
  env,
  user
) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const rows = await env.DB.prepare(
    `SELECT
       player_id,
       status,
       reason,
       completed_at,
       updated_at
     FROM sixth_week_outcomes
     WHERE workspace_id=?`
  ).bind(
    user.workspace_id
  ).all();

  return json({
    ok: true,
    outcomes: rows.results || []
  });
}

async function markSixthWeekDone(
  request,
  env,
  user,
  playerId
) {
  assertCan(user, 'create_meeting');

  const player = await env.DB.prepare(
    `SELECT id,first_name,last_name,email
     FROM players
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    playerId,
    user.workspace_id
  ).first();

  if (!player) {
    return error('Player not found', 404);
  }

  let body = {};

  try {
    body = await readJson(request);
  } catch {
    body = {};
  }

  const reason = String(
    body.reason ||
    'No further 6th-week call or follow-up needed'
  ).trim();

  await env.DB.prepare(
    `INSERT INTO sixth_week_outcomes(
       workspace_id,
       player_id,
       status,
       reason,
       completed_at,
       updated_at
     )
     VALUES(
       ?,?,
       'no_call_needed',
       ?,
       CURRENT_TIMESTAMP,
       CURRENT_TIMESTAMP
     )
     ON CONFLICT(workspace_id,player_id)
     DO UPDATE SET
       status='no_call_needed',
       reason=excluded.reason,
       completed_at=CURRENT_TIMESTAMP,
       updated_at=CURRENT_TIMESTAMP`
  ).bind(
    user.workspace_id,
    playerId,
    reason
  ).run();

  await audit(
    env,
    user,
    'sixth_week.done',
    'player',
    playerId,
    {
      status: 'no_call_needed',
      reason
    }
  );

  return json({
    ok: true,
    playerId,
    status: 'no_call_needed'
  });
}

async function markSixthWeekReschedule(
  request,
  env,
  user,
  playerId
) {
  assertCan(user, 'create_meeting');

  const player = await env.DB.prepare(
    `SELECT id,first_name,last_name,email
     FROM players
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    playerId,
    user.workspace_id
  ).first();

  if (!player) {
    return error('Player not found', 404);
  }

  let body = {};

  try {
    body = await readJson(request);
  } catch {
    body = {};
  }

  const reason = String(
    body.reason ||
    '6th-week call needs to be rescheduled'
  ).trim();

  await env.DB.prepare(
    `INSERT INTO sixth_week_outcomes(
       workspace_id,
       player_id,
       status,
       reason,
       completed_at,
       updated_at
     )
     VALUES(
       ?,?,
       'reschedule_needed',
       ?,
       NULL,
       CURRENT_TIMESTAMP
     )
     ON CONFLICT(workspace_id,player_id)
     DO UPDATE SET
       status='reschedule_needed',
       reason=excluded.reason,
       completed_at=NULL,
       updated_at=CURRENT_TIMESTAMP`
  ).bind(
    user.workspace_id,
    playerId,
    reason
  ).run();

  await audit(
    env,
    user,
    'sixth_week.reschedule',
    'player',
    playerId,
    {
      status: 'reschedule_needed',
      reason
    }
  );

  return json({
    ok: true,
    playerId,
    status: 'reschedule_needed'
  });
}

async function listEmailTemplates(
  env,
  user
) {
  if (!['admin', 'client'].includes(user.role)) {
    return error('Forbidden', 403);
  }

  const rows = await env.DB.prepare(
    `SELECT
       template_key,
       subject,
       body,
       updated_at
     FROM email_templates
     WHERE workspace_id=?
     ORDER BY template_key`
  ).bind(user.workspace_id).all();

  return json({
    ok: true,
    templates: rows.results || []
  });
}

async function updateEmailTemplate(
  request,
  env,
  user,
  key
) {
  assertCan(user, 'manage_templates');

  const b = await readJson(request);

  await env.DB.prepare(
    `UPDATE email_templates
     SET
       subject=?,
       body=?,
       updated_by_user_id=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE workspace_id=?
       AND template_key=?`
  ).bind(
    b.subject,
    b.body,
    user.id,
    user.workspace_id,
    key
  ).run();

  await audit(
    env,
    user,
    'template.update',
    'email_template',
    key,
    {}
  );

  return json({
    ok: true
  });
}

async function getTemplate(
  env,
  ws,
  key
) {
  const row = await env.DB.prepare(
    `SELECT *
     FROM email_templates
     WHERE workspace_id=?
       AND template_key=?`
  ).bind(
    ws,
    key
  ).first();

  return row || {
    subject: 'Futxperform reminder',
    body:
      'Hi {{first_name}}, ' +
      'this is a reminder from Futxperform.'
  };
}

function renderTemplate(
  body,
  player,
  extra = {}
) {
  return String(body || '')
    .replaceAll(
      '{{first_name}}',
      player.first_name || ''
    )
    .replaceAll(
      '{{last_name}}',
      player.last_name || ''
    )
    .replaceAll(
      '{{email}}',
      player.email || ''
    )
    .replaceAll(
      '{{due_date}}',
      extra.due_date || ''
    )
    .replaceAll(
      '{{notes}}',
      extra.notes || ''
    )
    .replaceAll(
      '{{booking_link}}',
      extra.booking_link || ''
    );
}

async function handlePublicBooking(
  request,
  env,
  url
) {
  const token =
    url.pathname.split('/').pop();

  const hash = await sha256(token);

  const row = await env.DB.prepare(
    `SELECT
       l.*,
       p.first_name,
       p.last_name,
       p.email,
       u.display_name AS client_name
     FROM sixth_week_links l
     JOIN players p
       ON p.id=l.player_id
     JOIN users u
       ON u.id=l.client_user_id
     WHERE l.token_hash=?
       AND l.active=1
       AND l.expires_at>CURRENT_TIMESTAMP`
  ).bind(hash).first();

  if (!row) {
    return error(
      'Booking link is invalid or expired',
      404
    );
  }

  const saved = JSON.parse(
    row.availability_json || '[]'
  ).filter(
    (x) =>
      x?.start &&
      Date.parse(x.start) > Date.now()
  );

  if (request.method === 'GET') {
    const available = [];

    for (const slot of saved) {
      const end = new Date(
        Date.parse(slot.start) +
        60 * 60000
      ).toISOString();

      const busy = await getFreeBusy(
        env,
        slot.start,
        end,
        row.workspace_id
      ).catch(() => null);

      const blocks =
        busy?.calendars?.[
          env.GOOGLE_CALENDAR_ID || 'primary'
        ]?.busy || [];

      if (!blocks.length) {
        available.push({
          start: slot.start,
          timezone:
            row.timezone ||
            slot.timezone ||
            'Asia/Manila'
        });
      }
    }

    return json({
      ok: true,
      player: {
        firstName: row.first_name,
        lastName: row.last_name,
        email: row.email
      },
      clientName:
        row.client_name ||
        'Jaden Gasking',
      timezone:
        row.timezone ||
        'Asia/Manila',
      slots: available
    });
  }

  if (request.method === 'POST') {
    const b = await readJson(request);

    const chosen = saved.find(
      (x) => x.start === b.startAt
    );

    if (!chosen) {
      return error(
        'That time is no longer available',
        400
      );
    }

    const start = new Date(chosen.start);

    if (Number.isNaN(start.getTime())) {
      return error('Invalid slot');
    }

    const end = new Date(
      start.getTime() +
      60 * 60000
    );

    const id = randomId('meeting');

    const m = {
      id,
      workspace_id: row.workspace_id,
      player_id: row.player_id,
      client_user_id:
        row.client_user_id,

      title:
        `${row.first_name} ` +
        `${row.last_name} • 6th-Week Call`,

      meeting_type: 'sixth_week',
      start_at: start.toISOString(),
      end_at: end.toISOString(),

      timezone:
        row.timezone ||
        chosen.timezone ||
        'Asia/Manila',

      player_email_snapshot:
        row.email,

      client_email_snapshot:
        DEFAULT_CLIENT_EMAIL
    };

    const player = await env.DB.prepare(
      `SELECT *
       FROM players
       WHERE id=?`
    ).bind(
      row.player_id
    ).first();

    const jaden = await env.DB.prepare(
      `SELECT *
       FROM users
       WHERE id=?`
    ).bind(
      row.client_user_id
    ).first();

    await env.DB.prepare(
      `INSERT INTO meetings(
         id,
         workspace_id,
         player_id,
         client_user_id,
         title,
         meeting_type,
         start_at,
         end_at,
         timezone,
         status,
         player_email_snapshot,
         client_email_snapshot
       )
       VALUES(
         ?,?,?,?,?,?,?,?,?,
         'scheduled',?,?
       )`
    ).bind(
      id,
      row.workspace_id,
      row.player_id,
      row.client_user_id,
      m.title,
      m.meeting_type,
      m.start_at,
      m.end_at,
      m.timezone,
      row.email,
      DEFAULT_CLIENT_EMAIL
    ).run();

    const g =
      await createCalendarMeeting(
        env,
        m,
        player,
        {
          ...jaden,
          email:
            DEFAULT_CLIENT_EMAIL
        }
      );

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE meetings
         SET
           google_event_id=?,
           meet_url=?
         WHERE id=?`
      ).bind(
        g.googleEventId || null,
        g.meetUrl || null,
        id
      ),

      env.DB.prepare(
        `UPDATE sixth_week_links
         SET
           active=0,
           booked_meeting_id=?
         WHERE id=?`
      ).bind(
        id,
        row.id
      )
    ]);

    return json({
      ok: true,
      meetingId: id,
      meetUrl: g.meetUrl,
      startAt: m.start_at,
      timezone: m.timezone
    });
  }

  return error(
    'Method not allowed',
    405
  );
}

async function listPayments(env, user) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const rows = await env.DB.prepare(
    `SELECT
       ps.*,
       p.first_name,
       p.last_name,
       p.email,
       (
         SELECT MAX(rs.created_at)
         FROM reminder_sends rs
         WHERE rs.payment_id=ps.id
           AND rs.status='sent'
           AND rs.reminder_type='payment_manual'
           AND rs.sent_by_user_id IS NOT NULL
       ) AS last_reminder_at
     FROM payment_schedules ps
     JOIN players p
       ON p.id=ps.player_id
     WHERE ps.workspace_id=?
     ORDER BY ps.due_date`
  ).bind(user.workspace_id).all();

  return json({
    ok: true,
    payments: rows.results || []
  });
}

async function createPayment(
  request,
  env,
  user
) {
  assertCan(user, 'manage_payment');

  const b = await readJson(request);

  if (
    !b.playerId &&
    (
      !String(b.playerName || '').trim() ||
      !String(b.playerEmail || '').trim()
    )
  ) {
    return error(
      'Player name and email are required',
      400
    );
  }

  const player = b.playerId
    ? await env.DB.prepare(
        `SELECT *
         FROM players
         WHERE id=?
           AND workspace_id=?`
      ).bind(
        b.playerId,
        user.workspace_id
      ).first()
    : await ensureManualPlayer(
        env,
        user,
        {
          name: b.playerName,
          email: b.playerEmail
        }
      );

  if (!player) {
    return error(
      'Player name and email are required',
      400
    );
  }

  if (!b.dueDate) {
    return error('Due date required');
  }

  const id = randomId('pay');

  await env.DB.prepare(
    `INSERT INTO payment_schedules(
       id,
       workspace_id,
       player_id,
       amount_cents,
       currency,
       due_date,
       promised_payment_date,
       status,
       notes
     )
     VALUES(?,?,?,?,?,?,?,?,?)`
  ).bind(
    id,
    user.workspace_id,
    player.id,
    b.amountCents || null,
    b.currency || 'USD',
    b.dueDate,
    b.promisedPaymentDate || null,
    b.status || 'pending',
    b.notes || null
  ).run();

  await audit(
    env,
    user,
    'payment.create',
    'payment',
    id,
    {
      ...b,
      playerId: player.id
    }
  );

  return json({
    ok: true,
    id,
    playerId: player.id
  }, 201);
}

async function updatePayment(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'manage_payment');

  const b = await readJson(request);

  const row = await env.DB.prepare(
    `SELECT *
     FROM payment_schedules
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!row) {
    return error(
      'Payment not found',
      404
    );
  }

  await env.DB.prepare(
    `UPDATE payment_schedules
     SET
       due_date=?,
       promised_payment_date=?,
       amount_cents=?,
       status=?,
       notes=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    b.dueDate ?? row.due_date,
    b.promisedPaymentDate || null,
    b.amountCents ?? row.amount_cents,
    b.status ?? row.status,
    b.notes ?? row.notes,
    id
  ).run();

  await audit(
    env,
    user,
    'payment.update',
    'payment',
    id,
    b
  );

  return json({
    ok: true
  });
}

async function markPaymentPaidInFull(
  env,
  user,
  id
) {
  assertCan(user, 'manage_payment');

  const row = await env.DB.prepare(
    `SELECT
       ps.*,
       p.first_name,
       p.last_name,
       p.email,
       p.ghl_contact_id
     FROM payment_schedules ps
     JOIN players p
       ON p.id=ps.player_id
     WHERE ps.id=?
       AND ps.workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!row) {
    return error('Payment not found', 404);
  }

  let ghlContactId = row.ghl_contact_id || null;
  let matchedByEmail = false;

  if (!ghlContactId && row.email) {
    try {
      const contacts = await searchGhlContacts(
        env,
        row.email,
        10
      );

      const wanted = String(row.email)
        .trim()
        .toLowerCase();

      const exact = contacts.find((contact) =>
        String(contact?.email || '')
          .trim()
          .toLowerCase() === wanted
      );

      ghlContactId =
        exact?.id ||
        exact?.contactId ||
        null;

      matchedByEmail = !!ghlContactId;
    } catch (err) {
      console.error(JSON.stringify({
        event: 'ghl_payment_contact_lookup_failed',
        paymentId: id,
        playerId: row.player_id,
        error: err?.message || String(err)
      }));
    }
  }

  if (!ghlContactId) {
    return error(
      'No matching GHL contact was found for this player. Sync the player from GHL first, then try again.',
      400
    );
  }

  try {
    const ghl = await updateGhlPaymentStatus(
      env,
      {
        ...row,
        ghl_contact_id: ghlContactId
      },
      'Paid in Full'
    );

    await env.DB.prepare(
      `UPDATE payment_schedules
       SET
         status='paid',
         promised_payment_date=NULL,
         updated_at=CURRENT_TIMESTAMP
       WHERE id=?
         AND workspace_id=?`
    ).bind(
      id,
      user.workspace_id
    ).run();

    await audit(
      env,
      user,
      'payment.paid_in_full',
      'payment',
      id,
      {
        playerId: row.player_id,
        ghlContactId,
        matchedByEmail,
        ghlFieldId: ghl.fieldId,
        ghlValue: ghl.value
      }
    );

    return json({
      ok: true,
      status: 'paid',
      ghl: {
        contactId: ghl.contactId,
        fieldId: ghl.fieldId,
        value: ghl.value
      }
    });
  } catch (err) {
    console.error(JSON.stringify({
      event: 'ghl_payment_status_update_failed',
      paymentId: id,
      playerId: row.player_id,
      ghlContactId,
      error: err?.message || String(err)
    }));

    return error(
      err?.message || 'Unable to update GHL Payment Status',
      502
    );
  }
}

async function sendPaymentReminder(
  env,
  user,
  id
) {
  assertCan(user, 'send_player_reminder');

  const row = await env.DB.prepare(
    `SELECT ps.*,p.*
     FROM payment_schedules ps
     JOIN players p
       ON p.id=ps.player_id
     WHERE ps.id=?
       AND ps.workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!row) {
    return error('Payment not found', 404);
  }

  if (!row.email) {
    return error(
      'Player has no email',
      400
    );
  }

  const tpl = await getTemplate(
    env,
    user.workspace_id,
    'payment'
  );

  const text = renderTemplate(
    tpl.body,
    row,
    {
      due_date:
        row.promised_payment_date ||
        row.due_date,

      notes:
        row.notes || ''
    }
  );

  const result =
    await deliverPlayerReminder(
      env,
      row,
      tpl.subject,
      text,
      user.workspace_id
    );

  await env.DB.prepare(
    `INSERT INTO reminder_sends(
       id,
       workspace_id,
       player_id,
       payment_id,
       reminder_type,
       recipient_email,
       provider,
       status,
       detail,
       sent_by_user_id
     )
     VALUES(?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    randomId('rem'),
    user.workspace_id,
    row.player_id,
    id,
    'payment_manual',
    row.email,
    result.provider || 'unknown',
    result.delivered
      ? 'sent'
      : 'skipped',
    result.reason || '',
    user.id
  ).run();

  await audit(
    env,
    user,
    'payment.reminder',
    'payment',
    id,
    {
      email: row.email,
      provider: result.provider
    }
  );

  return json({
    ok: true,
    result
  });
}

function dueFromPreset(preset) {
  const d = new Date();

  if (preset === 'tomorrow') {
    d.setDate(d.getDate() + 1);
  } else if (preset === 'within_week') {
    const day = d.getDay();
    d.setDate(
      d.getDate() +
      (7 - day || 7)
    );
  } else if (preset === 'next_week') {
    const day = d.getDay();
    d.setDate(
      d.getDate() +
      (7 - day || 7) +
      7
    );
  } else {
    return null;
  }

  d.setHours(
    17,
    0,
    0,
    0
  );

  return d.toISOString();
}

async function listTasks(env, user, url) {
  const search = String(
    url.searchParams.get('q') || ''
  ).trim();

  let sql =
    `SELECT
       t.*,
       p.name AS project_name,
       cu.display_name AS created_by,
       tp.id AS photo_id,
       tp.filename AS photo_filename,
       tp.purge_after AS photo_purge_after,
       GROUP_CONCAT(DISTINCT u.display_name) AS assignees,
       GROUP_CONCAT(DISTINCT u.id) AS assignee_ids,
       (
         SELECT tu.message
         FROM task_updates tu
         WHERE tu.task_id=t.id
         ORDER BY tu.created_at DESC
         LIMIT 1
       ) AS latest_note,
       (
         SELECT tu.created_at
         FROM task_updates tu
         WHERE tu.task_id=t.id
         ORDER BY tu.created_at DESC
         LIMIT 1
       ) AS latest_note_at
     FROM tasks t
     LEFT JOIN projects p
       ON p.id=t.project_id
     LEFT JOIN users cu
       ON cu.id=t.created_by_user_id
     LEFT JOIN task_photos tp
       ON tp.task_id=t.id
      AND tp.workspace_id=t.workspace_id
     LEFT JOIN task_assignees ta
       ON ta.task_id=t.id
     LEFT JOIN users u
       ON u.id=ta.user_id
     WHERE t.workspace_id=?
       AND (
         datetime(t.created_at)>=datetime('now','-90 days')
         OR EXISTS (
           SELECT 1
           FROM projects keep_p
           WHERE keep_p.id=t.project_id
             AND keep_p.status IN ('ongoing','blocked')
         )
       ) `;

  const binds = [user.workspace_id];

  if (search) {
    sql +=
      ` AND (
          t.title LIKE ?
          OR t.description LIKE ?
          OR p.name LIKE ?
          OR u.display_name LIKE ?
        )`;

    const like = `%${search}%`;

    binds.push(
      like,
      like,
      like,
      like
    );
  }

  sql +=
    ` GROUP BY t.id
      ORDER BY
        CASE t.status
          WHEN 'open' THEN 0
          WHEN 'claimed' THEN 1
          WHEN 'ongoing' THEN 2
          WHEN 'waiting_client' THEN 3
          ELSE 4
        END,
        t.due_at,
        t.updated_at DESC
      LIMIT 500`;

  const rows = await env.DB.prepare(sql)
    .bind(...binds)
    .all();

  return json({
    ok: true,
    tasks: rows.results || []
  });
}

async function createTask(
  request,
  env,
  user
) {
  assertCan(user, 'create_task');

  const b = await readJson(request);

  if (!b.title) {
    return error('Task title required');
  }

  const id = randomId('task');
  const due = dueFromPreset(
    b.duePreset
  );

  await env.DB.prepare(
    `INSERT INTO tasks(
       id,
       workspace_id,
       project_id,
       title,
       description,
       task_type,
       priority,
       status,
       created_by_user_id,
       due_at,
       needs_client_action
     )
     VALUES(?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    id,
    user.workspace_id,
    b.projectId || null,
    b.title,
    b.description || null,
    b.projectId
      ? 'project'
      : (
          b.needsClientAction
            ? 'client_action'
            : 'adhoc'
        ),
    b.priority || 'normal',
    'open',
    user.id,
    due,
    b.needsClientAction ? 1 : 0
  ).run();

  const ids =
    Array.isArray(b.assigneeIds)
      ? [...new Set(b.assigneeIds)]
      : [];

  for (const uid of ids) {
    const target =
      await env.DB.prepare(
        `SELECT id
         FROM users
         WHERE id=?
           AND workspace_id=?
           AND active=1
           AND role IN ('admin','staff','trainee')`
      ).bind(
        uid,
        user.workspace_id
      ).first();

    if (target) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO task_assignees(
           task_id,
           user_id,
           assignment_type,
           assigned_by_user_id
         )
         VALUES(?,?,'direct',?)`
      ).bind(
        id,
        uid,
        user.id
      ).run();
    }
  }

  if (ids.length) {
    await env.DB.prepare(
      `UPDATE tasks
       SET status='claimed'
       WHERE id=?`
    ).bind(id).run();
  }

  await audit(
    env,
    user,
    'task.create',
    'task',
    id,
    {
      duePreset: b.duePreset,
      assigneeIds: ids
    }
  );

  return json({
    ok: true,
    id,
    dueAt: due
  }, 201);
}

async function uploadTaskPhoto(
  request,
  env,
  user,
  taskId
) {
  assertCan(user, 'create_task');

  const task = await env.DB.prepare(
    `SELECT id,workspace_id,created_by_user_id,status
     FROM tasks
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    taskId,
    user.workspace_id
  ).first();

  if (!task) {
    return error('Task not found', 404);
  }

  if (
    task.created_by_user_id !== user.id &&
    user.role !== 'admin'
  ) {
    return error(
      'Only the task creator or Admin can add the task picture',
      403
    );
  }

  const existing = await env.DB.prepare(
    `SELECT id
     FROM task_photos
     WHERE task_id=?`
  ).bind(taskId).first();

  if (existing) {
    return error(
      'This task already has a picture',
      409
    );
  }

  const form = await request.formData();
  const file = form.get('file');

  if (!(file instanceof File)) {
    return error('Picture file required');
  }

  if (
    !String(file.type || '').startsWith('image/')
  ) {
    return error(
      'Only image files can be uploaded',
      415
    );
  }

  const maxBytes = 8 * 1024 * 1024;

  if (file.size > maxBytes) {
    return error(
      'Task picture must be 8 MB or smaller',
      413
    );
  }

  const id = randomId('taskphoto');

  const safe = String(
    file.name || 'task-picture'
  ).replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );

  const key =
    `${user.workspace_id}/task-photos/` +
    `${taskId}/${id}-${safe}`;

  await env.FILES.put(
    key,
    file.stream(),
    {
      httpMetadata: {
        contentType:
          file.type || 'image/jpeg'
      },
      customMetadata: {
        taskId,
        uploadedBy: user.id
      }
    }
  );

  const purgeAfter =
    ['done', 'cancelled'].includes(task.status)
      ? new Date(
          Date.now() + 14 * 24 * 60 * 60 * 1000
        ).toISOString()
      : null;

  try {
    await env.DB.prepare(
      `INSERT INTO task_photos(
         id,
         workspace_id,
         task_id,
         r2_key,
         filename,
         content_type,
         size_bytes,
         uploaded_by_user_id,
         purge_after
       )
       VALUES(?,?,?,?,?,?,?,?,?)`
    ).bind(
      id,
      user.workspace_id,
      taskId,
      key,
      file.name || 'Task picture',
      file.type || 'image/jpeg',
      file.size,
      user.id,
      purgeAfter
    ).run();
  } catch (err) {
    await env.FILES.delete(key).catch(() => {});
    throw err;
  }

  await audit(
    env,
    user,
    'task.photo_upload',
    'task',
    taskId,
    {
      photoId: id,
      filename: file.name,
      size: file.size,
      purgeAfter
    }
  );

  return json({
    ok: true,
    id,
    purgeAfter
  }, 201);
}

async function viewTaskPhoto(
  env,
  user,
  id
) {
  const row = await env.DB.prepare(
    `SELECT tp.*
     FROM task_photos tp
     JOIN tasks t
       ON t.id=tp.task_id
     WHERE tp.id=?
       AND tp.workspace_id=?
       AND t.workspace_id=?`
  ).bind(
    id,
    user.workspace_id,
    user.workspace_id
  ).first();

  if (!row) {
    return error('Task picture not found', 404);
  }

  const obj = await env.FILES.get(row.r2_key);

  if (!obj) {
    return error('Task picture object missing', 404);
  }

  return new Response(
    obj.body,
    {
      headers: {
        'content-type':
          row.content_type || 'image/jpeg',

        'content-disposition':
          `inline; filename="${String(
            row.filename || 'task-picture'
          ).replaceAll('"', '')}"`,

        'cache-control':
          'private, max-age=300'
      }
    }
  );
}

async function claimTask(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'claim_task');

  const t = await env.DB.prepare(
    `SELECT *
     FROM tasks
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!t) {
    return error('Task not found', 404);
  }

  const b = await readJson(request)
    .catch(() => ({}));

  const existing = await env.DB.prepare(
    `SELECT COUNT(*) count
     FROM task_assignees
     WHERE task_id=?`
  ).bind(id).first();

  const assignmentType =
    (
      b.mode === 'takeover' ||
      Number(existing?.count || 0) > 0
    )
      ? 'collaborator'
      : 'claimed';

  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO task_assignees(
         task_id,
         user_id,
         assignment_type,
         assigned_by_user_id
       )
       VALUES(?,?,?,?)`
    ).bind(
      id,
      user.id,
      assignmentType,
      user.id
    ),

    env.DB.prepare(
      `UPDATE tasks
       SET
         status=
           CASE
             WHEN status='open'
             THEN 'claimed'
             ELSE status
           END,
         updated_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(id)
  ]);

  await audit(
    env,
    user,
    b.mode === 'takeover'
      ? 'task.takeover'
      : 'task.claim',
    'task',
    id,
    { assignmentType }
  );

  return json({
    ok: true,
    assignmentType
  });
}

async function assignTask(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'assign_task');

  const b = await readJson(request);

  for (const uid of b.userIds || []) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO task_assignees(
         task_id,
         user_id,
         assignment_type,
         assigned_by_user_id
       )
       VALUES(?,?,'direct',?)`
    ).bind(
      id,
      uid,
      user.id
    ).run();
  }

  await env.DB.prepare(
    `UPDATE tasks
     SET
       status='claimed',
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(id).run();

  await audit(
    env,
    user,
    'task.assign',
    'task',
    id,
    {
      userIds: b.userIds || []
    }
  );

  return json({
    ok: true
  });
}

async function postTaskUpdate(
  request,
  env,
  user,
  id
) {
  const b = await readJson(request);

  const t = await env.DB.prepare(
    `SELECT *
     FROM tasks
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!t) {
    return error('Task not found', 404);
  }

  const status = [
    'open',
    'claimed',
    'ongoing',
    'waiting_client',
    'follow_up',
    'done',
    'cancelled'
  ].includes(b.status)
    ? b.status
    : t.status;

  const message = String(
    b.message || 'Status updated'
  ).trim();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO task_updates(
         id,
         task_id,
         user_id,
         message,
         status_to
       )
       VALUES(?,?,?,?,?)`
    ).bind(
      randomId('upd'),
      id,
      user.id,
      message,
      status
    ),

    env.DB.prepare(
      `UPDATE tasks
       SET
         status=?,
         completed_at=
           CASE
             WHEN ?='done'
             THEN CURRENT_TIMESTAMP
             ELSE completed_at
           END,
         updated_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(
      status,
      status,
      id
    ),

    env.DB.prepare(
      `UPDATE task_photos
       SET purge_after=
         CASE
           WHEN ? IN ('done','cancelled')
           THEN COALESCE(
             purge_after,
             datetime('now','+14 days')
           )
           ELSE NULL
         END
       WHERE task_id=?`
    ).bind(
      status,
      id
    )
  ]);

  await audit(
    env,
    user,
    'task.update',
    'task',
    id,
    {
      status,
      message
    }
  );

  return json({
    ok: true
  });
}

async function listProjects(env, user) {
  assertCan(user, 'view_projects');

  const rows = await env.DB.prepare(
    `SELECT
       p.*,
       u.display_name owner_name,
       SUM(
         CASE
           WHEN t.status NOT IN ('done','cancelled')
           THEN 1
           ELSE 0
         END
       ) open_tasks,
       (
         SELECT COUNT(*)
         FROM project_updates pu
         WHERE pu.project_id=p.id
       ) update_count
     FROM projects p
     LEFT JOIN users u
       ON u.id=p.owner_user_id
     LEFT JOIN tasks t
       ON t.project_id=p.id
     WHERE p.workspace_id=?
     GROUP BY p.id
     ORDER BY
       CASE p.status
         WHEN 'ongoing' THEN 0
         WHEN 'blocked' THEN 1
         ELSE 2
       END,
       p.updated_at DESC`
  ).bind(user.workspace_id).all();

  return json({
    ok: true,
    projects: rows.results || []
  });
}

async function createProject(
  request,
  env,
  user
) {
  assertCan(user, 'manage_projects');

  const b = await readJson(request);

  if (!b.name) {
    return error('Project name required');
  }

  const id = randomId('project');

  await env.DB.prepare(
    `INSERT INTO projects(
       id,
       workspace_id,
       name,
       description,
       status,
       owner_user_id,
       due_at
     )
     VALUES(?,?,?,?,?,?,?)`
  ).bind(
    id,
    user.workspace_id,
    b.name,
    b.description || null,
    b.status || 'ongoing',
    user.id,
    dueFromPreset(b.duePreset)
  ).run();

  await audit(
    env,
    user,
    'project.create',
    'project',
    id,
    b
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function getProject(env, user, id) {
  assertCan(user, 'view_projects');

  const project = await env.DB.prepare(
    `SELECT
       p.*,
       u.display_name owner_name
     FROM projects p
     LEFT JOIN users u
       ON u.id=p.owner_user_id
     WHERE p.id=?
       AND p.workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!project) {
    return error('Project not found', 404);
  }

  const [
    updates,
    tasks,
    staff
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT
         pu.*,
         u.display_name,
         u.role
       FROM project_updates pu
       JOIN users u
         ON u.id=pu.user_id
       WHERE pu.project_id=?
       ORDER BY pu.created_at DESC
       LIMIT 250`
    ).bind(id).all(),

    env.DB.prepare(
      `SELECT
         t.*,
         GROUP_CONCAT(
           u.display_name,
           ', '
         ) assignees
       FROM tasks t
       LEFT JOIN task_assignees ta
         ON ta.task_id=t.id
       LEFT JOIN users u
         ON u.id=ta.user_id
       WHERE t.project_id=?
       GROUP BY t.id
       ORDER BY t.updated_at DESC`
    ).bind(id).all(),

    env.DB.prepare(
      `SELECT DISTINCT
         u.id,
         u.display_name,
         u.role,
         u.availability_status,
         u.last_seen_at
       FROM tasks t
       JOIN task_assignees ta
         ON ta.task_id=t.id
       JOIN users u
         ON u.id=ta.user_id
       WHERE t.project_id=?
         AND t.status NOT IN ('done','cancelled')
       ORDER BY u.display_name`
    ).bind(id).all()
  ]);

  return json({
    ok: true,
    project,
    updates: updates.results || [],
    tasks: tasks.results || [],
    staff: staff.results || []
  });
}

async function updateProject(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'manage_projects');

  const b = await readJson(request);

  const p = await env.DB.prepare(
    `SELECT *
     FROM projects
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!p) {
    return error('Project not found', 404);
  }

  const status = [
    'ongoing',
    'blocked',
    'completed',
    'archived'
  ].includes(b.status)
    ? b.status
    : p.status;

  const due =
    b.duePreset !== undefined
      ? dueFromPreset(b.duePreset)
      : p.due_at;

  await env.DB.prepare(
    `UPDATE projects
     SET
       name=?,
       description=?,
       status=?,
       due_at=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    b.name ?? p.name,
    b.description ?? p.description,
    status,
    due,
    id
  ).run();

  await audit(
    env,
    user,
    'project.edit',
    'project',
    id,
    {
      status,
      duePreset: b.duePreset
    }
  );

  return json({
    ok: true
  });
}

async function postProjectUpdate(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'post_project_update');

  const p = await env.DB.prepare(
    `SELECT id
     FROM projects
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!p) {
    return error('Project not found', 404);
  }

  const b = await readJson(request);

  if (!String(b.body || '').trim()) {
    return error('Update is required');
  }

  const uid = randomId('pupd');

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO project_updates(
         id,
         project_id,
         user_id,
         body
       )
       VALUES(?,?,?,?)`
    ).bind(
      uid,
      id,
      user.id,
      String(b.body).trim()
    ),

    env.DB.prepare(
      `UPDATE projects
       SET updated_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(id)
  ]);

  await audit(
    env,
    user,
    'project.update_post',
    'project',
    id,
    {
      updateId: uid
    }
  );

  return json({
    ok: true,
    id: uid
  }, 201);
}

async function listOpportunities(env, user) {
  if (user.role === 'trainee') {
    return error('Not available', 403);
  }

  const rows = await env.DB.prepare(
    `SELECT
       o.*,
       p.first_name,
       p.last_name,
       p.country,
       p.division,
       u.display_name owner_name
     FROM opportunities o
     LEFT JOIN players p
       ON p.id=o.player_id
     LEFT JOIN users u
       ON u.id=o.owner_user_id
     WHERE o.workspace_id=?
     ORDER BY o.updated_at DESC`
  ).bind(user.workspace_id).all();

  return json({
    ok: true,
    opportunities: rows.results || []
  });
}

function opportunityPipelineFor(
  env,
  status,
  b = {}
) {
  const map = {
    open: env.GHL_OPEN_STAGE_ID,
    closed: env.GHL_CLOSED_STAGE_ID,
    signed: env.GHL_SIGNED_STAGE_ID,
    lost: env.GHL_LOST_STAGE_ID
  };

  return {
    pipelineId:
      b.pipelineId ||
      env.GHL_PIPELINE_ID ||
      null,

    stageId:
      b.pipelineStageId ||
      map[status] ||
      null
  };
}

async function createOpportunity(
  request,
  env,
  user
) {
  assertCan(user, 'manage_opportunities');

  const b = await readJson(request);

  const id = randomId('opp');

  const status = [
    'open',
    'closed',
    'signed',
    'lost'
  ].includes(b.status)
    ? b.status
    : 'open';

  const pipe =
    opportunityPipelineFor(
      env,
      status,
      b
    );

  await env.DB.prepare(
    `INSERT INTO opportunities(
       id,
       workspace_id,
       player_id,
       name,
       pipeline_id,
       pipeline_stage_id,
       stage_name,
       status,
       monetary_value_cents,
       owner_user_id
     )
     VALUES(?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    id,
    user.workspace_id,
    b.playerId || null,
    b.name || 'Opportunity',
    pipe.pipelineId,
    pipe.stageId,
    b.stageName || null,
    status,
    b.monetaryValueCents || null,
    user.id
  ).run();

  if (
    status === 'signed' &&
    b.playerId
  ) {
    await env.DB.prepare(
      `UPDATE players
       SET
         signed_at=
           COALESCE(
             signed_at,
             date('now')
           ),
         activity_type='signed',
         country=
           COALESCE(?,country),
         division=
           COALESCE(?,division),
         updated_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(
      b.country || null,
      b.division || null,
      b.playerId
    ).run();
  }

  const opp = await env.DB.prepare(
    `SELECT *
     FROM opportunities
     WHERE id=?`
  ).bind(id).first();

  const p = b.playerId
    ? await env.DB.prepare(
        `SELECT *
         FROM players
         WHERE id=?`
      ).bind(b.playerId).first()
    : null;

  const sync =
    await upsertGhlOpportunity(
      env,
      opp,
      p
    ).catch(() => null);

  if (sync?.id) {
    await env.DB.prepare(
      `UPDATE opportunities
       SET ghl_opportunity_id=?
       WHERE id=?`
    ).bind(
      sync.id,
      id
    ).run();
  }

  await audit(
    env,
    user,
    'opportunity.create',
    'opportunity',
    id,
    b
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function updateOpportunity(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'manage_opportunities');

  const b = await readJson(request);

  const o = await env.DB.prepare(
    `SELECT *
     FROM opportunities
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!o) {
    return error(
      'Opportunity not found',
      404
    );
  }

  const status = [
    'open',
    'closed',
    'signed',
    'lost'
  ].includes(b.status)
    ? b.status
    : o.status;

  const pipe =
    opportunityPipelineFor(
      env,
      status,
      b
    );

  await env.DB.prepare(
    `UPDATE opportunities
     SET
       player_id=?,
       name=?,
       pipeline_id=?,
       pipeline_stage_id=?,
       stage_name=?,
       status=?,
       monetary_value_cents=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    b.playerId ?? o.player_id,
    b.name ?? o.name,
    pipe.pipelineId ||
      o.pipeline_id,
    pipe.stageId ||
      o.pipeline_stage_id,
    b.stageName ??
      o.stage_name,
    status,
    b.monetaryValueCents ??
      o.monetary_value_cents,
    id
  ).run();

  const playerId =
    b.playerId ??
    o.player_id;

  if (
    status === 'signed' &&
    playerId
  ) {
    await env.DB.prepare(
      `UPDATE players
       SET
         signed_at=
           COALESCE(
             signed_at,
             date('now')
           ),
         activity_type='signed',
         country=
           COALESCE(?,country),
         division=
           COALESCE(?,division),
         updated_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(
      b.country || null,
      b.division || null,
      playerId
    ).run();
  }

  const updated = await env.DB.prepare(
    `SELECT *
     FROM opportunities
     WHERE id=?`
  ).bind(id).first();

  const player = playerId
    ? await env.DB.prepare(
        `SELECT *
         FROM players
         WHERE id=?`
      ).bind(playerId).first()
    : null;

  const sync =
    await upsertGhlOpportunity(
      env,
      updated,
      player
    ).catch((err) => {
      console.error(
        JSON.stringify({
          event:
            'ghl_opportunity_update_failed',
          id,
          error: err.message
        })
      );

      return null;
    });

  if (
    sync?.id &&
    !updated.ghl_opportunity_id
  ) {
    await env.DB.prepare(
      `UPDATE opportunities
       SET ghl_opportunity_id=?
       WHERE id=?`
    ).bind(
      sync.id,
      id
    ).run();
  }

  await audit(
    env,
    user,
    'opportunity.update',
    'opportunity',
    id,
    b
  );

  return json({
    ok: true,
    ghlSynced:
      !!sync?.id ||
      !!sync?.skipped
  });
}

async function deleteOpportunity(
  env,
  user,
  id
) {
  assertCan(user, 'manage_opportunities');

  const o = await env.DB.prepare(
    `SELECT *
     FROM opportunities
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!o) {
    return error(
      'Opportunity not found',
      404
    );
  }

  if (
    o.ghl_opportunity_id &&
    env.GHL_ACCESS_TOKEN
  ) {
    await deleteGhlOpportunity(
      env,
      o.ghl_opportunity_id
    );
  }

  await env.DB.prepare(
    `DELETE FROM opportunities
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).run();

  await audit(
    env,
    user,
    'opportunity.delete',
    'opportunity',
    id,
    {
      ghlOpportunityId:
        o.ghl_opportunity_id || null
    }
  );

  return json({
    ok: true
  });
}

async function listShiftPlan(
  env,
  user,
  url
) {
  const date =
    url.searchParams.get('date') ||
    localDateInZone(
      new Date(),
      'Asia/Manila'
    );

  const targetId =
    (
      ['admin', 'client'].includes(user.role) &&
      url.searchParams.get('userId')
    )
      ? url.searchParams.get('userId')
      : user.id;

  return json({
    ok: true,
    date,
    items: await loadShiftForUser(
      env,
      {
        ...user,
        id: targetId
      },
      date
    )
  });
}

async function loadShiftForUser(
  env,
  user,
  date
) {
  const rows = await env.DB.prepare(
    `SELECT *
     FROM shift_plans
     WHERE workspace_id=?
       AND user_id=?
       AND shift_date=?
     ORDER BY completed,created_at`
  ).bind(
    user.workspace_id,
    user.id,
    date
  ).all();

  return rows.results || [];
}

async function addShiftPlanItem(
  request,
  env,
  user
) {
  if (
    ![
      'admin',
      'staff',
      'trainee'
    ].includes(user.role)
  ) {
    return error(
      'Only employees can add shift plans',
      403
    );
  }

  const b = await readJson(request);

  if (!b.title) {
    return error('Task title required');
  }

  const date =
    b.shiftDate ||
    localDateInZone();

  const id = randomId('shift');

  await env.DB.prepare(
    `INSERT INTO shift_plans(
       id,
       workspace_id,
       user_id,
       shift_date,
       title
     )
     VALUES(?,?,?,?,?)`
  ).bind(
    id,
    user.workspace_id,
    user.id,
    date,
    b.title
  ).run();

  await audit(
    env,
    user,
    'shift_plan.create',
    'shift_plan',
    id,
    { date }
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function updateShiftPlanItem(
  request,
  env,
  user,
  id
) {
  const b = await readJson(request);

  const row = await env.DB.prepare(
    `SELECT *
     FROM shift_plans
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!row) {
    return error(
      'Shift item not found',
      404
    );
  }

  if (
    row.user_id !== user.id &&
    user.role !== 'admin'
  ) {
    return error('Forbidden', 403);
  }

  const completed =
    typeof b.completed === 'boolean'
      ? (
          b.completed
            ? 1
            : 0
        )
      : row.completed;

  await env.DB.prepare(
    `UPDATE shift_plans
     SET
       title=?,
       completed=?,
       completed_at=
         CASE
           WHEN ?=1
           THEN CURRENT_TIMESTAMP
           ELSE NULL
         END,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    b.title ?? row.title,
    completed,
    completed,
    id
  ).run();

  await audit(
    env,
    user,
    'shift_plan.update',
    'shift_plan',
    id,
    { completed }
  );

  return json({
    ok: true
  });
}

async function deleteShiftPlanItem(
  env,
  user,
  id
) {
  const row = await env.DB.prepare(
    `SELECT *
     FROM shift_plans
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!row) {
    return error(
      'Shift item not found',
      404
    );
  }

  if (
    row.user_id !== user.id &&
    user.role !== 'admin'
  ) {
    return error(
      'Forbidden',
      403
    );
  }

  await env.DB.prepare(
    `DELETE FROM shift_plans
     WHERE id=?`
  ).bind(id).run();

  return json({
    ok: true
  });
}

function localDateInZone(
  date = new Date(),
  zone = 'Asia/Manila'
) {
  return new Intl.DateTimeFormat(
    'en-CA',
    {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }
  ).format(date);
}

async function listAttendance(
  env,
  user,
  url
) {
  const canAll =
    ['admin', 'client'].includes(user.role);

  const target = canAll
    ? url.searchParams.get('userId')
    : user.id;

  let sql =
    `SELECT
       a.*,
       u.display_name,
       u.email,
       u.role,
       MAX(
         0,
         CAST(
           (
             (
               julianday(
                 COALESCE(
                   a.clock_out_at,
                   CURRENT_TIMESTAMP
                 )
               ) -
               julianday(a.clock_in_at)
             ) * 1440
           ) -
           a.total_break_minutes
           AS INTEGER
         )
       ) AS total_shift_minutes
     FROM attendance a
     JOIN users u
       ON u.id=a.user_id
     WHERE a.workspace_id=?
       AND date(a.shift_date)>=date('now','-28 days')`;

  const binds = [user.workspace_id];

  if (target) {
    sql += ` AND a.user_id=?`;
    binds.push(target);
  }

  sql +=
    ` ORDER BY
        a.shift_date DESC,
        a.clock_in_at DESC`;

  const rows = await env.DB.prepare(sql)
    .bind(...binds)
    .all();

  const standing = canAll
    ? await env.DB.prepare(
        `SELECT
           u.id,
           u.display_name,
           u.role,
           u.presence_status,
           u.availability_status,
           MAX(a.clock_in_at) last_clock_in,
           MAX(a.clock_out_at) last_clock_out,
           SUM(
             CASE
               WHEN date(a.shift_date)>=date('now','-28 days')
               THEN 1
               ELSE 0
             END
           ) shifts_28d
         FROM users u
         LEFT JOIN attendance a
           ON a.user_id=u.id
         WHERE u.workspace_id=?
           AND u.active=1
           AND u.role IN ('staff','trainee','admin')
         GROUP BY u.id
         ORDER BY u.display_name`
      ).bind(user.workspace_id).all()
    : { results: [] };

  return json({
    ok: true,
    attendance: rows.results || [],
    standing: standing.results || [],
    windowDays: 28
  });
}

async function clockIn(env, user) {
  assertCan(user, 'clock_attendance');

  const today = localDateInZone();

  const open = await env.DB.prepare(
    `SELECT *
     FROM attendance
     WHERE user_id=?
       AND shift_date=?
       AND clock_out_at IS NULL
     ORDER BY clock_in_at DESC
     LIMIT 1`
  ).bind(
    user.id,
    today
  ).first();

  if (open) {
    return json({
      ok: true,
      attendanceId: open.id,
      already: true
    });
  }

  const id = randomId('att');

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO attendance(
         id,
         workspace_id,
         user_id,
         shift_date,
         clock_in_at
       )
       VALUES(
         ?,?,?,?,
         CURRENT_TIMESTAMP
       )`
    ).bind(
      id,
      user.workspace_id,
      user.id,
      today
    ),

    env.DB.prepare(
      `UPDATE users
       SET
         presence_status='available',
         availability_status='available',
         last_seen_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(user.id)
  ]);

  await audit(
    env,
    user,
    'attendance.clock_in',
    'attendance',
    id,
    {}
  );

  return json({
    ok: true,
    attendanceId: id
  });
}

async function clockOut(
  request,
  env,
  user
) {
  assertCan(user, 'clock_attendance');

  const body = await readJson(request)
    .catch(() => ({}));

  const open = await env.DB.prepare(
    `SELECT *
     FROM attendance
     WHERE user_id=?
       AND clock_out_at IS NULL
     ORDER BY clock_in_at DESC
     LIMIT 1`
  ).bind(user.id).first();

  if (!open) {
    return error(
      'No active shift',
      400
    );
  }

  await closeOpenBreak(
    env,
    open.id
  );

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE attendance
       SET clock_out_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(open.id),

    env.DB.prepare(
      `UPDATE users
       SET
         presence_status='offline',
         availability_status='offline',
         last_seen_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(user.id)
  ]);

  await buildEodSnapshot(
    env,
    user,
    open.shift_date,
    body.summary || null
  );

  await carryIncompleteShiftItems(
    env,
    user,
    open.shift_date
  );

  await audit(
    env,
    user,
    'attendance.clock_out',
    'attendance',
    open.id,
    {}
  );

  return json({
    ok: true
  });
}

async function startBreak(env, user) {
  assertCan(user, 'clock_attendance');

  const open = await env.DB.prepare(
    `SELECT *
     FROM attendance
     WHERE user_id=?
       AND clock_out_at IS NULL
     ORDER BY clock_in_at DESC
     LIMIT 1`
  ).bind(user.id).first();

  if (!open) {
    return error(
      'Clock in first',
      400
    );
  }

  const active = await env.DB.prepare(
    `SELECT id
     FROM break_sessions
     WHERE attendance_id=?
       AND ended_at IS NULL`
  ).bind(open.id).first();

  if (active) {
    return json({
      ok: true,
      already: true
    });
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO break_sessions(
         id,
         attendance_id,
         started_at
       )
       VALUES(
         ?,?,
         CURRENT_TIMESTAMP
       )`
    ).bind(
      randomId('break'),
      open.id
    ),

    env.DB.prepare(
      `UPDATE users
       SET
         presence_status='break',
         availability_status='break'
       WHERE id=?`
    ).bind(user.id)
  ]);

  return json({
    ok: true
  });
}

async function endBreak(env, user) {
  assertCan(user, 'clock_attendance');

  const open = await env.DB.prepare(
    `SELECT *
     FROM attendance
     WHERE user_id=?
       AND clock_out_at IS NULL
     ORDER BY clock_in_at DESC
     LIMIT 1`
  ).bind(user.id).first();

  if (!open) {
    return error(
      'No active shift',
      400
    );
  }

  await closeOpenBreak(
    env,
    open.id
  );

  await env.DB.prepare(
    `UPDATE users
     SET
       presence_status='available',
       availability_status='available'
     WHERE id=?`
  ).bind(user.id).run();

  return json({
    ok: true
  });
}

async function closeOpenBreak(
  env,
  attendanceId
) {
  const b = await env.DB.prepare(
    `SELECT *
     FROM break_sessions
     WHERE attendance_id=?
       AND ended_at IS NULL
     ORDER BY started_at DESC
     LIMIT 1`
  ).bind(attendanceId).first();

  if (!b) {
    return;
  }

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE break_sessions
       SET ended_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(b.id),

    env.DB.prepare(
      `UPDATE attendance
       SET total_break_minutes=
         total_break_minutes +
         CAST(
           (
             julianday(CURRENT_TIMESTAMP) -
             julianday(?)
           ) * 1440
           AS INTEGER
         )
       WHERE id=?`
    ).bind(
      b.started_at,
      attendanceId
    )
  ]);
}

async function carryIncompleteShiftItems(
  env,
  user,
  date
) {
  const next = new Date(
    `${date}T12:00:00Z`
  );

  next.setUTCDate(
    next.getUTCDate() + 1
  );

  const nd =
    next.toISOString().slice(0, 10);

  const rows = await env.DB.prepare(
    `SELECT *
     FROM shift_plans
     WHERE user_id=?
       AND shift_date=?
       AND completed=0`
  ).bind(
    user.id,
    date
  ).all();

  for (const r of rows.results || []) {
    const exists = await env.DB.prepare(
      `SELECT id
       FROM shift_plans
       WHERE user_id=?
         AND shift_date=?
         AND title=?`
    ).bind(
      user.id,
      nd,
      r.title
    ).first();

    if (!exists) {
      await env.DB.prepare(
        `INSERT INTO shift_plans(
           id,
           workspace_id,
           user_id,
           shift_date,
           title,
           carryover_from_id
         )
         VALUES(?,?,?,?,?,?)`
      ).bind(
        randomId('shift'),
        user.workspace_id,
        user.id,
        nd,
        r.title,
        r.id
      ).run();
    }
  }
}

async function buildEodSnapshot(
  env,
  user,
  date,
  summary = null
) {
  const att = await env.DB.prepare(
    `SELECT *
     FROM attendance
     WHERE user_id=?
       AND shift_date=?
     ORDER BY clock_in_at DESC
     LIMIT 1`
  ).bind(
    user.id,
    date
  ).first();

  const [
    tasks,
    updates,
    projects,
    files,
    shift,
    audits
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT
         t.id,
         t.title,
         t.status,
         t.completed_at,
         t.updated_at
       FROM tasks t
       JOIN task_assignees ta
         ON ta.task_id=t.id
       WHERE ta.user_id=?
         AND date(t.updated_at)=?
       ORDER BY t.updated_at`
    ).bind(user.id, date).all(),

    env.DB.prepare(
      `SELECT
         tu.message,
         tu.status_to,
         tu.created_at,
         t.title
       FROM task_updates tu
       JOIN tasks t
         ON t.id=tu.task_id
       WHERE tu.user_id=?
         AND date(tu.created_at)=?
       ORDER BY tu.created_at`
    ).bind(user.id, date).all(),

    env.DB.prepare(
      `SELECT
         pu.body,
         pu.created_at,
         p.name
       FROM project_updates pu
       JOIN projects p
         ON p.id=pu.project_id
       WHERE pu.user_id=?
         AND date(pu.created_at)=?
       ORDER BY pu.created_at`
    ).bind(user.id, date).all(),

    env.DB.prepare(
      `SELECT
         filename,
         created_at
       FROM files
       WHERE uploaded_by_user_id=?
         AND date(created_at)=?
       ORDER BY created_at`
    ).bind(user.id, date).all(),

    env.DB.prepare(
      `SELECT
         title,
         completed,
         completed_at
       FROM shift_plans
       WHERE user_id=?
         AND shift_date=?
       ORDER BY created_at`
    ).bind(user.id, date).all(),

    env.DB.prepare(
      `SELECT
         action,
         entity_type,
         entity_id,
         created_at
       FROM audit_logs
       WHERE actor_user_id=?
         AND date(created_at)=?
         AND entity_type NOT IN (
           'task',
           'project',
           'file',
           'attendance',
           'eod_report',
           'shift_plan',
           'vault'
         )
       ORDER BY created_at`
    ).bind(user.id, date).all()
  ]);

  const activity = {
    tasks: tasks.results || [],
    taskUpdates:
      updates.results || [],
    projectUpdates:
      projects.results || [],
    files: files.results || [],
    shiftPlan:
      shift.results || [],
    auditActivity:
      audits.results || []
  };

  const id =
    `eod_${user.id}_${date}`;

  await env.DB.prepare(
    `INSERT INTO eod_reports(
       id,
       workspace_id,
       user_id,
       report_date,
       attendance_id,
       clock_in_at,
       clock_out_at,
       summary,
       activity_json,
       updated_at
     )
     VALUES(
       ?,?,?,?,?,?,?,?,?,
       CURRENT_TIMESTAMP
     )
     ON CONFLICT(user_id,report_date)
     DO UPDATE SET
       attendance_id=excluded.attendance_id,
       clock_in_at=excluded.clock_in_at,
       clock_out_at=excluded.clock_out_at,
       summary=COALESCE(
         excluded.summary,
         eod_reports.summary
       ),
       activity_json=excluded.activity_json,
       updated_at=CURRENT_TIMESTAMP`
  ).bind(
    id,
    user.workspace_id,
    user.id,
    date,
    att?.id || null,
    att?.clock_in_at || null,
    att?.clock_out_at || null,
    summary,
    JSON.stringify(activity)
  ).run();

  return activity;
}

async function saveEodReport(
  request,
  env,
  user
) {
  if (
    ![
      'admin',
      'staff',
      'trainee'
    ].includes(user.role)
  ) {
    return error(
      'Only employees can submit EOD',
      403
    );
  }

  const b = await readJson(request);

  const date =
    b.reportDate ||
    localDateInZone();

  await buildEodSnapshot(
    env,
    user,
    date,
    b.summary || ''
  );

  await audit(
    env,
    user,
    'eod.save',
    'eod_report',
    `${user.id}:${date}`,
    {}
  );

  return json({
    ok: true
  });
}

function currentWeekStart(
  zone = 'Asia/Manila'
) {
  const date = localDateInZone(
    new Date(),
    zone
  );

  const d = new Date(
    `${date}T12:00:00Z`
  );

  const day = d.getUTCDay();
  const diff = (day + 6) % 7;

  d.setUTCDate(
    d.getUTCDate() - diff
  );

  return d.toISOString().slice(0, 10);
}

async function listEodReports(
  env,
  user,
  url
) {
  const canAll =
    ['admin', 'client'].includes(user.role);

  const weekStart =
    url.searchParams.get('weekStart') ||
    currentWeekStart('Asia/Manila');

  const target = canAll
    ? url.searchParams.get('userId')
    : user.id;

  let sql =
    `SELECT
       e.*,
       u.display_name,
       u.email,
       u.role
     FROM eod_reports e
     JOIN users u
       ON u.id=e.user_id
     WHERE e.workspace_id=?
       AND date(e.report_date)>=date(?)
       AND date(e.report_date)<date(?,'+7 days')`;

  const binds = [
    user.workspace_id,
    weekStart,
    weekStart
  ];

  if (target) {
    sql += ` AND e.user_id=?`;
    binds.push(target);
  }

  sql +=
    ` ORDER BY
        e.report_date DESC,
        u.display_name`;

  const rows = await env.DB.prepare(sql)
    .bind(...binds)
    .all();

  return json({
    ok: true,
    weekStart,
    reports:
      (rows.results || []).map(
        (r) => ({
          ...r,
          activity:
            JSON.parse(
              r.activity_json || '{}'
            )
        })
      )
  });
}

async function weeklyReport(
  env,
  user,
  url
) {
  const eod =
    await listEodReportsRaw(
      env,
      user
    );

  if (
    ['admin', 'client'].includes(user.role)
  ) {
    const row = await env.DB.prepare(
      `SELECT *
       FROM weekly_reports
       WHERE workspace_id=?
       ORDER BY week_end DESC
       LIMIT 1`
    ).bind(
      user.workspace_id
    ).first();

    return json({
      ok: true,
      report: row
        ? {
            ...row,
            data:
              JSON.parse(
                row.report_json
              )
          }
        : null,
      eod,
      scope: 'all'
    });
  }

  const weekStart =
    currentWeekStart(
      'Asia/Manila'
    );

  const weekEnd = (() => {
    const d = new Date(
      `${weekStart}T12:00:00Z`
    );

    d.setUTCDate(
      d.getUTCDate() + 6
    );

    return d
      .toISOString()
      .slice(0, 10);
  })();

  const [
    statuses,
    completed,
    follow
  ] = await Promise.all([
    env.DB.prepare(
      `SELECT
         t.status,
         COUNT(DISTINCT t.id) count
       FROM tasks t
       JOIN task_assignees ta
         ON ta.task_id=t.id
       WHERE ta.user_id=?
         AND t.workspace_id=?
         AND date(t.updated_at)>=date(?)
         AND date(t.updated_at)<=date(?)
       GROUP BY t.status`
    ).bind(
      user.id,
      user.workspace_id,
      weekStart,
      weekEnd
    ).all(),

    env.DB.prepare(
      `SELECT
         COUNT(DISTINCT t.id) count
       FROM tasks t
       JOIN task_assignees ta
         ON ta.task_id=t.id
       WHERE ta.user_id=?
         AND t.workspace_id=?
         AND t.status='done'
         AND date(t.completed_at)>=date(?)
         AND date(t.completed_at)<=date(?)`
    ).bind(
      user.id,
      user.workspace_id,
      weekStart,
      weekEnd
    ).first(),

    env.DB.prepare(
      `SELECT
         t.*,
         GROUP_CONCAT(
           u.display_name,
           ', '
         ) assignees
       FROM tasks t
       JOIN task_assignees mine
         ON mine.task_id=t.id
        AND mine.user_id=?
       LEFT JOIN task_assignees ta
         ON ta.task_id=t.id
       LEFT JOIN users u
         ON u.id=ta.user_id
       WHERE t.workspace_id=?
         AND t.status IN (
           'open',
           'ongoing',
           'waiting_client',
           'follow_up',
           'claimed'
         )
       GROUP BY t.id
       ORDER BY t.due_at
       LIMIT 100`
    ).bind(
      user.id,
      user.workspace_id
    ).all()
  ]);

  const data = {
    weekStart,
    weekEnd,
    generatedFor:
      'employee_weekly',

    statuses:
      statuses.results || [],

    completedByStaff: [
      {
        display_name:
          user.display_name,
        count:
          completed?.count || 0
      }
    ],

    followUps:
      follow.results || [],

    dailyStaffReports:
      eod
  };

  return json({
    ok: true,
    report: {
      week_start: weekStart,
      week_end: weekEnd,
      created_at:
        new Date().toISOString(),
      data
    },
    eod,
    scope: 'self'
  });
}

async function listEodReportsRaw(
  env,
  user
) {
  const target =
    ['admin', 'client'].includes(user.role)
      ? null
      : user.id;

  const weekStart =
    currentWeekStart(
      'Asia/Manila'
    );

  let sql =
    `SELECT
       e.*,
       u.display_name,
       u.role
     FROM eod_reports e
     JOIN users u
       ON u.id=e.user_id
     WHERE e.workspace_id=?
       AND date(e.report_date)>=date(?)
       AND date(e.report_date)<date(?,'+7 days')`;

  const binds = [
    user.workspace_id,
    weekStart,
    weekStart
  ];

  if (target) {
    sql += ` AND e.user_id=?`;
    binds.push(target);
  }

  sql +=
    ` ORDER BY
        e.report_date DESC,
        u.display_name`;

  const rows = await env.DB.prepare(sql)
    .bind(...binds)
    .all();

  return (rows.results || []).map(
    (r) => ({
      ...r,
      activity:
        JSON.parse(
          r.activity_json || '{}'
        )
    })
  );
}

async function getPersonalNote(
  env,
  user
) {
  const row = await env.DB.prepare(
    `SELECT
       content,
       created_at,
       updated_at
     FROM personal_notes
     WHERE workspace_id=?
       AND user_id=?`
  ).bind(
    user.workspace_id,
    user.id
  ).first();

  return json({
    ok: true,
    note: row || {
      content: '',
      created_at: null,
      updated_at: null
    }
  });
}

async function savePersonalNote(
  request,
  env,
  user
) {
  const b = await readJson(request);

  const content = String(
    b.content ?? ''
  );

  if (content.length > 100000) {
    return error(
      'Notes are limited to 100,000 characters',
      413
    );
  }

  const id =
    `note_${user.id}`;

  await env.DB.prepare(
    `INSERT INTO personal_notes(
       id,
       workspace_id,
       user_id,
       content,
       updated_at
     )
     VALUES(
       ?,?,?,?,
       CURRENT_TIMESTAMP
     )
     ON CONFLICT(user_id)
     DO UPDATE SET
       content=excluded.content,
       updated_at=CURRENT_TIMESTAMP`
  ).bind(
    id,
    user.workspace_id,
    user.id,
    content
  ).run();

  const row = await env.DB.prepare(
    `SELECT
       content,
       created_at,
       updated_at
     FROM personal_notes
     WHERE user_id=?`
  ).bind(user.id).first();

  return json({
    ok: true,
    note: row
  });
}

async function clearPersonalNote(
  env,
  user
) {
  await env.DB.prepare(
    `DELETE FROM personal_notes
     WHERE workspace_id=?
       AND user_id=?`
  ).bind(
    user.workspace_id,
    user.id
  ).run();

  return json({
    ok: true
  });
}

async function listVault(env, user) {
  assertCan(user, 'view_vault');

  const rows = await env.DB.prepare(
    `SELECT
       id,
       platform_name,
       login_url,
       username,
       notes,
       created_at,
       updated_at
     FROM vault_entries
     WHERE workspace_id=?
     ORDER BY platform_name`
  ).bind(user.workspace_id).all();

  return json({
    ok: true,
    entries: rows.results || []
  });
}

async function createVaultEntry(
  request,
  env,
  user
) {
  assertCan(user, 'manage_vault');

  const b = await readJson(request);

  const enc = await encryptSecret(
    b.password,
    env.VAULT_KEY_B64
  );

  const id = randomId('vault');

  await env.DB.prepare(
    `INSERT INTO vault_entries(
       id,
       workspace_id,
       platform_name,
       login_url,
       username,
       secret_ciphertext,
       iv_b64,
       notes,
       updated_by_user_id
     )
     VALUES(?,?,?,?,?,?,?,?,?)`
  ).bind(
    id,
    user.workspace_id,
    b.platformName,
    b.loginUrl || null,
    b.username,
    enc.ciphertext,
    enc.ivB64,
    b.notes || null,
    user.id
  ).run();

  await audit(
    env,
    user,
    'vault.create',
    'vault',
    id,
    {}
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function revealVaultEntry(
  env,
  user,
  id
) {
  assertCan(user, 'view_vault');

  const r = await env.DB.prepare(
    `SELECT *
     FROM vault_entries
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!r) {
    return error(
      'Vault entry not found',
      404
    );
  }

  const password =
    await decryptSecret(
      r.secret_ciphertext,
      r.iv_b64,
      env.VAULT_KEY_B64
    );

  await env.DB.prepare(
    `INSERT INTO vault_access_logs(
       id,
       workspace_id,
       vault_entry_id,
       user_id,
       action
     )
     VALUES(
       ?,?,?,?,
       'view'
     )`
  ).bind(
    randomId('vlog'),
    user.workspace_id,
    id,
    user.id
  ).run();

  await audit(
    env,
    user,
    'vault.reveal',
    'vault',
    id,
    {}
  );

  return json({
    ok: true,
    password
  });
}

async function updateVaultEntry(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'manage_vault');

  const b = await readJson(request);

  const r = await env.DB.prepare(
    `SELECT *
     FROM vault_entries
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!r) {
    return error(
      'Vault entry not found',
      404
    );
  }

  let cipher =
    r.secret_ciphertext;

  let iv =
    r.iv_b64;

  if (b.password) {
    const e = await encryptSecret(
      b.password,
      env.VAULT_KEY_B64
    );

    cipher = e.ciphertext;
    iv = e.ivB64;
  }

  await env.DB.prepare(
    `UPDATE vault_entries
     SET
       platform_name=?,
       login_url=?,
       username=?,
       secret_ciphertext=?,
       iv_b64=?,
       notes=?,
       updated_by_user_id=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    b.platformName ??
      r.platform_name,

    b.loginUrl ??
      r.login_url,

    b.username ??
      r.username,

    cipher,
    iv,

    b.notes ??
      r.notes,

    user.id,
    id
  ).run();

  await audit(
    env,
    user,
    'vault.update',
    'vault',
    id,
    {}
  );

  return json({
    ok: true
  });
}

async function listFiles(env, user) {
  let sql =
    `SELECT
       f.*,
       u.display_name uploaded_by,
       uu.display_name updated_by
     FROM files f
     JOIN users u
       ON u.id=f.uploaded_by_user_id
     LEFT JOIN users uu
       ON uu.id=f.updated_by_user_id
     WHERE f.workspace_id=?`;

  const binds = [
    user.workspace_id
  ];

  if (
    !['admin', 'client'].includes(user.role)
  ) {
    sql +=
      ` AND (
          ',' || visibility_roles || ','
        ) LIKE ?`;

    binds.push(
      `%,${user.role},%`
    );
  }

  sql +=
    ` ORDER BY
        COALESCE(
          f.updated_at,
          f.created_at
        ) DESC`;

  const rows =
    await env.DB.prepare(sql)
      .bind(...binds)
      .all();

  return json({
    ok: true,
    files: rows.results || []
  });
}

async function uploadFile(
  request,
  env,
  user
) {
  assertCan(user, 'upload_file');

  const form =
    await request.formData();

  const file =
    form.get('file');

  if (!(file instanceof File)) {
    return error(
      'file field required'
    );
  }

  if (
    file.size >
    25 * 1024 * 1024
  ) {
    return error(
      'File must be 25 MB or smaller',
      413
    );
  }

  const visibility =
    normalizeVisibilityRoles(
      form.get('visibilityRoles')
    );

  const id =
    randomId('file');

  const safe =
    file.name.replace(
      /[^a-zA-Z0-9._-]/g,
      '_'
    );

  const key =
    `${user.workspace_id}/` +
    `${new Date().toISOString().slice(0, 10)}/` +
    `${id}-${safe}`;

  await env.FILES.put(
    key,
    file.stream(),
    {
      httpMetadata: {
        contentType:
          file.type ||
          'application/octet-stream'
      },
      customMetadata: {
        uploadedBy:
          user.id
      }
    }
  );

  await env.DB.prepare(
    `INSERT INTO files(
       id,
       workspace_id,
       r2_key,
       filename,
       content_type,
       size_bytes,
       uploaded_by_user_id,
       updated_by_user_id,
       updated_at,
       resource_type,
       visibility_roles
     )
     VALUES(
       ?,?,?,?,?,?,?,?,
       CURRENT_TIMESTAMP,
       'file',
       ?
     )`
  ).bind(
    id,
    user.workspace_id,
    key,
    file.name,
    file.type ||
      'application/octet-stream',
    file.size,
    user.id,
    user.id,
    visibility
  ).run();

  await audit(
    env,
    user,
    'file.upload',
    'file',
    id,
    {
      filename: file.name,
      size: file.size,
      visibility
    }
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function downloadFile(
  env,
  user,
  id,
  inline = false
) {
  const r = await env.DB.prepare(
    `SELECT *
     FROM files
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!r) {
    return error(
      'Shared item not found',
      404
    );
  }

  if (!canViewSharedItem(user, r)) {
    return error(
      'This shared item is not available to your role',
      403
    );
  }

  if (
    r.resource_type === 'link' &&
    r.external_url
  ) {
    return Response.redirect(
      r.external_url,
      302
    );
  }

  const obj =
    await env.FILES.get(
      r.r2_key
    );

  if (!obj) {
    return error(
      'File object missing',
      404
    );
  }

  const disposition =
    inline
      ? 'inline'
      : 'attachment';

  return new Response(
    obj.body,
    {
      headers: {
        'content-type':
          r.content_type ||
          'application/octet-stream',

        'content-disposition':
          `${disposition}; filename="${r.filename.replaceAll('"', '')}"`
      }
    }
  );
}

async function updateFile(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'manage_file');

  const b = await readJson(request);

  const r = await env.DB.prepare(
    `SELECT *
     FROM files
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!r) {
    return error(
      'Shared item not found',
      404
    );
  }

  const name = String(
    b.filename || r.filename
  ).trim();

  if (!name) {
    return error('Name required');
  }

  let externalUrl =
    r.external_url;

  if (
    r.resource_type === 'link' &&
    b.externalUrl !== undefined
  ) {
    externalUrl =
      normalizeHttpUrl(
        b.externalUrl
      );

    if (!externalUrl) {
      return error(
        'Valid http(s) link required'
      );
    }
  }

  const visibility =
    b.visibilityRoles !== undefined
      ? normalizeVisibilityRoles(
          b.visibilityRoles
        )
      : r.visibility_roles;

  await env.DB.prepare(
    `UPDATE files
     SET
       filename=?,
       external_url=?,
       visibility_roles=?,
       updated_by_user_id=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    name,
    externalUrl,
    visibility,
    user.id,
    id
  ).run();

  await audit(
    env,
    user,
    'file.edit',
    'file',
    id,
    {
      filename: name,
      externalUrl:
        r.resource_type === 'link'
          ? externalUrl
          : undefined,
      visibility
    }
  );

  return json({
    ok: true
  });
}

async function replaceFile(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'manage_file');

  const r = await env.DB.prepare(
    `SELECT *
     FROM files
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!r) {
    return error(
      'File not found',
      404
    );
  }

  if (r.resource_type === 'link') {
    return error(
      'Links can be edited, not replaced with a file',
      400
    );
  }

  const form =
    await request.formData();

  const file =
    form.get('file');

  if (!(file instanceof File)) {
    return error(
      'file field required'
    );
  }

  if (
    file.size >
    25 * 1024 * 1024
  ) {
    return error(
      'File must be 25 MB or smaller',
      413
    );
  }

  await env.FILES.put(
    r.r2_key,
    file.stream(),
    {
      httpMetadata: {
        contentType:
          file.type ||
          'application/octet-stream'
      },
      customMetadata: {
        updatedBy:
          user.id
      }
    }
  );

  await env.DB.prepare(
    `UPDATE files
     SET
       filename=?,
       content_type=?,
       size_bytes=?,
       updated_by_user_id=?,
       updated_at=CURRENT_TIMESTAMP
     WHERE id=?`
  ).bind(
    file.name,
    file.type ||
      'application/octet-stream',
    file.size,
    user.id,
    id
  ).run();

  await audit(
    env,
    user,
    'file.replace',
    'file',
    id,
    {
      oldFilename:
        r.filename,
      filename:
        file.name,
      size:
        file.size
    }
  );

  return json({
    ok: true
  });
}

async function deleteFile(
  env,
  user,
  id
) {
  assertCan(user, 'manage_file');

  const r = await env.DB.prepare(
    `SELECT *
     FROM files
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!r) {
    return error(
      'Shared item not found',
      404
    );
  }

  if (r.resource_type !== 'link') {
    await env.FILES.delete(
      r.r2_key
    );
  }

  await env.DB.prepare(
    `DELETE FROM files
     WHERE id=?`
  ).bind(id).run();

  await audit(
    env,
    user,
    'file.delete',
    'file',
    id,
    {
      filename: r.filename,
      resourceType:
        r.resource_type
    }
  );

  return json({
    ok: true
  });
}

async function sendMeetingReminder(
  request,
  env,
  user,
  id
) {
  if (
    !['admin', 'client'].includes(user.role)
  ) {
    return error(
      'Only Admin or Jaden can send meeting emails',
      403
    );
  }

  const m = await env.DB.prepare(
    `SELECT
       m.*,
       p.first_name,
       p.last_name
     FROM meetings m
     JOIN players p
       ON p.id=m.player_id
     WHERE m.id=?
       AND m.workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!m) {
    return error(
      'Meeting not found',
      404
    );
  }

  const b = await readJson(request);

  const to = String(
    b.to ||
    m.player_email_snapshot ||
    ''
  ).trim();

  if (!to) {
    return error(
      'Recipient email required'
    );
  }

  const subject = String(
    b.subject ||
    `Futxperform meeting reminder • ${m.title}`
  ).trim();

  const message = String(
    b.message ||
    `Hi,

This is a reminder for ${m.title} on ${m.start_at}.
${m.meet_url ? `Google Meet: ${m.meet_url}` : ''}

Futxperform`
  ).trim();

  const result = await sendGmail(
    env,
    user.workspace_id,
    to,
    subject,
    message
  );

  if (!result?.delivered) {
    return error(
      result?.reason ||
      'Google account is not connected',
      400
    );
  }

  await env.DB.prepare(
    `INSERT INTO reminder_sends(
       id,
       workspace_id,
       player_id,
       meeting_id,
       reminder_type,
       recipient_email,
       provider,
       status,
       detail,
       sent_by_user_id
     )
     VALUES(?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    randomId('rem'),
    user.workspace_id,
    m.player_id,
    id,
    'meeting_manual',
    to,
    'gmail',
    'sent',
    subject,
    user.id
  ).run();

  await audit(
    env,
    user,
    'meeting.reminder',
    'meeting',
    id,
    {
      to,
      subject
    }
  );

  return json({
    ok: true,
    result
  });
}

async function listTaskUpdates(
  env,
  user,
  id
) {
  const task = await env.DB.prepare(
    `SELECT id
     FROM tasks
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!task) {
    return error(
      'Task not found',
      404
    );
  }

  const rows = await env.DB.prepare(
    `SELECT
       tu.*,
       u.display_name,
       u.role
     FROM task_updates tu
     JOIN users u
       ON u.id=tu.user_id
     WHERE tu.task_id=?
     ORDER BY tu.created_at DESC
     LIMIT 250`
  ).bind(id).all();

  return json({
    ok: true,
    updates: rows.results || []
  });
}

async function createSharedLink(
  request,
  env,
  user
) {
  assertCan(user, 'upload_file');

  const b = await readJson(request);

  const url =
    normalizeHttpUrl(b.url);

  if (!url) {
    return error(
      'Valid http(s) link required'
    );
  }

  const name = String(
    b.name || url
  ).trim();

  if (!name) {
    return error(
      'Link name required'
    );
  }

  const visibility =
    normalizeVisibilityRoles(
      b.visibilityRoles
    );

  const id =
    randomId('link');

  const key =
    `link:${id}`;

  await env.DB.prepare(
    `INSERT INTO files(
       id,
       workspace_id,
       r2_key,
       filename,
       content_type,
       size_bytes,
       uploaded_by_user_id,
       updated_by_user_id,
       updated_at,
       resource_type,
       external_url,
       visibility_roles
     )
     VALUES(
       ?,?,?,?,?,
       0,
       ?,?,
       CURRENT_TIMESTAMP,
       'link',
       ?,?
     )`
  ).bind(
    id,
    user.workspace_id,
    key,
    name,
    'text/uri-list',
    user.id,
    user.id,
    url,
    visibility
  ).run();

  await audit(
    env,
    user,
    'file.link_create',
    'file',
    id,
    {
      name,
      url,
      visibility
    }
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function ensureManualPlayer(
  env,
  user,
  {
    name,
    email
  }
) {
  const cleanEmail =
    String(
      email || ''
    ).trim().toLowerCase();

  const cleanName =
    String(
      name || ''
    ).trim();

  if (
    !cleanEmail &&
    !cleanName
  ) {
    return null;
  }

  if (cleanEmail) {
    const found =
      await env.DB.prepare(
        `SELECT *
         FROM players
         WHERE workspace_id=?
           AND lower(email)=lower(?)
         ORDER BY updated_at DESC
         LIMIT 1`
      ).bind(
        user.workspace_id,
        cleanEmail
      ).first();

    if (found) {
      return found;
    }
  }

  const parts = cleanName
    ? cleanName.split(/\s+/)
    : [
        cleanEmail.split('@')[0] ||
        'Meeting Guest'
      ];

  const firstName =
    parts.shift() ||
    'Meeting';

  const lastName =
    parts.join(' ');

  const id =
    randomId('player');

  await env.DB.prepare(
    `INSERT INTO players(
       id,
       workspace_id,
       first_name,
       last_name,
       email,
       player_status
     )
     VALUES(
       ?,?,?,?,?,
       'lead'
     )`
  ).bind(
    id,
    user.workspace_id,
    firstName,
    lastName,
    cleanEmail || null
  ).run();

  return env.DB.prepare(
    `SELECT *
     FROM players
     WHERE id=?`
  ).bind(id).first();
}

function normalizeHttpUrl(value) {
  try {
    const u = new URL(
      String(value || '').trim()
    );

    return [
      'http:',
      'https:'
    ].includes(u.protocol)
      ? u.toString()
      : null;
  } catch {
    return null;
  }
}

async function listAudit(
  env,
  user,
  url
) {
  assertCan(user, 'view_audit');

  const q = String(
    url.searchParams.get('q') || ''
  ).trim();

  const trainee =
    user.role === 'trainee' ||
    (
      user.role === 'admin' &&
      url.searchParams.get('scope') === 'trainee'
    );

  let sql =
    `SELECT
       a.*,
       u.display_name actor_name,
       u.email actor_email
     FROM audit_logs a
     LEFT JOIN users u
       ON u.id=a.actor_user_id
     WHERE a.workspace_id=?
       AND datetime(a.created_at)>=datetime('now','-90 days')`;

  const binds = [
    user.workspace_id
  ];

  if (trainee) {
    sql +=
      ` AND (
          a.entity_type IN (
            'task',
            'project',
            'file',
            'attendance',
            'eod_report',
            'shift_plan'
          )
          OR a.action LIKE 'task.%'
          OR a.action LIKE 'project.%'
          OR a.action LIKE 'file.%'
          OR a.action LIKE 'attendance.%'
          OR a.action LIKE 'eod.%'
          OR a.action LIKE 'shift_plan.%'
        )`;
  }

  if (q) {
    const like =
      `%${q}%`;

    sql +=
      ` AND (
          a.action LIKE ?
          OR a.entity_type LIKE ?
          OR a.entity_id LIKE ?
          OR u.display_name LIKE ?
          OR u.email LIKE ?
          OR a.metadata_json LIKE ?
        )`;

    binds.push(
      like,
      like,
      like,
      like,
      like,
      like
    );
  }

  sql +=
    ` ORDER BY a.created_at DESC
      LIMIT 500`;

  const rows =
    await env.DB.prepare(sql)
      .bind(...binds)
      .all();

  return json({
    ok: true,
    logs: rows.results || [],
    scope:
      trainee
        ? 'task-operations'
        : 'full'
  });
}

async function adminAccessList(
  env,
  user
) {
  assertCan(user, 'manage_hub_access');

  const rows = await env.DB.prepare(
    `SELECT
       u.id,
       u.email,
       u.display_name,
       u.role,
       u.active,
       u.presence_status,
       u.created_at,
       u.last_seen_at,
       GROUP_CONCAT(CASE WHEN h.active=1 THEN h.workspace END) AS hub_access_csv
     FROM users u
     LEFT JOIN hub_workspace_access h ON h.user_id=u.id
     WHERE u.workspace_id=?
       AND (?='admin' OR u.role='staff')
     GROUP BY u.id
     ORDER BY u.role,u.email`
  ).bind(user.workspace_id, user.role).all();

  return json({
    ok: true,
    canManageAccounts: user.role === 'admin',
    users: (rows.results || []).map((row) => ({
      ...row,
      hub_access: ['admin', 'client'].includes(row.role)
        ? HUB_WORKSPACES
        : String(row.hub_access_csv || '').split(',').filter(Boolean)
    }))
  });
}

const HUB_WORKSPACES = [
  'affiliate',
  'highlight_editors',
  'player_management',
  'closers',
  'creatives',
  'administration',
  'recruitment'
];

async function effectiveHubAccess(env, user) {
  if (['admin', 'client'].includes(user.role)) return HUB_WORKSPACES;

  const rows = await env.DB.prepare(
    `SELECT workspace
     FROM hub_workspace_access
     WHERE user_id=? AND active=1`
  ).bind(user.id).all();

  return (rows.results || [])
    .map((row) => row.workspace)
    .filter((workspace) => HUB_WORKSPACES.includes(workspace));
}

async function updateHubAccess(request, env, user) {
  assertCan(user, 'manage_hub_access');
  const body = await readJson(request);
  const target = await env.DB.prepare(
    `SELECT id,role,workspace_id FROM users WHERE id=? AND workspace_id=?`
  ).bind(String(body.userId || ''), user.workspace_id).first();

  if (!target) return error('User not found', 404);
  if (user.role !== 'admin' && target.role !== 'staff') {
    return error('Jaden can only assign staff workspaces', 403);
  }

  // Admin and Jaden always have all workspaces; stored selections apply to staff.
  if (['admin', 'client'].includes(target.role)) {
    return json({ ok: true, workspaces: HUB_WORKSPACES });
  }

  const requested = Array.isArray(body.workspaces) ? body.workspaces : [];
  const workspaces = [...new Set(requested
    .map((value) => String(value || '').trim())
    .filter((value) => HUB_WORKSPACES.includes(value)))];

  await env.DB.batch([
    env.DB.prepare(`DELETE FROM hub_workspace_access WHERE user_id=?`).bind(target.id),
    ...workspaces.map((workspace) => env.DB.prepare(
      `INSERT INTO hub_workspace_access(user_id,workspace,active,updated_at)
       VALUES(?,?,1,CURRENT_TIMESTAMP)`
    ).bind(target.id, workspace))
  ]);

  await audit(env, user, 'hub_access.update', 'user', target.id, { workspaces });
  return json({ ok: true, workspaces });
}

async function adminCreateAccess(
  request,
  env,
  user
) {
  assertCan(user, 'manage_access');

  const b = await readJson(request);

  const email = String(
    b.email || ''
  ).trim().toLowerCase();

  if (!email) {
    return error('email required');
  }

  const role = [
    'admin',
    'client',
    'staff',
    'trainee'
  ].includes(b.role)
    ? b.role
    : 'trainee';

  const existing =
    await env.DB.prepare(
      `SELECT id
       FROM users
       WHERE email=? COLLATE NOCASE`
    ).bind(email).first();

  if (existing) {
    await env.DB.prepare(
      `UPDATE users
       SET
         active=1,
         role=?,
         display_name=?
       WHERE id=?`
    ).bind(
      role,
      b.displayName ||
      email.split('@')[0],
      existing.id
    ).run();

    return json({
      ok: true,
      id: existing.id
    });
  }

  const id =
    randomId('user');

  await env.DB.prepare(
    `INSERT INTO users(
       id,
       workspace_id,
       email,
       display_name,
       role,
       active
     )
     VALUES(?,?,?,?,?,1)`
  ).bind(
    id,
    user.workspace_id,
    email,
    b.displayName ||
      email.split('@')[0],
    role
  ).run();

  await audit(
    env,
    user,
    'access.create',
    'user',
    id,
    {
      email,
      role
    }
  );

  return json({
    ok: true,
    id
  }, 201);
}

async function adminUpdateAccess(
  request,
  env,
  user,
  id
) {
  assertCan(user, 'manage_access');

  const b = await readJson(request);

  const t = await env.DB.prepare(
    `SELECT *
     FROM users
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!t) {
    return error(
      'User not found',
      404
    );
  }

  const role =
    b.role &&
    [
      'admin',
      'client',
      'staff',
      'trainee'
    ].includes(b.role)
      ? b.role
      : t.role;

  const active =
    typeof b.active === 'boolean'
      ? (
          b.active
            ? 1
            : 0
        )
      : t.active;

  await env.DB.prepare(
    `UPDATE users
     SET
       display_name=?,
       role=?,
       active=?
     WHERE id=?`
  ).bind(
    b.displayName ??
      t.display_name,
    role,
    active,
    id
  ).run();

  if (!active) {
    await env.DB.prepare(
      `DELETE FROM sessions
       WHERE user_id=?`
    ).bind(id).run();
  }

  await audit(
    env,
    user,
    'access.update',
    'user',
    id,
    {
      role,
      active
    }
  );

  return json({
    ok: true
  });
}

async function adminResetAccessPassword(
  env,
  user,
  id
) {
  assertCan(user, 'manage_access');

  if (id === user.id) {
    return error(
      'You cannot reset your own password from Access.',
      400
    );
  }

  const target = await env.DB.prepare(
    `SELECT id,email,display_name,active
     FROM users
     WHERE id=?
       AND workspace_id=?`
  ).bind(
    id,
    user.workspace_id
  ).first();

  if (!target) {
    return error(
      'User not found',
      404
    );
  }

  if (!target.active) {
    return error(
      'Reactivate this login before resetting its password.',
      400
    );
  }

  if (!String(env.TEMP_LOGIN_PASSWORD || '').trim()) {
    return error(
      'TEMP_LOGIN_PASSWORD is not configured.',
      500
    );
  }

  const statements = [
    env.DB.prepare(
      `UPDATE users
       SET must_change_password=1
       WHERE id=?
         AND workspace_id=?`
    ).bind(
      id,
      user.workspace_id
    ),

    env.DB.prepare(
      `DELETE FROM sessions
       WHERE user_id=?`
    ).bind(id)
  ];

  const resetTable = await env.DB.prepare(
    `SELECT name
     FROM sqlite_master
     WHERE type='table'
       AND name='password_reset_tokens'`
  ).first();

  if (resetTable) {
    statements.push(
      env.DB.prepare(
        `UPDATE password_reset_tokens
         SET used_at=CURRENT_TIMESTAMP
         WHERE user_id=?
           AND used_at IS NULL`
      ).bind(id)
    );
  }

  await env.DB.batch(statements);

  await audit(
    env,
    user,
    'access.password_reset',
    'user',
    id,
    {
      email: target.email
    }
  );

  return json({
    ok: true,
    message:
      `${target.display_name || target.email} can now sign in with the temporary password and create a new password.`
  });
}
async function adminRemoveAccess(
  env,
  user,
  id
) {
  assertCan(user, 'manage_access');

  if (id === user.id) {
    return error(
      'You cannot remove your own access',
      400
    );
  }

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE users
       SET
         active=0,
         presence_status='offline'
       WHERE id=?
         AND workspace_id=?`
    ).bind(
      id,
      user.workspace_id
    ),

    env.DB.prepare(
      `DELETE FROM sessions
       WHERE user_id=?`
    ).bind(id)
  ]);

  await audit(
    env,
    user,
    'access.remove',
    'user',
    id,
    {}
  );

  return json({
    ok: true
  });
}

async function adminMaintenance(
  env,
  user
) {
  assertCan(
    user,
    'manage_integrations'
  );

  const tables = [
    'users',
    'players',
    'player_photos',
    'personal_notes',
    'meetings',
    'payment_schedules',
    'tasks',
    'projects',
    'opportunities',
    'attendance',
    'eod_reports',
    'files'
  ];

  const counts = {};

  for (const t of tables) {
    const r = await env.DB.prepare(
      `SELECT COUNT(*) count
       FROM ${t}
       WHERE workspace_id=?`
    ).bind(
      user.workspace_id
    ).first();

    counts[t] =
      r?.count || 0;
  }

  const updates =
    await env.DB.prepare(
      `SELECT COUNT(*) count
       FROM project_updates pu
       JOIN projects p
         ON p.id=pu.project_id
       WHERE p.workspace_id=?`
    ).bind(
      user.workspace_id
    ).first();

  counts.project_updates =
    updates?.count || 0;

  return json({
    ok: true,

    app: {
      name: env.APP_NAME,
      timezone:
        env.APP_TIMEZONE
    },

    integrations: {
      ghl:
        !!env.GHL_ACCESS_TOKEN,

      google:
        (
          await googleConnectionStatus(
            env,
            user.workspace_id
          )
        ).connected,

      r2: true,
      d1: true
    },

    retention: {
      taskAudit:
        '90 days',

      attendanceDisplay:
        '14 days',

      attendancePurge:
        '28 days',

      openProjects:
        'retained while open'
    },

    counts
  });
}

async function handleGoogleCallback(
  request,
  env,
  url
) {
  try {
    const code =
      url.searchParams.get('code');

    const state =
      url.searchParams.get('state');

    if (!code || !state) {
      return new Response(
        'Missing Google authorization response',
        {
          status: 400
        }
      );
    }

    await finishGoogleOAuth(
      env,
      code,
      state,
      url.origin
    );

    return Response.redirect(
      `${url.origin}/?google=connected`,
      302
    );
  } catch (err) {
    return new Response(
      `Google connection failed: ${err.message}`,
      {
        status: 400,
        headers: {
          'content-type':
            'text/plain;charset=utf-8'
        }
      }
    );
  }
}

async function handleGhlWebhook(
  request,
  env,
  ctx
) {
  if (request.method !== 'POST') {
    return error(
      'Method not allowed',
      405
    );
  }

  const raw =
    await request.text();

  const verify =
    String(
      env.VERIFY_GHL_WEBHOOKS ||
      'true'
    ).toLowerCase() === 'true';

  if (
    verify &&
    !await verifyGhlSignature(
      raw,
      request.headers.get(
        'x-ghl-signature'
      )
    )
  ) {
    return error(
      'Invalid GHL webhook signature',
      401
    );
  }

  let payload;

  try {
    payload =
      JSON.parse(raw);
  } catch {
    return error(
      'Invalid JSON',
      400
    );
  }

  const type =
    payload.type || '';

  const webhookId =
    payload.webhookId ||
    await sha256(raw);

  const inserted =
    await env.DB.prepare(
      `INSERT OR IGNORE INTO webhook_events(
         id,
         provider,
         webhook_id,
         event_type
       )
       VALUES(?,?,?,?)`
    ).bind(
      randomId('wh'),
      'ghl',
      webhookId,
      type
    ).run();

  if (
    (inserted.meta?.changes || 0) === 0
  ) {
    return json({
      ok: true,
      duplicate: true
    });
  }

  ctx.waitUntil(
    (async () => {
      if (type.startsWith('Contact')) {
        await upsertLocalPlayerFromGhl(
          env,
          payload
        );
      }

      if (type.startsWith('Opportunity')) {
        await upsertLocalOpportunityFromGhl(
          env,
          payload
        );
      }
    })()
  );

  return json({
    ok: true,
    accepted: true
  });
}

async function sendRescheduleNotifications(
  env,
  meeting
) {
  const p = await env.DB.prepare(
    `SELECT *
     FROM players
     WHERE id=?`
  ).bind(
    meeting.player_id
  ).first();

  const u = await env.DB.prepare(
    `SELECT *
     FROM users
     WHERE id=?`
  ).bind(
    meeting.client_user_id
  ).first();

  const slots =
    await computeSuggestedSlots(
      env,
      meeting
    );

  const text = slots
    .slice(0, 3)
    .map(
      (s) =>
        new Date(
          s.start
        ).toLocaleString(
          'en-US',
          {
            timeZone:
              meeting.timezone ||
              'Asia/Manila'
          }
        )
    )
    .join(' • ');

  await notifyUser(
    env,
    u.id,
    meeting.workspace_id,
    'meeting_reschedule',
    'Meeting needs rescheduling',
    `${p.first_name} ${p.last_name}: ${text}`
  );

  await deliverUserEmail(
    env,
    u,
    'Meeting needs rescheduling',
    `${p.first_name} ${p.last_name}: ${text}`
  ).catch(() => {});

  await deliverPlayerReminder(
    env,
    p,
    'Let’s reschedule your Futxperform call',
    `Suggested times: ${text}`,
    meeting.workspace_id
  ).catch(() => {});
}

async function computeSuggestedSlots(
  env,
  meeting = {}
) {
  const start = new Date();

  start.setUTCDate(
    start.getUTCDate() + 1
  );

  const out = [];

  for (
    let d = 0;
    d < 7 && out.length < 6;
    d += 1
  ) {
    const day =
      new Date(start);

    day.setUTCDate(
      start.getUTCDate() + d
    );

    for (const h of [9, 11, 14, 16]) {
      const s =
        new Date(day);

      s.setUTCHours(
        h,
        0,
        0,
        0
      );

      const e =
        new Date(
          s.getTime() +
          60 * 60000
        );

      const busy =
        await getFreeBusy(
          env,
          s.toISOString(),
          e.toISOString(),
          meeting.workspace_id ||
            'ws_futxperform'
        ).catch(() => null);

      const blocks =
        busy?.calendars?.[
          env.GOOGLE_CALENDAR_ID ||
          'primary'
        ]?.busy || [];

      if (!blocks.length) {
        out.push({
          start:
            s.toISOString(),

          end:
            e.toISOString(),

          timezone:
            meeting.timezone ||
            'Asia/Manila'
        });
      }
    }
  }

  return out;
}

function zonedLocalToIso(
  local,
  zone
) {
  const [
    datePart,
    timePart = '00:00'
  ] = String(local).split('T');

  const [
    y,
    m,
    d
  ] = datePart
    .split('-')
    .map(Number);

  const [
    hh,
    mm
  ] = timePart
    .split(':')
    .map(Number);

  let guess =
    Date.UTC(
      y,
      m - 1,
      d,
      hh,
      mm
    );

  for (
    let i = 0;
    i < 3;
    i += 1
  ) {
    const parts =
      Object.fromEntries(
        new Intl.DateTimeFormat(
          'en-US',
          {
            timeZone: zone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23'
          }
        )
          .formatToParts(
            new Date(guess)
          )
          .filter(
            (x) =>
              x.type !== 'literal'
          )
          .map(
            (x) => [
              x.type,
              x.value
            ]
          )
      );

    const shown =
      Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour),
        Number(parts.minute)
      );

    const target =
      Date.UTC(
        y,
        m - 1,
        d,
        hh,
        mm
      );

    guess +=
      target - shown;
  }

  return new Date(
    guess
  ).toISOString();
}

function normalizeVisibilityRoles(value) {
  const valid = [
    'admin',
    'client',
    'staff',
    'trainee'
  ];

  let roles =
    Array.isArray(value)
      ? value
      : String(value || '').split(',');

  roles = [
    ...new Set(
      roles
        .map(
          (x) =>
            String(x).trim()
        )
        .filter(
          (x) =>
            valid.includes(x)
        )
    )
  ];

  return roles.length
    ? roles.join(',')
    : 'admin,client,staff,trainee';
}

function canViewSharedItem(
  user,
  item
) {
  if (
    ['admin', 'client'].includes(user.role)
  ) {
    return true;
  }

  const roles = String(
    item.visibility_roles ||
    'admin,client,staff,trainee'
  )
    .split(',')
    .map(
      (x) =>
        x.trim()
    );

  return roles.includes(
    user.role
  );
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    displayName:
      user.chat_display_name || user.display_name,
    hasAvatar: Boolean(user.chat_avatar_key),
    role:
      user.role,
    presenceStatus:
      user.presence_status,
    availabilityStatus:
      user.availability_status ||
      'available'
  };
}
function directRoomId(userA, userB) {
  return [String(userA), String(userB)]
    .sort()
    .join('__');
}

async function listChatUsers(env, user) {
  const rows = await env.DB.prepare(`
    SELECT
      id,
      display_name,
      email,
      role,
      presence_status,
      availability_status,
      last_seen_at
    FROM users
    WHERE workspace_id=?
      AND active=1
      AND id<>?
    ORDER BY display_name
  `)
    .bind(user.workspace_id, user.id)
    .all();

  return json({
    ok: true,
    users: rows.results || []
  });
}

async function listDirectMessages(env, user, otherUserId) {
  const other = await env.DB.prepare(`
    SELECT id, display_name
    FROM users
    WHERE id=?
      AND workspace_id=?
      AND active=1
  `)
    .bind(otherUserId, user.workspace_id)
    .first();

  if (!other) {
    return error('User not found', 404);
  }

  const roomId = directRoomId(
    user.id,
    otherUserId
  );

  const rows = await env.DB.prepare(`
    SELECT
      m.id,
      m.body,
      m.created_at,
      m.sender_user_id,
      u.display_name,
      u.role
    FROM chat_messages m
    JOIN users u
      ON u.id=m.sender_user_id
    WHERE m.workspace_id=?
      AND m.channel_id=?
    ORDER BY m.created_at ASC
    LIMIT 200
  `)
    .bind(
      user.workspace_id,
      roomId
    )
    .all();

  return json({
    ok: true,
    roomId,
    otherUser: other,
    messages: rows.results || []
  });
}

async function postDirectMessage(
  request,
  env,
  user,
  otherUserId
) {
  const other = await env.DB.prepare(`
    SELECT id
    FROM users
    WHERE id=?
      AND workspace_id=?
      AND active=1
  `)
    .bind(otherUserId, user.workspace_id)
    .first();

  if (!other) {
    return error('User not found', 404);
  }

  const body = await readJson(request);
  const text = String(body.body || '').trim();

  if (!text) {
    return error('Message is required', 400);
  }

  const roomId = directRoomId(
    user.id,
    otherUserId
  );

  const messageId = randomId('msg');

  await env.DB.prepare(`
    INSERT INTO chat_messages(
      id,
      workspace_id,
      channel_id,
      sender_user_id,
      body
    )
    VALUES(?,?,?,?,?)
  `)
    .bind(
      messageId,
      user.workspace_id,
      roomId,
      user.id,
      text
    )
    .run();

  return json({
    ok: true,
    id: messageId,
    roomId
  }, 201);
}

async function openDirectMessageSocket(
  request,
  env,
  user,
  otherUserId
) {
  const other = await env.DB.prepare(`
    SELECT id
    FROM users
    WHERE id=?
      AND workspace_id=?
      AND active=1
  `)
    .bind(otherUserId, user.workspace_id)
    .first();

  if (!other) {
    return error('User not found', 404);
  }

  const roomName = directRoomId(
    user.id,
    otherUserId
  );

  const roomId = env.CHAT.idFromName(roomName);
  const room = env.CHAT.get(roomId);

  return room.fetch(request);
}

async function sharedChatHttp(request, env, url, user) {
  const service = { env };
  const email = user.email;
  const rest = url.pathname.slice('/api/shared-chat/'.length);
  try {
    if (rest === 'directory' && request.method === 'GET') {
      return json(await ChatService.prototype.directory.call(service, email));
    }
    const circleMatch = rest.match(/^circles\/([^/]+)$/);
    if (circleMatch && (request.method === 'POST' || request.method === 'DELETE')) {
      return json(await ChatService.prototype.setConversationCircle.call(
        service,
        email,
        decodeURIComponent(circleMatch[1]),
        request.method === 'POST'
      ));
    }
    const avatarMatch = rest.match(/^profile\/avatar\/([^/]+)$/);
    if (avatarMatch && request.method === 'GET') {
      const avatar = await ChatService.prototype.profileAvatar.call(service, email, decodeURIComponent(avatarMatch[1]));
      return new Response(avatar.bytes, {
        headers: { 'Content-Type': avatar.type, 'Cache-Control': 'private, max-age=300' }
      });
    }
    const attachmentMatch = rest.match(/^dm\/([^/]+)\/attachment\/([^/]+)$/);
    if (attachmentMatch && request.method === 'GET') {
      const file = await ChatService.prototype.attachment.call(
        service,
        email,
        decodeURIComponent(attachmentMatch[1]),
        decodeURIComponent(attachmentMatch[2])
      );
      return sharedChatAttachmentResponse(file);
    }
    const reactionMatch = rest.match(/^dm\/([^/]+)\/([^/]+)\/reaction$/);
    if (reactionMatch && request.method === 'POST') {
      const payload = await request.json();
      return json(await ChatService.prototype.react.call(
        service,
        email,
        decodeURIComponent(reactionMatch[1]),
        decodeURIComponent(reactionMatch[2]),
        payload.emoji
      ));
    }
    const directMatch = rest.match(/^dm\/([^/]+)$/);
    if (directMatch && request.method === 'GET') {
      return json(await ChatService.prototype.messages.call(service, email, decodeURIComponent(directMatch[1])));
    }
    if (directMatch && request.method === 'POST') {
      const payload = await sharedChatMessagePayload(request);
      return json(await ChatService.prototype.send.call(service, email, decodeURIComponent(directMatch[1]), payload));
    }
    return error('Not found', 404);
  } catch (err) {
    return error(err?.message || 'Messaging failed', err?.status || 400);
  }
}

async function sharedChatMessagePayload(request) {
  if (request.headers.get('content-type')?.includes('multipart/form-data')) {
    const form = await request.formData();
    const upload = form.get('file');
    const payload = { body: String(form.get('body') || '') };
    if (upload && typeof upload.arrayBuffer === 'function') {
      if (Number(upload.size || 0) > 5 * 1024 * 1024) throw new Error('Attachments must be 5 MB or smaller');
      payload.attachment = {
        name: String(upload.name || 'attachment'),
        type: String(upload.type || 'application/octet-stream'),
        bytes: new Uint8Array(await upload.arrayBuffer())
      };
    }
    return payload;
  }
  const body = await request.json();
  return { body: body.body };
}

function sharedChatAttachmentResponse(file) {
  const type = String(file.type || 'application/octet-stream');
  const inline = /^(image\/(jpeg|png|gif|webp)|application\/pdf)$/i.test(type);
  const encodedName = encodeURIComponent(String(file.name || 'attachment'));
  return new Response(file.bytes, {
    headers: {
      'Content-Type': type,
      'Content-Length': String(file.size || file.bytes?.byteLength || 0),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${encodedName}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export class ChatService extends WorkerEntrypoint {
  async issueWorkspaceTicket(email, workspace) {
    const user = await chatRpcUser(this.env, email);
    const target = String(workspace || '');
    if (!HUB_WORKSPACES.includes(target)) throw new Error('Unknown workspace');
    if (!['admin', 'client'].includes(user.role)) {
      const access = await this.env.DB.prepare(`
        SELECT 1 AS allowed FROM hub_workspace_access
        WHERE user_id=? AND workspace=? AND active=1
      `).bind(user.id, target).first();
      if (!access) throw new Error('Workspace access is not assigned');
    }
    const token = randomToken(32);
    const tokenHash = await sha256(token);
    const expiresAt = new Date(Date.now() + 60 * 1000).toISOString();
    await this.env.DB.batch([
      this.env.DB.prepare(`DELETE FROM workspace_sso_tickets WHERE expires_at<=CURRENT_TIMESTAMP OR used_at IS NOT NULL`),
      this.env.DB.prepare(`INSERT INTO workspace_sso_tickets(id,user_id,workspace,token_hash,expires_at) VALUES(?,?,?,?,?)`)
        .bind(randomId('wsso'), user.id, target, tokenHash, expiresAt)
    ]);
    return { token, expiresAt };
  }

  async redeemWorkspaceTicket(token, workspace) {
    const tokenHash = await sha256(String(token || ''));
    const ticket = await this.env.DB.prepare(`
      SELECT t.id,u.email,u.display_name,u.role
      FROM workspace_sso_tickets t JOIN users u ON u.id=t.user_id
      WHERE t.token_hash=? AND t.workspace=? AND t.used_at IS NULL
        AND t.expires_at>CURRENT_TIMESTAMP AND u.active=1
    `).bind(tokenHash, String(workspace || '')).first();
    if (!ticket) throw new Error('This workspace login link is invalid or expired');
    const used = await this.env.DB.prepare(`UPDATE workspace_sso_tickets SET used_at=CURRENT_TIMESTAMP WHERE id=? AND used_at IS NULL`)
      .bind(ticket.id).run();
    if (Number(used.meta?.changes || 0) !== 1) throw new Error('This workspace login link was already used');
    return { email: ticket.email, displayName: ticket.display_name, role: ticket.role };
  }

  async directory(email) {
    const user = await chatRpcUser(this.env, email);
    await this.env.DB.prepare(`
      INSERT OR IGNORE INTO chat_message_deliveries(user_id,message_id,delivered_at)
      SELECT ?,m.id,CURRENT_TIMESTAMP
      FROM chat_messages m
      WHERE m.workspace_id=? AND m.sender_user_id<>?
        AND (
          substr(m.channel_id,1,length(?) + 2)=? || '__'
          OR substr(m.channel_id,-(length(?) + 2))='__' || ?
        )
        AND m.created_at>=datetime('now','-30 days')
    `).bind(user.id, user.workspace_id, user.id, user.id, user.id, user.id).run();
    const rows = await this.env.DB.prepare(`
      SELECT id,COALESCE(chat_display_name,display_name) AS display_name,email,role,presence_status,availability_status,last_seen_at,
        CASE WHEN chat_avatar_key IS NOT NULL THEN 1 ELSE 0 END AS has_avatar
      FROM users
      WHERE workspace_id=? AND active=1 AND id<>?
      ORDER BY display_name
    `).bind(user.workspace_id, user.id).all();
    const users = rows.results || [];
    const counts = users.length
      ? await this.env.DB.batch(users.map((other) => this.env.DB.prepare(`
          SELECT COUNT(*) AS unread_count, MAX(m.created_at) AS latest_unread_at
          FROM chat_messages m
          WHERE m.workspace_id=? AND m.channel_id=? AND m.sender_user_id=?
            AND m.created_at>=datetime('now','-30 days')
            AND NOT EXISTS (
              SELECT 1 FROM chat_message_reads r
              WHERE r.user_id=? AND r.message_id=m.id
            )
        `).bind(user.workspace_id, directRoomId(user.id, other.id), other.id, user.id)))
      : [];
    const newlyUnread = users.filter((other, index) => Number(counts[index]?.results?.[0]?.unread_count || 0) > 0);
    if (newlyUnread.length) {
      await this.env.DB.batch(newlyUnread.map((other) => this.env.DB.prepare(`
        INSERT INTO chat_open_conversations(user_id,other_user_id,opened_at)
        VALUES(?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(user_id,other_user_id) DO NOTHING
      `).bind(user.id, other.id)));
    }
    const pinnedRows = await this.env.DB.prepare(`SELECT other_user_id,opened_at FROM chat_open_conversations WHERE user_id=?`)
      .bind(user.id).all();
    const pinnedById = new Map((pinnedRows.results || []).map((row) => [String(row.other_user_id), row.opened_at]));
    return {
      me: publicUser(user),
      users: users.map((other, index) => ({
        ...other,
        unread_count: Number(counts[index]?.results?.[0]?.unread_count || 0),
        latest_unread_at: counts[index]?.results?.[0]?.latest_unread_at || null,
        pinned_chat: pinnedById.has(String(other.id)) ? 1 : 0,
        pinned_at: pinnedById.get(String(other.id)) || null
      }))
    };
  }

  async setConversationCircle(email, otherUserId, visible) {
    const user = await chatRpcUser(this.env, email);
    const other = await chatRpcTarget(this.env, user, otherUserId);
    if (visible) {
      await this.env.DB.prepare(`
        INSERT INTO chat_open_conversations(user_id,other_user_id,opened_at)
        VALUES(?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(user_id,other_user_id) DO UPDATE SET opened_at=CURRENT_TIMESTAMP
      `).bind(user.id, other.id).run();
    } else {
      await this.env.DB.prepare(`DELETE FROM chat_open_conversations WHERE user_id=? AND other_user_id=?`)
        .bind(user.id, other.id).run();
    }
    return { ok: true };
  }

  async profile(email) {
    const user = await chatRpcUser(this.env, email);
    return {
      id: user.id,
      displayName: user.chat_display_name || user.display_name,
      hasAvatar: Boolean(user.chat_avatar_key)
    };
  }

  async updateProfile(email, payload) {
    const user = await chatRpcUser(this.env, email);
    const name = String(payload?.displayName || '').trim().slice(0, 80);
    if (!name) throw new Error('Chat display name is required');
    let avatarKey = user.chat_avatar_key || null;
    const avatar = payload?.avatar;
    if (avatar) {
      const bytes = avatar.bytes instanceof Uint8Array ? avatar.bytes : new Uint8Array(avatar.bytes || []);
      if (!bytes.byteLength || bytes.byteLength > 2 * 1024 * 1024) throw new Error('Profile pictures must be 2 MB or smaller');
      const type = safeChatContentType(avatar.type);
      if (!/^image\/(jpeg|png|gif|webp)$/i.test(type)) throw new Error('Use a JPG, PNG, GIF, or WebP profile picture');
      avatarKey = `chat-profiles/${user.workspace_id}/${user.id}/avatar`;
      await this.env.FILES.put(avatarKey, bytes, { httpMetadata: { contentType: type } });
    }
    await this.env.DB.prepare(`UPDATE users SET chat_display_name=?,chat_avatar_key=? WHERE id=?`)
      .bind(name, avatarKey, user.id).run();
    return { ok: true, displayName: name, hasAvatar: Boolean(avatarKey) };
  }

  async profileAvatar(email, targetUserId) {
    const user = await chatRpcUser(this.env, email);
    const target = await this.env.DB.prepare(`SELECT chat_avatar_key FROM users WHERE id=? AND workspace_id=? AND active=1`)
      .bind(String(targetUserId || ''), user.workspace_id).first();
    if (!target?.chat_avatar_key) throw new Error('Profile picture not found');
    const object = await this.env.FILES.get(target.chat_avatar_key);
    if (!object?.body) throw new Error('Profile picture not found');
    return { bytes: new Uint8Array(await object.arrayBuffer()), type: object.httpMetadata?.contentType || 'image/jpeg' };
  }


  async messages(email, otherUserId) {
    const user = await chatRpcUser(this.env, email);
    const other = await chatRpcTarget(this.env, user, otherUserId);
    const roomId = directRoomId(user.id, other.id);
    const rows = await this.env.DB.prepare(`
      SELECT m.id,m.body,m.created_at,m.sender_user_id,u.display_name,u.role,
        m.attachment_name,m.attachment_type,m.attachment_size,
        (SELECT delivered_at FROM chat_message_deliveries d WHERE d.user_id=? AND d.message_id=m.id) AS delivered_at,
        (SELECT read_at FROM chat_message_reads r WHERE r.user_id=? AND r.message_id=m.id) AS seen_at
      FROM chat_messages m JOIN users u ON u.id=m.sender_user_id
      WHERE m.workspace_id=? AND m.channel_id=?
        AND m.created_at>=datetime('now','-30 days')
      ORDER BY m.created_at ASC LIMIT 200
    `).bind(other.id, other.id, user.workspace_id, roomId).all();
    const messages = rows.results || [];
    const unreadMessageIds = messages
      .filter((message) => message.sender_user_id !== user.id)
      .map((message) => message.id);
    for (let index = 0; index < unreadMessageIds.length; index += 50) {
      await this.env.DB.batch(unreadMessageIds.slice(index, index + 50).map((messageId) =>
        this.env.DB.prepare(`INSERT OR IGNORE INTO chat_message_deliveries(user_id,message_id,delivered_at) VALUES(?,?,CURRENT_TIMESTAMP)`)
          .bind(user.id, messageId)
      ));
      await this.env.DB.batch(unreadMessageIds.slice(index, index + 50).map((messageId) =>
        this.env.DB.prepare(`INSERT OR IGNORE INTO chat_message_reads(user_id,message_id,read_at) VALUES(?,?,CURRENT_TIMESTAMP)`)
          .bind(user.id, messageId)
      ));
    }
    if (messages.length) {
      const placeholders = messages.map(() => '?').join(',');
      const reactionRows = await this.env.DB.prepare(`
        SELECT message_id,user_id,emoji FROM chat_message_reactions
        WHERE message_id IN (${placeholders}) ORDER BY created_at ASC
      `).bind(...messages.map((message) => message.id)).all();
      for (const message of messages) {
        const grouped = new Map();
        for (const reaction of (reactionRows.results || []).filter((item) => item.message_id === message.id)) {
          const current = grouped.get(reaction.emoji) || { emoji: reaction.emoji, count: 0, reacted_by_me: false };
          current.count += 1;
          if (reaction.user_id === user.id) current.reacted_by_me = true;
          grouped.set(reaction.emoji, current);
        }
        message.reactions = [...grouped.values()];
      }
    }
    return { me: publicUser(user), otherUser: other, messages };
  }

  async react(email, otherUserId, messageId, emoji) {
    const user = await chatRpcUser(this.env, email);
    const other = await chatRpcTarget(this.env, user, otherUserId);
    const roomId = directRoomId(user.id, other.id);
    const allowed = ['👍', '❤️', '😂', '😮', '😢'];
    const selectedEmoji = String(emoji || '');
    if (!allowed.includes(selectedEmoji)) throw new Error('Unsupported reaction');
    const message = await this.env.DB.prepare(`
      SELECT id FROM chat_messages WHERE id=? AND workspace_id=? AND channel_id=?
        AND created_at>=datetime('now','-30 days')
    `).bind(String(messageId || ''), user.workspace_id, roomId).first();
    if (!message) throw new Error('Message not found or expired');
    const existing = await this.env.DB.prepare(`SELECT emoji FROM chat_message_reactions WHERE message_id=? AND user_id=?`)
      .bind(message.id, user.id).first();
    if (existing?.emoji === selectedEmoji) {
      await this.env.DB.prepare(`DELETE FROM chat_message_reactions WHERE message_id=? AND user_id=?`)
        .bind(message.id, user.id).run();
    } else {
      await this.env.DB.prepare(`
        INSERT INTO chat_message_reactions(message_id,user_id,emoji,created_at)
        VALUES(?,?,?,CURRENT_TIMESTAMP)
        ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=excluded.emoji,created_at=CURRENT_TIMESTAMP
      `).bind(message.id, user.id, selectedEmoji).run();
    }
    return { ok: true };
  }

  async send(email, otherUserId, payload) {
    const user = await chatRpcUser(this.env, email);
    const other = await chatRpcTarget(this.env, user, otherUserId);
    const data = typeof payload === 'object' && payload !== null ? payload : { body: payload };
    const text = String(data.body || '').trim().slice(0, 2000);
    const attachment = data.attachment || null;
    if (!text && !attachment) throw new Error('Message or attachment is required');
    const id = randomId('msg');
    const roomId = directRoomId(user.id, other.id);
    let attachmentKey = null;
    let attachmentName = null;
    let attachmentType = null;
    let attachmentSize = null;

    if (attachment) {
      const bytes = attachment.bytes instanceof Uint8Array
        ? attachment.bytes
        : new Uint8Array(attachment.bytes || []);
      if (!bytes.byteLength || bytes.byteLength > 5 * 1024 * 1024) {
        throw new Error('Attachments must be 5 MB or smaller');
      }
      attachmentName = safeChatFileName(attachment.name);
      attachmentType = safeChatContentType(attachment.type);
      attachmentSize = bytes.byteLength;
      attachmentKey = `chat/${user.workspace_id}/${roomId}/${id}/${attachmentName}`;
      await this.env.FILES.put(attachmentKey, bytes, {
        httpMetadata: { contentType: attachmentType },
        customMetadata: { expiresAfter: new Date(Date.now() + 30 * 86400000).toISOString() }
      });
    }

    try {
      await this.env.DB.prepare(`
        INSERT INTO chat_messages(
          id,workspace_id,channel_id,sender_user_id,body,
          attachment_key,attachment_name,attachment_type,attachment_size
        ) VALUES(?,?,?,?,?,?,?,?,?)
      `).bind(
        id,user.workspace_id,roomId,user.id,text,
        attachmentKey,attachmentName,attachmentType,attachmentSize
      ).run();
    } catch (error) {
      if (attachmentKey) await this.env.FILES.delete(attachmentKey);
      throw error;
    }
    return { ok: true, id };
  }

  async attachment(email, otherUserId, messageId) {
    const user = await chatRpcUser(this.env, email);
    const other = await chatRpcTarget(this.env, user, otherUserId);
    const roomId = directRoomId(user.id, other.id);
    const message = await this.env.DB.prepare(`
      SELECT attachment_key,attachment_name,attachment_type,attachment_size
      FROM chat_messages
      WHERE id=? AND workspace_id=? AND channel_id=?
        AND attachment_key IS NOT NULL
        AND created_at>=datetime('now','-30 days')
      LIMIT 1
    `).bind(String(messageId || ''), user.workspace_id, roomId).first();
    if (!message) throw new Error('Attachment not found or expired');
    const object = await this.env.FILES.get(message.attachment_key);
    if (!object?.body) throw new Error('Attachment not found or expired');
    return {
      bytes: new Uint8Array(await object.arrayBuffer()),
      name: message.attachment_name,
      type: message.attachment_type,
      size: message.attachment_size
    };
  }
}

function safeChatFileName(value) {
  const cleaned = String(value || 'attachment')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || 'attachment';
}

function safeChatContentType(value) {
  const type = String(value || '').toLowerCase().trim();
  return /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type)
    ? type.slice(0, 100)
    : 'application/octet-stream';
}

async function purgeExpiredChat(env) {
  const expired = await env.DB.prepare(`
    SELECT attachment_key FROM chat_messages
    WHERE created_at<datetime('now','-30 days')
      AND attachment_key IS NOT NULL
  `).all();
  const keys = (expired.results || []).map((row) => row.attachment_key).filter(Boolean);
  for (let index = 0; index < keys.length; index += 1000) {
    await env.FILES.delete(keys.slice(index, index + 1000));
  }
  await env.DB.prepare(`
    DELETE FROM chat_messages WHERE created_at<datetime('now','-30 days')
  `).run();
  await env.DB.prepare(`
    DELETE FROM chat_message_reads
    WHERE NOT EXISTS (
      SELECT 1 FROM chat_messages m WHERE m.id=chat_message_reads.message_id
    )
  `).run();
  await env.DB.prepare(`DELETE FROM chat_message_deliveries WHERE NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.id=chat_message_deliveries.message_id)`).run();
  await env.DB.prepare(`DELETE FROM chat_message_reactions WHERE NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.id=chat_message_reactions.message_id)`).run();
}

async function chatRpcUser(env, email) {
  const user = await env.DB.prepare(`
    SELECT id,workspace_id,email,display_name,chat_display_name,chat_avatar_key,role,active,presence_status,availability_status
    FROM users WHERE email=? COLLATE NOCASE AND active=1 LIMIT 1
  `).bind(String(email || '').trim().toLowerCase()).first();
  if (!user) throw new Error('Messaging access is not active for this email');
  return user;
}


async function chatRpcTarget(env, user, otherUserId) {
  const other = await env.DB.prepare(`
    SELECT id,display_name,email,role FROM users
    WHERE id=? AND workspace_id=? AND active=1
  `).bind(String(otherUserId || ''), user.workspace_id).first();
  if (!other || other.id === user.id) throw new Error('User not found');
  return other;
}

export { ChatRoom } from './chat-room.js';
