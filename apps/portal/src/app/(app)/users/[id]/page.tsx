import { UserDetail } from "@/components/user-detail";
import { staffPage } from "@/server/staff-page";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  await staffPage("users.manage");
  return <UserDetail id={(await params).id} />;
}
