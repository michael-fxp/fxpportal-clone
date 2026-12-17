import type { Mail } from "./approval-notice";
import { bodyLine, emailButton, emailLogoUrl, emailParagraph, emailRows, renderEmail } from "./email-layout";
import type { EmailRow } from "./email-layout";
import { playerDate } from "./dates";
import { deadlineText } from "./letter-fields";
import { countryName } from "./payment-plan";
import { KIND_LABEL, positionsText } from "./opportunities";
import type { LiveOpportunity } from "./opportunities";
import { OPPORTUNITIES_HREF, REQUESTED_HREF, hoursText } from "./opportunity-responses";

/**
 * Issue #593 (R3.1 spec 6.9): the four opportunity emails. The email is only an alert; the decision happens in the portal (section 7). No email has a decline button, and a club
 * name never appears: the facts are country, league, position and type, taken from a row that holds no club. Pure.
 * Labels, buttons and row names are written as the rest of the portal writes them (the layout sets them in capitals); the spec's words are otherwise kept as given.
 * `replyBy` is the deadline as the player reads it, "18/12/2026, 14:30 your time" (`replyByText`), so "your time" is in it once.
 */
export type OpportunityMailFacts = { country: string; league: string | null; position: string; type: string };
/** The facts of an opportunity row, in words. */
export const mailFacts = (row: Pick<LiveOpportunity, "country" | "division" | "positions" | "kind">): OpportunityMailFacts => ({
  country: countryName(row.country), league: row.division?.trim() || null, position: positionsText(row.positions), type: KIND_LABEL[row.kind],
});

/** "18/12/2026, 14:30 your time": the deadline in the player's own zone, DD/MM/YYYY and 24 hours. */
export const replyByText = (deadlineMs: number, zone: string) => deadlineText(deadlineMs, zone, "player", playerDate);

const firstName = (name: string | null | undefined) => bodyLine(name ?? "").split(" ")[0] ?? "";
const sentence = (first: string, text: string) => (first ? `${first}, ${text}` : `${text.charAt(0).toUpperCase()}${text.slice(1)}`);
const factRows = (facts: OpportunityMailFacts, parts: readonly ("country" | "league" | "position" | "type")[]): EmailRow[] =>
  parts.flatMap((part): EmailRow[] => (part === "league" ? (facts.league ? [["League", facts.league]] : [])
    : part === "country" ? [["Country", facts.country]] : part === "position" ? [["Position", facts.position]] : [["Type", facts.type]]));
const mail = (input: { to: string; subject: string; preheader: string; label: string; headline: string; href: string; button: string; blocks: Parameters<typeof renderEmail>[0]["blocks"] }): Mail => ({
  to: input.to, subject: input.subject, ...renderEmail({ preheader: input.preheader, logoUrl: emailLogoUrl(input.href), label: input.label, headline: input.headline, blocks: [...input.blocks, emailButton(input.href, input.button)] }),
});
const linkTo = (path: string, baseUrl: string) => new URL(path, baseUrl || "http://localhost").href;

/** X-OPPORTUNITY-ALERT, MATCHED: the team matched the opportunity to this player. The button opens their Requested list, where it waits for the answer. */
export function matchedAlertMail(input: { to: string; name: string | null; facts: OpportunityMailFacts; replyBy: string; baseUrl: string }): Mail {
  const headline = sentence(firstName(input.name), "we've matched you to an opportunity.");
  const body = "We only match you to opportunities we've checked fit your level. You decide in your portal.";
  return mail({
    to: input.to, subject: headline, preheader: body, label: "Matched for you", headline, href: linkTo(REQUESTED_HREF, input.baseUrl), button: "View opportunity",
    blocks: [emailRows([...factRows(input.facts, ["country", "league", "position", "type"]), ["Reply by", input.replyBy, true]]), emailParagraph(body)],
  });
}

/** X-OPPORTUNITY-ALERT, OPEN: a board post that fits the player. */
export function openAlertMail(input: { to: string; name: string | null; facts: OpportunityMailFacts; baseUrl: string }): Mail {
  const headline = sentence(firstName(input.name), "a new opportunity is open.");
  const body = "If you're interested, request it in your portal.";
  return mail({
    to: input.to, subject: headline, preheader: body, label: "New opportunity", headline, href: linkTo(OPPORTUNITIES_HREF, input.baseUrl), button: "View opportunity",
    blocks: [emailRows(factRows(input.facts, ["country", "league", "position", "type"])), emailParagraph(body)],
  });
}

/** X-OPPORTUNITY-CLUB-RESPONDED: a club answered the player's request; the player has the reply window to answer. */
export function clubRespondedMail(input: { to: string; name: string | null; facts: OpportunityMailFacts; replyBy: string; baseUrl: string }): Mail {
  const headline = sentence(firstName(input.name), "a club has responded."), { facts } = input;
  const body = `A club in ${facts.country}${facts.league ? `, ${facts.league}` : ""} has responded to your request for the ${facts.position} ${facts.type.toLowerCase()}. Answer in your portal by ${input.replyBy}.`;
  return mail({
    to: input.to, subject: headline, preheader: body, label: "Club response", headline, href: linkTo(REQUESTED_HREF, input.baseUrl), button: "Answer in your portal",
    blocks: [emailParagraph(body), emailRows([...factRows(facts, ["country", "league", "position"]), ["Reply by", input.replyBy, true]])],
  });
}

/** X-OPPORTUNITY-REMINDER: `hoursLeft` before the deadline (6 by default). */
export function reminderMail(input: { to: string; name: string | null; replyBy: string; hoursLeft: number; baseUrl: string }): Mail {
  const left = hoursText(input.hoursLeft), headline = sentence(firstName(input.name), `${left} left to answer the club.`);
  const body = `Open your request and answer before ${input.replyBy}. After that, the request closes.`;
  return mail({
    to: input.to, subject: headline, preheader: body, label: `${left} left`, headline, href: linkTo(REQUESTED_HREF, input.baseUrl), button: "Answer in your portal",
    blocks: [emailParagraph(body)],
  });
}
