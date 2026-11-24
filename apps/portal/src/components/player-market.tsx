import { FeedbackCard, MarketCard, MarketCards, MarketHeader, StageTimeline, feedbackActionClass } from "@fxp/design-system";
import { FEEDBACK_EMPTY_LINE, MARKET_EMPTY_LINE } from "@/lib/market";
import type { PlayerMarket } from "@/server/market";

/**
 * The live player's Market tab (issue #230, Premium Directions screen 09): YOUR MARKET over the current stage, the dated stage timeline (stage 1 only and the "fully paid" line on a split plan
 * not fully paid), MARKETS WE ARE WORKING and the CLUB FEEDBACK cards newest first, each with its action while it is open. Markup only: the page passes the data.
 */
export function PlayerMarketView({ market }: { market: PlayerMarket }) {
  return (
    <div className="ds-market">
      <MarketHeader eyebrow="Your market" title={market.title} />
      <StageTimeline stages={market.timeline} />
      {market.unpaidLine && <p className="ds-market-cards__empty">{market.unpaidLine}</p>}
      <MarketCards title="Markets we are working" empty={MARKET_EMPTY_LINE}>
        {market.markets.map(row => <MarketCard key={row.id} country={row.countryName} level={row.levelTier} />)}
      </MarketCards>
      {market.feedback.length
        ? market.feedback.map(card => (
          <FeedbackCard key={card.id} topic={card.topic} done={card.done} action={card.action ? <a className={feedbackActionClass} href={card.action.href}>{card.action.label}</a> : undefined}>{card.body}</FeedbackCard>
        ))
        : <MarketCards title="Club feedback" empty={FEEDBACK_EMPTY_LINE} />}
    </div>
  );
}
