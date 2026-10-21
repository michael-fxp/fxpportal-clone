import { encryptSecret, decryptSecret, randomToken } from '../lib/crypto.js';

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/meetings.space.readonly'
];

export async function createGoogleAuthUrl(env, user, origin) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new Error('Google OAuth client is not configured');
  const state = randomToken(24);
  await env.DB.prepare(`INSERT INTO otp_codes(id,email,code_hash,expires_at) VALUES(?,?,?,datetime('now','+10 minutes'))`)
    .bind(`google_${state}`, user.email, state).run();
  const redirectUri = `${origin}/oauth/google/callback`;
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent',
    state,
    login_hint: env.GOOGLE_LOGIN_HINT || 'futxperform@gmail.com'
  });
  return `${GOOGLE_AUTH}?${params.toString()}`;
}

export async function finishGoogleOAuth(env, code, state, origin) {
  const stateRow = await env.DB.prepare(`SELECT * FROM otp_codes WHERE id=? AND code_hash=? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP`)
    .bind(`google_${state}`, state).first();
  if (!stateRow) throw new Error('Google authorization session expired or invalid');
  await env.DB.prepare(`UPDATE otp_codes SET used_at=CURRENT_TIMESTAMP WHERE id=?`).bind(`google_${state}`).run();
  const user = await env.DB.prepare(`SELECT * FROM users WHERE email=? COLLATE NOCASE AND active=1`).bind(stateRow.email).first();
  if (!user) throw new Error('Connected user no longer has access');
  const response = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: `${origin}/oauth/google/callback`,
      grant_type: 'authorization_code'
    })
  });
  const tokens = await response.json();
  if (!response.ok) throw new Error(`Google token exchange failed: ${tokens.error_description || tokens.error || response.status}`);
  const payload = {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || null,
    expires_at: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    scope: tokens.scope || SCOPES.join(' ')
  };
  const existing = await env.DB.prepare(`SELECT * FROM integration_settings WHERE workspace_id=? AND provider='google' AND account_label='futxperform'`).bind(user.workspace_id).first();
  if (!payload.refresh_token && existing?.encrypted_refresh_token) {
    try {
      const old = JSON.parse(await decryptSecret(existing.encrypted_refresh_token, existing.iv_b64, env.VAULT_KEY_B64));
      payload.refresh_token = old.refresh_token || null;
    } catch {}
  }
  const enc = await encryptSecret(JSON.stringify(payload), env.VAULT_KEY_B64);
  const id = existing?.id || `int_google_${user.workspace_id}`;
  await env.DB.prepare(`
    INSERT INTO integration_settings(id,workspace_id,provider,account_label,encrypted_refresh_token,iv_b64,metadata_json,active,updated_at)
    VALUES(?,?,?,?,?,?,?,1,CURRENT_TIMESTAMP)
    ON CONFLICT(workspace_id,provider,account_label) DO UPDATE SET
      encrypted_refresh_token=excluded.encrypted_refresh_token,
      iv_b64=excluded.iv_b64,
      metadata_json=excluded.metadata_json,
      active=1,
      updated_at=CURRENT_TIMESTAMP
  `).bind(id,user.workspace_id,'google','futxperform',enc.ciphertext,enc.ivB64,JSON.stringify({connectedBy:user.id,loginHint:env.GOOGLE_LOGIN_HINT || 'futxperform@gmail.com'})).run();
  return { user, connected: true };
}

export async function getGoogleAccessToken(env, workspaceId='ws_futxperform') {
  if (env.GOOGLE_ACCESS_TOKEN) return env.GOOGLE_ACCESS_TOKEN;
  const row = await env.DB.prepare(`SELECT * FROM integration_settings WHERE workspace_id=? AND provider='google' AND account_label='futxperform' AND active=1`).bind(workspaceId).first();
  if (!row?.encrypted_refresh_token) return null;
  const tokens = JSON.parse(await decryptSecret(row.encrypted_refresh_token, row.iv_b64, env.VAULT_KEY_B64));
  if (tokens.access_token && Number(tokens.expires_at || 0) > Date.now() + 60000) return tokens.access_token;
  if (!tokens.refresh_token || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return tokens.access_token || null;
  const response = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token'
    })
  });
  const fresh = await response.json();
  if (!response.ok) throw new Error(`Google token refresh failed: ${fresh.error_description || fresh.error || response.status}`);
  tokens.access_token = fresh.access_token;
  tokens.expires_at = Date.now() + Number(fresh.expires_in || 3600) * 1000;
  const enc = await encryptSecret(JSON.stringify(tokens), env.VAULT_KEY_B64);
  await env.DB.prepare(`UPDATE integration_settings SET encrypted_refresh_token=?,iv_b64=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
    .bind(enc.ciphertext, enc.ivB64, row.id).run();
  return tokens.access_token;
}

export async function googleConnectionStatus(env, workspaceId) {
  const row = await env.DB.prepare(`SELECT account_label,metadata_json,active,updated_at FROM integration_settings WHERE workspace_id=? AND provider='google' AND account_label='futxperform'`).bind(workspaceId).first();
  return { connected: !!row?.active || !!env.GOOGLE_ACCESS_TOKEN, account: env.GOOGLE_LOGIN_HINT || 'futxperform@gmail.com', updatedAt: row?.updated_at || null };
}

export async function sendGmail(env, workspaceId, to, subject, text) {
  const token = await getGoogleAccessToken(env, workspaceId);
  if (!token) return { skipped:true, reason:'Google account is not connected' };
  if (!to) return { skipped:true, reason:'Recipient email is missing' };
  const from = env.GOOGLE_LOGIN_HINT || 'futxperform@gmail.com';
  const message = [`From: Futxperform <${from}>`,`To: ${to}`,`Subject: ${subject}`,'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','',text].join('\r\n');
  const bytes = new TextEncoder().encode(message);
  let binary=''; for (const b of bytes) binary += String.fromCharCode(b);
  const raw = btoa(binary).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method:'POST',
    headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},
    body:JSON.stringify({raw})
  });
  const data = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(`Gmail API ${response.status}: ${data.error?.message || 'send failed'}`);
  return { delivered:true, id:data.id };
}
