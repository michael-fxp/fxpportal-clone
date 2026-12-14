import { NavLink } from "./nav-link";
import { Alert, Card, CardHeader, EmptyState, Item, buttonClass } from "@fxp/design-system";
import type { FieldCheckRow } from "@/lib/field-check";

/**
 * Issue #277: Players › Field check, the one-off report of players whose positions or passports are not on the fixed lists. Each row names the answers to fix and opens the
 * player, where Edit player picks the right values. Read only.
 */
export function FieldCheckPage({ rows, checked }: { rows: readonly FieldCheckRow[]; checked: number }) {
  return (
    <Card>
      <CardHeader title="Positions and passports to fix" />
      <p className="muted">Players whose saved positions or passports are not on the lists, so opportunity matching cannot read them. Open the player and pick the right values in Edit player. {checked} players checked.</p>
      {rows.length === 0
        ? <EmptyState>Every player&apos;s positions and passports are on the lists.</EmptyState>
        : (
          <>
            <Alert tone="warning" title={`${rows.length} ${rows.length === 1 ? "player needs" : "players need"} a fix`}>Values not on the list are shown as they are saved.</Alert>
            <div className="field-check" role="list" aria-label="Players to fix">
              {rows.map(row => (
                <Item key={row.id} role="listitem" variant="outline" icon="warning-circle" title={row.name}
                  description={[row.list, row.positions.length ? `Positions: ${row.positions.join(", ")}` : "", row.passports.length ? `Passports: ${row.passports.join(", ")}` : ""].filter(Boolean).join(" · ")}
                  actions={<NavLink className={buttonClass({ variant: "secondary", size: "small" })} href={`/players/${encodeURIComponent(row.id)}`}>Open player</NavLink>} />
              ))}
            </div>
          </>
        )}
    </Card>
  );
}
