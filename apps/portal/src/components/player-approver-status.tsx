import { Alert } from "@fxp/design-system";
import { playerApproverStatus } from "@/lib/player-approvals";
import type { PlayerApprover } from "@/lib/player-approvals";

export function PlayerApproverStatus({ approvers }: { approvers: readonly PlayerApprover[] }) {
  const status = playerApproverStatus(approvers);
  return <Alert tone={status.tone}>{status.message}</Alert>;
}
