import { randomId, randomToken, sha256, timingSafeEqualString } from './crypto.js';
import { getCookie } from './http.js';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;
const HUB_LOGIN_TICKET_TTL_SECONDS = 60;
const PASSWORD_RESET_TTL_SECONDS = 60 * 15;
const PASSWORD_RESET_COOLDOWN_MINUTES = 2;
const PASSWORD_ITERATIONS = 100000;

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function passwordError(message, status = 401) {
  return Object.assign(new Error(message), { status });
}

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

async function derivePasswordHash(password, saltBytes) {
  const encoder = new TextEncoder();

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBytes,
      iterations: PASSWORD_ITERATIONS
    },
    keyMaterial,
    256
  );

  return bytesToBase64(new Uint8Array(bits));
}

async function createPasswordHash(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);

  return {
    salt: bytesToBase64(salt),
    hash: await derivePasswordHash(password, salt)
  };
}

async function verifyPassword(password, storedSalt, storedHash) {
  if (!storedSalt || !storedHash) return false;

  const calculatedHash = await derivePasswordHash(
    password,
    base64ToBytes(storedSalt)
  );

  return timingSafeEqualString(calculatedHash, storedHash);
}

async function createSession(env, user) {
  const token = randomToken(32);
  const tokenHash = await sha256(token);
  const sessionId = randomId('sess');
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_SECONDS * 1000
  ).toISOString();

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO sessions (id,user_id,token_hash,expires_at)
       VALUES (?,?,?,?)`
    ).bind(sessionId, user.id, tokenHash, expiresAt),

    env.DB.prepare(
      `UPDATE users
       SET last_seen_at=CURRENT_TIMESTAMP
       WHERE id=?`
    ).bind(user.id)
  ]);

  return {
    token,
    user,
    expiresAt,
    maxAge: SESSION_TTL_SECONDS
  };
}

export async function loginWithPassword(env, email, password) {
  const normalized = normalizeEmail(email);

  const user = await env.DB.prepare(`
    SELECT
      id,
      workspace_id,
      email,
      display_name,
      role,
      active,
      presence_status,
      password_hash,
      password_salt,
      must_change_password
    FROM users
    WHERE email = ? COLLATE NOCASE
    LIMIT 1
  `).bind(normalized).first();

  if (!user || !user.active) {
    throw passwordError('Email is not associated with Futxperform.');
  }

  const submittedPassword = String(password || '');

  /*
   * First login:
   * the user has no personal password yet.
   * They must enter the temporary password configured
   * as the Cloudflare TEMP_LOGIN_PASSWORD secret.
   */
  if (!user.password_hash || Number(user.must_change_password) === 1) {
    const temporaryPassword = String(env.TEMP_LOGIN_PASSWORD || '');

    if (
      !temporaryPassword ||
      submittedPassword !== temporaryPassword
    ) {
      throw passwordError('Incorrect password.');
    }

    return {
      requiresPasswordChange: true,
      email: user.email,
      displayName: user.display_name,
      role: user.role
    };
  }

  const valid = await verifyPassword(
    submittedPassword,
    user.password_salt,
    user.password_hash
  );

  if (!valid) {
    throw passwordError('Incorrect password.');
  }

  const result = await createSession(env, user);

  return {
    requiresPasswordChange: false,
    ...result
  };
}

export async function setInitialPassword(
  env,
  email,
  temporaryPassword,
  newPassword
) {
  const normalized = normalizeEmail(email);

  const user = await env.DB.prepare(`
    SELECT
      id,
      workspace_id,
      email,
      display_name,
      role,
      active,
      presence_status,
      password_hash,
      password_salt,
      must_change_password
    FROM users
    WHERE email = ? COLLATE NOCASE
    LIMIT 1
  `).bind(normalized).first();

  if (!user || !user.active) {
    throw passwordError('Email is not associated with Futxperform.');
  }

  if (
    user.password_hash &&
    Number(user.must_change_password) !== 1
  ) {
    throw passwordError(
      'A password has already been created for this account.',
      400
    );
  }

  const expectedTemporaryPassword =
    String(env.TEMP_LOGIN_PASSWORD || '');

  if (
    !expectedTemporaryPassword ||
    String(temporaryPassword || '') !== expectedTemporaryPassword
  ) {
    throw passwordError('Incorrect temporary password.');
  }

  const password = String(newPassword || '');

  if (password.length < 10) {
    throw passwordError(
      'Your new password must be at least 10 characters.',
      400
    );
  }

  if (password === expectedTemporaryPassword) {
    throw passwordError(
      'Please choose a password different from the temporary password.',
      400
    );
  }

  const { salt, hash } = await createPasswordHash(password);

  await env.DB.prepare(`
    UPDATE users
    SET
      password_hash=?,
      password_salt=?,
      must_change_password=0,
      password_changed_at=CURRENT_TIMESTAMP
    WHERE id=?
  `).bind(hash, salt, user.id).run();

  const refreshedUser = {
    ...user,
    password_hash: hash,
    password_salt: salt,
    must_change_password: 0
  };

  const result = await createSession(env, refreshedUser);

  return {
    success: true,
    ...result
  };
}

export async function createPasswordReset(env, email) {
  const normalized = normalizeEmail(email);

  if (!normalized) return null;

  const user = await env.DB.prepare(`
    SELECT
      id,
      workspace_id,
      email,
      display_name,
      role,
      active
    FROM users
    WHERE email = ? COLLATE NOCASE
    LIMIT 1
  `).bind(normalized).first();

  // Keep the public response identical for unknown/inactive accounts.
  if (!user || !user.active) return null;

  const recent = await env.DB.prepare(`
    SELECT id
    FROM password_reset_tokens
    WHERE
      user_id=?
      AND used_at IS NULL
      AND created_at > datetime('now', ?)
    LIMIT 1
  `).bind(
    user.id,
    `-${PASSWORD_RESET_COOLDOWN_MINUTES} minutes`
  ).first();

  if (recent) {
    return {
      user,
      throttled: true
    };
  }

  const token = randomToken(32);
  const tokenHash = await sha256(token);
  const resetId = randomId('pwreset');
  const expiresAt = new Date(
    Date.now() + PASSWORD_RESET_TTL_SECONDS * 1000
  ).toISOString();

  await env.DB.batch([
    env.DB.prepare(`
      UPDATE password_reset_tokens
      SET used_at=CURRENT_TIMESTAMP
      WHERE user_id=? AND used_at IS NULL
    `).bind(user.id),

    env.DB.prepare(`
      DELETE FROM password_reset_tokens
      WHERE created_at < datetime('now','-1 day')
    `),

    env.DB.prepare(`
      INSERT INTO password_reset_tokens(
        id,
        user_id,
        token_hash,
        expires_at
      )
      VALUES(?,?,?,?)
    `).bind(
      resetId,
      user.id,
      tokenHash,
      expiresAt
    )
  ]);

  return {
    user,
    token,
    expiresAt,
    throttled: false
  };
}

export async function resetPassword(env, token, newPassword) {
  const rawToken = String(token || '').trim();

  if (rawToken.length < 20) {
    throw passwordError(
      'This password reset link is invalid or has expired.',
      400
    );
  }

  const tokenHash = await sha256(rawToken);

  const reset = await env.DB.prepare(`
    SELECT
      r.id AS reset_id,
      r.user_id,
      r.expires_at,
      r.used_at,
      u.email,
      u.active,
      u.password_hash,
      u.password_salt
    FROM password_reset_tokens r
    JOIN users u ON u.id=r.user_id
    WHERE r.token_hash=?
    LIMIT 1
  `).bind(tokenHash).first();

  const expiresAt = reset?.expires_at
    ? Date.parse(reset.expires_at)
    : Number.NaN;

  if (
    !reset ||
    !reset.active ||
    reset.used_at ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= Date.now()
  ) {
    throw passwordError(
      'This password reset link is invalid or has expired.',
      400
    );
  }

  const password = String(newPassword || '');

  if (password.length < 10) {
    throw passwordError(
      'Your new password must be at least 10 characters.',
      400
    );
  }

  if (
    reset.password_hash &&
    reset.password_salt &&
    await verifyPassword(
      password,
      reset.password_salt,
      reset.password_hash
    )
  ) {
    throw passwordError(
      'Please choose a password different from your current password.',
      400
    );
  }

  const { salt, hash } = await createPasswordHash(password);

  await env.DB.batch([
    env.DB.prepare(`
      UPDATE users
      SET
        password_hash=?,
        password_salt=?,
        must_change_password=0,
        password_changed_at=CURRENT_TIMESTAMP
      WHERE id=?
    `).bind(
      hash,
      salt,
      reset.user_id
    ),

    env.DB.prepare(`
      UPDATE password_reset_tokens
      SET used_at=CURRENT_TIMESTAMP
      WHERE user_id=? AND used_at IS NULL
    `).bind(reset.user_id),

    // A password reset signs the account out everywhere.
    env.DB.prepare(`
      DELETE FROM sessions
      WHERE user_id=?
    `).bind(reset.user_id)
  ]);

  return {
    success: true,
    email: reset.email
  };
}

export async function getSessionUser(env, request) {
  const token = getCookie(request, 'fxp_session');
  if (!token) return null;

  const tokenHash = await sha256(token);

  const user = await env.DB.prepare(`
    SELECT
      u.id,
      u.workspace_id,
      u.email,
      u.display_name,
      u.role,
      u.active,
      u.presence_status,
      s.id AS session_id,
      s.expires_at
    FROM sessions s
    JOIN users u ON u.id=s.user_id
    WHERE
      s.token_hash=?
      AND s.expires_at > CURRENT_TIMESTAMP
      AND u.active=1
    LIMIT 1
  `).bind(tokenHash).first();

  if (!user) return null;

  return user;
}

export async function createHubLoginTicket(env, request) {
  const user = await getSessionUser(env, request);
  if (!user) throw passwordError('Authentication required.', 401);

  const token = randomToken(32);
  const tokenHash = await sha256(token);
  const expiresAt = new Date(
    Date.now() + HUB_LOGIN_TICKET_TTL_SECONDS * 1000
  ).toISOString();

  await env.DB.batch([
    env.DB.prepare(`
      DELETE FROM hub_login_tickets
      WHERE expires_at <= CURRENT_TIMESTAMP OR used_at IS NOT NULL
    `),
    env.DB.prepare(`
      INSERT INTO hub_login_tickets(id,user_id,token_hash,expires_at)
      VALUES(?,?,?,?)
    `).bind(randomId('hubticket'), user.id, tokenHash, expiresAt)
  ]);

  return { token, expiresAt };
}

export async function redeemHubLoginTicket(env, token) {
  const rawToken = String(token || '').trim();
  if (rawToken.length < 20) {
    throw passwordError('This Hub login link is invalid or has expired.', 400);
  }

  const tokenHash = await sha256(rawToken);
  const ticket = await env.DB.prepare(`
    SELECT
      t.id AS ticket_id,
      u.id,
      u.workspace_id,
      u.email,
      u.display_name,
      u.role,
      u.active,
      u.presence_status
    FROM hub_login_tickets t
    JOIN users u ON u.id=t.user_id
    WHERE
      t.token_hash=?
      AND t.used_at IS NULL
      AND t.expires_at > CURRENT_TIMESTAMP
      AND u.active=1
    LIMIT 1
  `).bind(tokenHash).first();

  if (!ticket) {
    throw passwordError('This Hub login link is invalid or has expired.', 400);
  }

  const consumed = await env.DB.prepare(`
    UPDATE hub_login_tickets
    SET used_at=CURRENT_TIMESTAMP
    WHERE id=? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP
  `).bind(ticket.ticket_id).run();

  if (Number(consumed.meta?.changes || 0) !== 1) {
    throw passwordError('This Hub login link has already been used.', 400);
  }

  return createSession(env, ticket);
}

export async function logout(env, request) {
  const token = getCookie(request, 'fxp_session');
  if (!token) return;

  const tokenHash = await sha256(token);

  await env.DB.prepare(
    `DELETE FROM sessions WHERE token_hash=?`
  ).bind(tokenHash).run();
}
