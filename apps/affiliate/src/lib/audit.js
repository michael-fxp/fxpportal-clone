import { randomId } from './crypto.js';

export async function audit(env, user, action, entityType, entityId = null, metadata = null) {
  await env.DB.prepare(`
    INSERT INTO audit_logs(id,workspace_id,actor_user_id,action,entity_type,entity_id,metadata_json)
    VALUES(?,?,?,?,?,?,?)
  `).bind(
    randomId('audit'),
    user.workspace_id,
    user.id,
    action,
    entityType,
    entityId,
    metadata ? JSON.stringify(metadata) : null
  ).run();
}
