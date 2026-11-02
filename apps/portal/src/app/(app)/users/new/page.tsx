import { Card } from "@fxp/design-system";
import { InviteForm } from "@/components/invite-form";
import { DEFAULT_PASSWORD } from "@/server/default-password";

export default function NewUser() {
  return <><div className="page-title"><p className="muted">Account administration</p><h1>Invite user</h1></div><Card><InviteForm defaultPassword={DEFAULT_PASSWORD} /></Card></>;
}
