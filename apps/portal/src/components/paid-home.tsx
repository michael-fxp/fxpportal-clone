import { ActionCard, HomeGreeting, HomeSection, Item, StatTile, StatTiles, StatusCard, actionCardButtonClass } from "@fxp/design-system";
import { PLAYER_OPPORTUNITIES, STAGE_TOTAL } from "@/lib/player-stage";
import type { PaidHome } from "@/server/paid-home";
import { SettleDateCard } from "./settle-date-card";

/**
 * The live player's Home (issue #229, Premium Directions screen 08): "Good morning JORDAN", YOUR STATUS (stage, "Stage x of 5 · updated today", dots), the gold ONE THING TODAY card,
 * the two stat tiles (days to the window, new opportunities that fit) and one result FROM THE FXP NETWORK. A block with no data is hidden. Markup only: the page passes the data.
 */
export function PaidHomeView({ home }: { home: PaidHome }) {
  return (
    <div className="ds-home">
      <HomeGreeting greeting={home.greeting} name={home.name} />
      {home.status && <StatusCard dot="positive" eyebrow="Your status" title={home.status.title} meta={home.status.meta} stage={home.status.stage} total={STAGE_TOTAL} />}
      {home.unpaidLine && <p className="ds-home-greeting__line">{home.unpaidLine}</p>}
      {/* Issue #297: while the settle-date question is open it is the one thing today (one gold Save); an agreed due date shows under the card. */}
      {home.oneThing && (home.settle?.canSet
        ? <SettleDateCard card={home.settle} eyebrow="One thing today" title={home.oneThing.title} />
        : <ActionCard eyebrow="One thing today" title={home.oneThing.title} alert={home.oneThing.alert} action={<a className={actionCardButtonClass} href={home.oneThing.action.href}>{home.oneThing.action.label}</a>} />)}
      {home.settle && !home.settle.canSet && <SettleDateCard card={home.settle} />}
      {(home.window || home.opportunities !== null) && (
        <StatTiles>
          {home.window && <StatTile value={home.window.days} label={home.window.label} tone="urgent" />}
          {home.opportunities !== null && <StatTile value={home.opportunities} label="New opportunities that fit you" href={PLAYER_OPPORTUNITIES} tone="gold" />}
        </StatTiles>
      )}
      {home.result && (
        <HomeSection title="From the FXP network">
          <Item variant="outline" icon="trophy" title={`${home.result.label} · ${home.result.outcome}`} description={`${home.result.country} · ${home.result.level} · ${home.result.month}`} />
        </HomeSection>
      )}
    </div>
  );
}
