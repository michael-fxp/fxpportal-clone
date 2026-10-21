import { randomId } from './crypto.js';

export async function notifyUser(env, userId, workspaceId, kind, title, body, channel = 'in_app') {
  const id = randomId('notif');
  await env.DB.prepare(`
    INSERT INTO notifications(id,workspace_id,user_id,kind,title,body,channel)
    VALUES(?,?,?,?,?,?,?)
  `).bind(id, workspaceId, userId, kind, title, body, channel).run();
  return id;
}

export async function notifyRole(env, workspaceId, roles, kind, title, body) {
  const placeholders = roles.map(() => '?').join(',');
  const users = await env.DB.prepare(`SELECT id FROM users WHERE workspace_id=? AND active=1 AND role IN (${placeholders})`)
    .bind(workspaceId, ...roles).all();
  await Promise.all((users.results || []).map((u) => notifyUser(env, u.id, workspaceId, kind, title, body)));
}
