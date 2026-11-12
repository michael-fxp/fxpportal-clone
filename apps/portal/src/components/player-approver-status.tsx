import { Alert } from "@fxp/design-system";
import { playerApproverStatus } from "@/lib/player-approvals";
import type { PlayerApprover } from "@/lib/player-approvals";

export function PlayerApproverStatus({ approvers }: { approvers: readonly PlayerApprover[] }) {
  const status = playerApproverStatus(approvers);
  // A working approver needs no banner; only a missing or not-yet-ready one is worth a notice.
  if (status.tone === "success") return null;
  return <Alert tone={status.tone}>{status.message}</Alert>;
}
