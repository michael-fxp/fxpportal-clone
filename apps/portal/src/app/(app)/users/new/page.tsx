import { Card } from "@fxp/design-system";
import { InviteForm } from "@/components/invite-form";
import { defaultPassword } from "@/server/default-password";
import { staffPage } from "@/server/staff-page";

export default async function NewUser() {
  await staffPage("users.manage");
  return <><h1 className="sr-only">Invite user</h1><Card><InviteForm defaultPassword={defaultPassword()} /></Card></>;
}
