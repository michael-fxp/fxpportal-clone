import { z } from "zod";
import { LEVEL_TIERS } from "./levels";
import { KIND_LABEL, MINIMUM_LEVEL_HELP, MINIMUM_LEVEL_LABEL, OPPORTUNITY_POSITIONS_MAX, PASSPORT_CHIP, positionsText } from "./opportunities";
import { countryName } from "./payment-plan";
import type { OpportunityKind, PassportRequirement } from "./opportunities";
import { positionCode, positionName } from "./player-detail";

/**
 * Issue #268, slice C: an opportunity a placement partner sends from /partner/opportunities (migration 0082 `partner_opportunities`). Pure: shared by the partner page,
 * the admin "From partners" list, the APIs and the tests. A submission holds the club's name (`team`) and the offer, which an Opportunities log row never does:
 * publishing copies only the log's own fields into a new row, so neither reaches a player.
 */
export const PARTNER_TEAM_MAX = 80;
export const PARTNER_OFFER_MAX = 200;
export const PARTNER_NOTES_MAX = 1000;
export const PARTNER_DECLINE_MAX = 500;
/** The most submissions one partner may send in 24 hours; more gives 429. */
export const PARTNER_SUBMISSIONS_PER_DAY = 20;

export const PARTNER_OPPORTUNITY_STATUSES = ["submitted", "published", "declined"] as const;
export type PartnerOpportunityStatus = typeof PARTNER_OPPORTUNITY_STATUSES[number];
/** The partner's words for each status (the tone never carries meaning alone). */
export const PARTNER_STATUS_LABEL: Record<PartnerOpportunityStatus, string> = { submitted: "Under review", published: "Published", declined: "Declined" };
/** The badge tone of each status. */
export const PARTNER_STATUS_TONE: Record<PartnerOpportunityStatus, "warning" | "success" | "danger"> = { submitted: "warning", published: "success", declined: "danger" };
/** The staff words for each status on the "From partners" list. */
export const STAFF_STATUS_LABEL: Record<PartnerOpportunityStatus, string> = { submitted: "New", published: "Published", declined: "Declined" };

const optional = (max: number, what: string) => z.string().trim().max(max, `Keep the ${what} to ${max} characters.`).nullish().transform(value => value || null);

/** The partner form's body. `allowed` is the partner's countries: an empty list allows any country (owner decision 4). The same lists as the Opportunities log. */
export function partnerOpportunitySchema(allowed: readonly string[]) {
  const countries = new Set(allowed.map(country => country.toUpperCase()));
  return z.strictObject({
    country: z.string().trim().regex(/^[A-Za-z]{2}$/, "Choose the country.").transform(value => value.toUpperCase())
      .refine(value => !countries.size || countries.has(value), "Choose one of your countries."),
    team: z.string({ message: "Enter the team." }).trim().min(1, "Enter the team.").max(PARTNER_TEAM_MAX, `Keep the team to ${PARTNER_TEAM_MAX} characters.`),
    positions: z.array(z.string().refine(value => positionCode(value) === value, "Choose the position."), { message: "Choose at least one position." })
      .min(1, "Choose at least one position.").max(OPPORTUNITY_POSITIONS_MAX, `Choose at most ${OPPORTUNITY_POSITIONS_MAX} positions.`).transform(values => [...new Set(values)]),
    passport: z.enum(["any", "eu", "non_eu"], { message: "Choose the passport requirement." }),
    kind: z.enum(["trial", "signing"], { message: "Choose trial or direct signing." }),
    levelTier: z.enum(LEVEL_TIERS, { message: "Choose the minimum level." }),
    offer: optional(PARTNER_OFFER_MAX, "offer"),
    notes: optional(PARTNER_NOTES_MAX, "notes"),
  });
}
export type PartnerOpportunityInput = z.infer<ReturnType<typeof partnerOpportunitySchema>>;

/** The decline body: the reason the partner sees (required, so the partner always learns why). */
export const declineSchema = z.strictObject({
  reason: z.string({ message: "Enter the reason the partner will see." }).trim().min(1, "Enter the reason the partner will see.")
    .max(PARTNER_DECLINE_MAX, `Keep the reason to ${PARTNER_DECLINE_MAX} characters.`),
});

