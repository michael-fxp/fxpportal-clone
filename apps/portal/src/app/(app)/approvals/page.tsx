import { redirect } from "next/navigation";
import { CardRequestQueue } from "@/components/card-request-queue";
import { PlayerApprovalsPage } from "@/components/player-approvals-page";
import { canViewApprovals } from "@/lib/player-approvals";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { cardQueue } from "@/server/payment-flow";

export const dynamic = "force-dynamic";

/** Approvals queue. Admins, and closers (read only, their own submissions, plan 0053); only the approver decides. Open card requests (plan 0108) are listed first. */
export default async function PlayerApprovals() {
  const current = await session();
  if (!current?.user || !canViewApprovals(current.user)) redirect("/forbidden");
  const admin = current.user.role === "admin";
  const cards = await cardQueue(await db(), admin ? undefined : current.user.id).catch(() => []);
  return (
    <>
      <CardRequestQueue rows={cards} />
      <PlayerApprovalsPage readOnly={!admin} />
    </>
  );
}
