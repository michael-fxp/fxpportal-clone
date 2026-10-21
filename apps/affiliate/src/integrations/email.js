import { sendPlayerEmail } from './ghl.js';
import { sendGmail } from './google-auth.js';

export async function deliverLoginCode(env, user, code) {
  if (!env.OTP_DELIVERY_WEBHOOK_URL) return { skipped: true, reason: 'No OTP delivery webhook configured' };
  const response = await fetch(env.OTP_DELIVERY_WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(env.OTP_DELIVERY_WEBHOOK_SECRET ? { authorization: `Bearer ${env.OTP_DELIVERY_WEBHOOK_SECRET}` } : {})
    },
    body: JSON.stringify({
      to: user.email,
      subject: 'Your Futxperform Affiliate login code',
      text: `Your login code is ${code}. It expires in 10 minutes.`
    })
  });
  if (!response.ok) throw new Error(`OTP email service returned ${response.status}`);
  return { delivered: true };
}

export async function deliverUserEmail(env, user, subject, message) {
  if (!user?.email) {
    return {
      skipped: true,
      reason: 'Recipient email is missing'
    };
  }

  let webhookError = null;

  if (env.OTP_DELIVERY_WEBHOOK_URL) {
    try {
      const response = await fetch(env.OTP_DELIVERY_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(env.OTP_DELIVERY_WEBHOOK_SECRET
            ? { authorization: `Bearer ${env.OTP_DELIVERY_WEBHOOK_SECRET}` }
            : {})
        },
        body: JSON.stringify({
          to: user.email,
          subject,
          text: message
        })
      });

      if (!response.ok) {
        throw new Error(
          `App email service returned ${response.status}`
        );
      }

      return {
        delivered: true,
        provider: 'webhook'
      };
    } catch (err) {
      webhookError = err;
      console.error(JSON.stringify({
        event: 'app_email_webhook_failed',
        error: err?.message,
        userId: user?.id
      }));
    }
  }

  try {
    const gmail = await sendGmail(
      env,
      user.workspace_id || 'ws_futxperform',
      user.email,
      subject,
      message
    );

    if (gmail?.delivered) {
      return {
        ...gmail,
        provider: 'gmail'
      };
    }

    if (webhookError) throw webhookError;

    return {
      skipped: true,
      reason:
        gmail?.reason ||
        'No app email delivery provider is configured'
    };
  } catch (err) {
    if (webhookError) {
      throw new Error(
        `${webhookError.message}; Gmail fallback: ${err.message}`
      );
    }

    throw err;
  }
}

export async function deliverPlayerReminder(env, player, subject, message, workspaceId='ws_futxperform') {
  if (player?.email) {
    try {
      const gmail = await sendGmail(env, workspaceId, player.email, subject, message);
      if (gmail?.delivered) return { ...gmail, provider:'gmail' };
    } catch (err) {
      console.error(JSON.stringify({event:'gmail_player_email_failed',error:err.message,playerId:player?.id}));
    }
  }
  const html = `<p>${escapeHtml(message).replaceAll('\n','<br>')}</p>`;
  const result = await sendPlayerEmail(env, player, subject, html, message);
  return { ...result, provider:'ghl' };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#039;' }[char]));
}
