import type { PaidHome } from "@/server/paid-home";
import type { PlayerMarket } from "@/server/market";
import type { PlayerOpportunities } from "@/server/opportunity-requests";
import type { MembershipView } from "./membership";

/**
 * Issue #272: the made-up content of the portal preview (an unpaid player sees what the paid portal looks like). Fictional only: no club, contact, player or account from D1 or
 * GHL, no D1 read. Every id starts with `sample-` (never a real row's UUID). On screen each block of it carries the "Sample" tag or sits blurred; the player's own values
 * (name, position, nationality, level, regions, days to the window, matched count, program and price) come from the unpaid Home, never from here.
 * Links point at `href` (the payment step), so nothing here reaches a paid page or API.
 */
export const SAMPLE_ID_PREFIX = "sample-";

export function previewSample(href: string) {
  const home: Pick<PaidHome, "status" | "oneThing" | "result"> = {
    status: { stage: 2, title: "Being presented", meta: "Stage 2 of 5" },
    oneThing: { title: "Add a full match from this season", action: { label: "Add clips", href } },
    result: { id: "sample-result-1", label: "Midfielder, 21", country: "Norway", level: "Semi Pro", outcome: "Trial", month: "October 2026" },
  };
  const market: Omit<PlayerMarket, "unpaidLine"> = {
    title: "Actively being presented",
    timeline: [
      { stage: 1, name: "Profile live", state: "done", date: "3 Nov" },
      { stage: 2, name: "Actively being presented", state: "current", date: "Now" },
      { stage: 3, name: "In discussions", state: "future", date: "" },
      { stage: 4, name: "Offer stage", state: "future", date: "" },
      { stage: 5, name: "Signed", state: "future", date: "" },
    ],
    markets: [
      { id: "sample-market-1", country: "SE", countryName: "Sweden", levelTier: "Semi Pro" },
      { id: "sample-market-2", country: "PT", countryName: "Portugal", levelTier: "Semi Pro" },
      { id: "sample-market-3", country: "AU", countryName: "Australia", levelTier: "Mid-Level Pro" },
    ],
    feedback: [
      { id: "sample-feedback-1", topic: "Video", body: "The coach liked your pressing in the clips and asked for a full match from this season.", action: { label: "Add clips", href }, done: null },
      { id: "sample-feedback-2", topic: "Trial", body: "A second-tier club wants to see you at their January trial week.", action: null, done: null },
    ],
  };
  const opportunity = (id: string, title: string, timing: string, chips: string[], fits: boolean, strong = false) =>
    ({ id: `sample-opportunity-${id}`, title, detail: timing, salary: null, chips, facts: [], fits, strong, levelBlock: null, request: null, matched: false });
  const fits = [
    opportunity("1", "Sweden · Second tier", "Trial · January", ["Age 18 to 24", "Any passport", "Minimum level: Semi Pro"], true, true),
    opportunity("2", "Portugal · Third tier", "Signing · Summer", ["Age 18 to 26", "Any passport", "Minimum level: Semi Pro"], true),
    opportunity("3", "Australia · State league", "Trial · February", ["Age 18 to 25", "Any passport", "Minimum level: Mid-Level Pro"], true),
  ];
  const opportunities: Omit<PlayerOpportunities, "settle"> = {
    fits,
    all: [...fits, opportunity("4", "Japan · Regional league", "Signing · Spring", ["Age 20 to 28", "Non-EU", "Minimum level: Mid-Level Pro"], false)],
    requested: [
      { id: "sample-request-1", title: "Norway · Second tier", detail: "Trial · January", status: "sent_to_club", statusLabel: "Sent to club", stage: "sent_to_club", response: null, opportunityId: "sample-opportunity-5", matched: false },
      { id: "sample-request-2", title: "Denmark · Third tier", detail: "Signing · Summer", status: "requested", statusLabel: "Requested", stage: "requested", response: null, opportunityId: "sample-opportunity-6", matched: false },
    ],
    pause: { paused: false, reason: null, automatic: false, pausedAt: null },
    lock: { locked: false },
  };
  const membership: Pick<MembershipView, "invoices" | "upgrade"> = {
    invoices: [
      { paymentId: "sample-invoice-1", label: "Invoice FXP-SAMPLE-001", date: "Paid on 1 December 2026", href },
      { paymentId: "sample-invoice-2", label: "Invoice FXP-SAMPLE-002", date: "Paid on 1 February 2027", href },
    ],
    upgrade: { price: "To be confirmed", requested: false, requestedOn: null },
  };
  return { home, market, opportunities, membership };
}
export type PreviewSample = ReturnType<typeof previewSample>;
