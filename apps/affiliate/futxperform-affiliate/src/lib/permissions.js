export const ROLE_TABS = {
  client: ['dashboard','calendar','sixth-week','notes','payments','tasks','player-activity','attendance','eod','weekly-report','files','vault','access'],
  admin: ['dashboard','calendar','sixth-week','notes','tasks','projects','player-activity','payments','attendance','staff-status','eod','weekly-report','files','vault','access','audit','maintenance'],
  staff: ['dashboard','tasks','projects','player-activity','notes','attendance','eod','weekly-report','files'],
  trainee: ['dashboard','tasks','projects','audit','files','weekly-report','attendance','eod','notes']
};

export function can(user, action) {
  if (!user) return false;
  const role = user.role;
  const matrix = {
    manage_access: ['admin'],
    manage_hub_access: ['admin','client'],
    view_audit: ['admin','trainee'],
    manage_integrations: ['admin'],
    manage_vault: ['admin','client'],
    view_vault: ['admin','client'],
    manage_players: ['admin','client'],
    manage_opportunities: ['admin','client','staff'],
    create_meeting: ['admin','client'],
    manage_payment: ['admin','client'],
    create_task: ['admin','client','staff'],
    claim_task: ['admin','staff','trainee'],
    assign_task: ['admin','client','staff'],
    manage_file: ['admin','client','staff','trainee'],
    upload_file: ['admin','client','staff','trainee'],
    view_all_attendance: ['admin','client'],
    clock_attendance: ['admin','staff','trainee'],
    admin_view_as: ['admin'],
    update_presence: ['admin','staff','trainee'],
    manage_projects: ['admin','staff'],
    view_projects: ['admin','staff','trainee'],
    post_project_update: ['admin','staff','trainee'],
    manage_templates: ['admin','client'],
    send_player_reminder: ['admin','client']
  };
  return (matrix[action] || []).includes(role);
}

export function assertCan(user, action) {
  if (!can(user, action)) {
    const err = new Error('Forbidden');
    err.status = 403;
    throw err;
  }
}
