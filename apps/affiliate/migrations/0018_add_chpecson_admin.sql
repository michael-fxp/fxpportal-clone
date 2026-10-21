-- Create or promote the requested admin account on existing databases.
INSERT INTO users (id, workspace_id, email, display_name, role, active)
VALUES ('u_admin_chpecson', 'ws_futxperform', 'chpecson@gmail.com', 'CH Pecson', 'admin', 1)
ON CONFLICT(email) DO UPDATE SET role='admin', active=1;
