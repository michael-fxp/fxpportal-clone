import { Alert, Icon, MarketHeader, OpportunityBadge, OpportunityCard, OpportunityList } from "@fxp/design-system";
import { MIGRATED_LOCKS } from "@/lib/migrated-access";
import { MATCHED_TAG } from "@/lib/opportunity-presentations";
import type { CompletedOpportunities } from "@/server/opportunity-requests";

/**
 * Issue #793: a completed player's Opportunities tab: the matching roles of the last 30 days, locked (country and level only), how to renew, and the player's own requests with
 * nothing to answer. `requestsFirst`: opened from a notice about a request (`?tab=requested`). Markup only: the server leaves every other role fact out of `data`.
 */
export function CompletedOpportunitiesView({ data, requestsFirst = false }: { data: CompletedOpportunities; requestsFirst?: boolean }) {
  const renew = MIGRATED_LOCKS.membership_completed;
  const roles = (
    <OpportunityList label="New roles" empty="No new roles match your profile right now.">
      {data.roles.map((role, index) => <OpportunityCard key={index} open={false} title={role} badge={<OpportunityBadge tone="muted"><Icon name="lock-simple" size={14} /> Locked</OpportunityBadge>} />)}
    </OpportunityList>
  );
  const requests = data.requests.length > 0 && (
    <section className="fxp-stack" aria-labelledby="past-requests-title">
      <h2 id="past-requests-title" className="section-title">Your requests</h2>
      <OpportunityList label="Your requests">
        {data.requests.map(request => (
          <OpportunityCard key={request.id} open={false} title={request.title} detail={request.detail}
            badge={<>{request.matched && <OpportunityBadge tone="gold">{MATCHED_TAG}</OpportunityBadge>}<OpportunityBadge tone={request.sent ? "gold" : "muted"}>{request.statusLabel}</OpportunityBadge></>} />
        ))}
      </OpportunityList>
    </section>
  );
  return (
    <div className="ds-opportunities">
      <MarketHeader eyebrow="Opportunities" title="New roles" />
      <Alert tone="info" title={renew.title}>{renew.message} <a className="link" href={renew.href}>{renew.action}</a></Alert>
      {requestsFirst && requests}
      {data.line && <p>{data.line}</p>}
      {roles}
      {!requestsFirst && requests}
    </div>
  );
}
