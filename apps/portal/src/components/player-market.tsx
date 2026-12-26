import type { ReactNode } from "react";
import { BlurredPreview, FeedbackCard, Icon, MarketCard, MarketCards, MarketHeader, SampleBlock, StageTimeline, feedbackActionClass } from "@fxp/design-system";
import { FEEDBACK_EMPTY_LINE, MARKET_EMPTY_LINE } from "@/lib/market";
import type { PlayerMarket } from "@/server/market";

/**
 * The live player's Market tab (issue #230, Premium Directions screen 09): YOUR MARKET over the current stage, the dated stage timeline (stage 1 only and the "fully paid" line on a split plan
 * not fully paid), MARKETS WE ARE WORKING and the CLUB FEEDBACK cards newest first, each with its action while it is open. Markup only: the page passes the data.
 * Issue #272: in the portal preview (`preview`) the stage and the markets are sample content (the "Sample" tag) and the feedback, which would read like a real club's, is blurred.
 */
export function PlayerMarketView({ market, preview }: { market: PlayerMarket; preview?: { feedbackLocked: string } }) {
  const sample = (node: ReactNode) => (preview ? <SampleBlock>{node}</SampleBlock> : node);
  const feedback = market.feedback.length
    ? market.feedback.map(card => (
      <FeedbackCard key={card.id} topic={card.topic} done={card.done} action={card.action ? <a className={feedbackActionClass} href={card.action.href}>{card.action.label}<Icon name="arrow-right" size={16} /></a> : undefined}>{card.body}</FeedbackCard>
    ))
    : <MarketCards title="Club feedback" empty={FEEDBACK_EMPTY_LINE} />;
  return (
    <div className="ds-market">
      {sample(<><MarketHeader eyebrow="Your market" title={market.title} /><StageTimeline stages={market.timeline} /></>)}
      {market.unpaidLine && <p className="ds-market-cards__empty">{market.unpaidLine}</p>}
      {!market.past && sample(<MarketCards title="Markets we are working" empty={MARKET_EMPTY_LINE}>
        {market.markets.map(row => <MarketCard key={row.id} country={row.countryName} level={row.levelTier} />)}
      </MarketCards>)}
      {preview ? <BlurredPreview message={preview.feedbackLocked}>{feedback}</BlurredPreview> : feedback}
    </div>
  );
}
