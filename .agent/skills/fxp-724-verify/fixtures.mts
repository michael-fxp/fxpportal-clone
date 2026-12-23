// Prints the SQL for the throwaway accounts of a #724 run as JSON on stdout. Run through tsx from apps/portal.
// Env: E724_TARGET (local | staging), E724_PASSWORD (local only; the admin signs in with it).
import { setPasswordSql } from "../../../apps/portal/src/server/credentials";
import { hashPassword } from "../../../apps/portal/src/server/password";

const local = process.env.E724_TARGET === "local";
const password = process.env.E724_PASSWORD ?? "";
const mail = (name: string) => `${name}@example.test`;
const account = (id: string, name: string, role: string) =>
  `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('${id}','${name}','${mail(id)}','${role}','active',1,0,0);`;
const editorHub = (id: string) => `INSERT INTO user_hub_access(user_id,hub) VALUES ('${id}','highlight_editors');`;

const sql = [
  account("e724verify-editor-a", "E724 Editor A", "staff"), editorHub("e724verify-editor-a"),
  account("e724verify-editor-b", "E724 Editor B", "staff"), editorHub("e724verify-editor-b"),
];
if (local) {
  sql.push(account("e724verify-admin", "E724 Admin", "admin"), setPasswordSql("e724verify-admin", await hashPassword(password)));
  sql.push(account("e724verify-staff-c", "E724 Staff C", "staff"), `INSERT INTO user_hub_access(user_id,hub) VALUES ('e724verify-staff-c','recruitment');`);
}
console.log(JSON.stringify(sql.join("\n")));
