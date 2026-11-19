import Link from "next/link";
import { Card, StatusBadge } from "@fxp/design-system";
import type { CardQueueRow } from "@/server/payment-flow";

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";

/**
 * The card request queue on the Approvals page (plan 0108, plan 2): every open request, oldest first, so the 12-hour target is visible. Each row opens /approvals/[id], where a funds
 * reviewer approves, declines, contacts first or returns the player to bank transfer. Hidden when there is none.
 */
export function CardRequestQueue({ rows }: { rows: readonly CardQueueRow[] }) {
  if (!rows.length) return null;
  return (
    <Card>
      <h2>Card requests ({rows.length})</h2>
      <ol className="audit-list" aria-label="Card requests">
        {rows.map(row => (
          <li key={row.id}>
            <Link className="player-name-link" href={`/approvals/${encodeURIComponent(row.id)}`}>{row.playerName || row.playerEmail}</Link>{" "}
            <StatusBadge tone="info">{row.statusLabel}</StatusBadge>
            <br /><span className="muted">{row.reasonLabel} · requested {when(row.requestedAt)}{row.firstActionAt ? ` · first action ${when(row.firstActionAt)}` : " · not acted on yet"}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
