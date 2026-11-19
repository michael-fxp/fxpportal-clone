import { redirect } from "next/navigation";
import { AuthCard } from "@fxp/design-system";
import { ParentPage } from "@/components/parent-page";
import { PortalAuthLayout } from "@/components/portal-auth-layout";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { parentChildren } from "@/server/parent-accounts";

export const dynamic = "force-dynamic";

/**
 * Plan 0109, Gap 5: a parent's only page. Read only: each linked child's step-1 status, the line the player sees. No payment actions, uploads, CV, footage or Welcome Pack browsing
 * (the pack arrives by email). The links are read on every request, so removing one removes access at the next request.
 */
export default async function Parent() {
  const current = await session({ allowParent: true });
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (current.user.role !== "parent") redirect("/");
  const children = await parentChildren(await db(), current.user.id);
  return (
    <PortalAuthLayout page="Parent">
      <AuthCard title="Your child's progress" description={`Signed in as ${current.user.email}. This page is read only.`}>
        <ParentPage items={children} />
      </AuthCard>
    </PortalAuthLayout>
  );
}
