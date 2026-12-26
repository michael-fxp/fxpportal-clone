import { Card } from "@fxp/design-system";
import { playerDate } from "@/lib/dates";
import type { AdminReferral } from "@/server/referrals";

/** Issue #795: who referred this player, on Player Detail for admins only (`playerAdminSlots` leaves it out for staff). */
export function ReferredByCard({ referral, zone }: { referral: AdminReferral; zone?: string }) {
  return (
    <Card>
      <h2 className="section-title">Referred by</h2>
      <p>{referral.referrerContactId ? <a className="player-link" href={`/players/${encodeURIComponent(referral.referrerContactId)}`}>{referral.referrer}</a> : referral.referrer}</p>
      <p className="muted">Applied through their link on {playerDate(referral.appliedAt, zone)}.</p>
    </Card>
  );
}