/** One submission as its partner sees it: what they sent, its status and the decline reason. No staff name and no Opportunities log id. */
export type PartnerSubmission = {
  id: string; createdAt: string; country: string; team: string; positions: string[]; passport: PassportRequirement; kind: OpportunityKind; levelTier: string;
  offer: string | null; notes: string | null; status: PartnerOpportunityStatus; declineReason: string | null;
};
export const PARTNER_SUBMISSION_FIELDS = ["id", "createdAt", "country", "team", "positions", "passport", "kind", "levelTier", "offer", "notes", "status", "declineReason"] as const satisfies readonly (keyof PartnerSubmission)[];

/** One submission on the admin "From partners" list: the partner's own name, plus who decided and the published row. */
export type StaffPartnerSubmission = PartnerSubmission & { partnerName: string; decidedAt: string | null; opportunityId: string | null };

/** "Portugal · Winger or striker · Trial · Semi pro · EU only": one submission's facts in one line. */
export const submissionFacts = (row: Pick<PartnerSubmission, "country" | "positions" | "kind" | "levelTier" | "passport">) =>
  [countryName(row.country), positionsText(row.positions), KIND_LABEL[row.kind], row.levelTier, PASSPORT_CHIP[row.passport]].filter(Boolean).join(" · ");

/** Issue #473: the positions of a submission by name, "Striker, Left Winger". */
export const submissionPositions = (positions: readonly string[]) => positions.map(positionName).join(", ");
/** Issue #473: what the Opportunities search matches: team, country, positions, type, tier, passport, status and decline reason. */
export const submissionSearchText = (row: Pick<PartnerSubmission, "team" | "country" | "positions" | "kind" | "levelTier" | "passport" | "status" | "declineReason">) =>
  [row.team, countryName(row.country), submissionPositions(row.positions), row.positions.join(" "), KIND_LABEL[row.kind], row.levelTier, PASSPORT_CHIP[row.passport],
    PARTNER_STATUS_LABEL[row.status], row.declineReason ?? ""].filter(Boolean).join(" ");
/** Issue #473: the tone of a passport chip: EU only blue, Non EU ok amber, Any passport neutral. */
export const PARTNER_PASSPORT_TONE: Record<PassportRequirement, "info" | "warning" | "neutral"> = { eu: "info", non_eu: "warning", any: "neutral" };

/** The partner's form words. */
export const PARTNER_OPPORTUNITY_COPY = {
  title: "Opportunities",
  intro: "Send us an opportunity at a club you work with. The FUTXPERFORM team reviews it and publishes it to matching players, or tells you why not.",
  formTitle: "New opportunity",
  country: "Country",
  countryAny: "Choose a country",
  countryHelpLimited: "Your countries, as set by FUTXPERFORM.",
  team: "Team",
  teamHelp: "The club or team. Only the FUTXPERFORM team sees it; players never do.",
  positions: `Positions (up to ${OPPORTUNITY_POSITIONS_MAX})`,
  passport: "Passport requirement",
  kind: "Trial or signing",
  levelTier: MINIMUM_LEVEL_LABEL,
  levelTierHelp: MINIMUM_LEVEL_HELP,
  offer: "Offer",
  offerHelp: `The salary or what the club offers. Only the FUTXPERFORM team sees it. Up to ${PARTNER_OFFER_MAX} characters.`,
  notes: "Notes",
  notesHelp: `Anything else the team should know. Up to ${PARTNER_NOTES_MAX} characters.`,
  send: "Send",
  sending: "Sending…",
  sent: "Sent. The FUTXPERFORM team will review it.",
  mineTitle: "Your submissions",
  none: "You have not sent an opportunity yet.",
  reason: "Reason",
  back: "Home",
  // Issue #473: the table, its search and the New opportunity modal.
  search: "Search opportunities",
  noMatch: "No opportunities match your search.",
  tableLabel: "Submitted opportunities",
  staffOnly: "Staff only",
  positionsPicked: (count: number) => `${count} / ${OPPORTUNITY_POSITIONS_MAX} selected`,
  cancel: "Cancel",
  columns: { team: "Team", country: "Country", positions: "Positions", typeTier: "Type & Tier", passport: "Passport", submitted: "Submitted", status: "Status" },
} as const;
export const PARTNER_OPPORTUNITIES_PATH = "/partner/opportunities";
/** Where the staff notice and the activity log entry link: the Opportunities log's "From partners" list. */
export const FROM_PARTNERS_HREF = "/opportunities#from-partners";
