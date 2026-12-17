import type { Mail } from "./approval-notice";
import { bodyLine, emailButton, emailLogoUrl, emailNote, emailParagraph, emailRows, renderEmail } from "./email-layout";
import type { EmailRow } from "./email-layout";
import { MAX_REVISIONS } from "./video";

/**
 * Issue #337 (PRD "Email redesign (Black Card)", PR C): the player's highlight video emails 21 and 22 and the Two Window upgrade offer, email 23. Pure: the server decides when
 * they go (server/video-mails.ts, server/upgrade-offers.ts). Design wording, except where today's rules differ (PRD section 8):
 * - 22 keeps today's 3 change requests (`MAX_REVISIONS`), not "one full round", and says how many are left on a later pass.
 * - 23 keeps today's request flow: nothing is charged by the email, the player asks for the upgrade in the portal, and the next steps appear in the portal.
 */
export const FOOTAGE_RECEIVED_SUBJECT = "We've got your footage";
export const VIDEO_READY_BUTTON = "Watch your video";
export const UPGRADE_OFFER_BUTTON = "See the upgrade";
/** The player's video step and Membership page (as the in-app notices link them). */
export const videoStepLink = (baseUrl: string) => new URL("/player/home?step=video", baseUrl).href;
export const membershipLink = (baseUrl: string) => new URL("/player/membership", baseUrl).href;

const firstOf = (name: string) => bodyLine(name).split(" ")[0] ?? "";
/** 222 seconds to "3:42"; an hour or more to "1:02:03". */
export function footageLength(seconds: number): string {
  const total = Math.max(0, Math.round(seconds)), hours = Math.floor(total / 3600), minutes = Math.floor((total % 3600) / 60), rest = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

/**
 * Design 21, footage received: after the player's footage submission (one per submission, at most one a day). `clips`: how many clips were sent; `totalSeconds` only when the
 * portal has every clip's length (else the row is left out); `sentOn`: "27/11/2026".
 */
export function footageReceivedMail(input: { to: string; firstName: string; clips: number; totalSeconds?: number | null; sentOn: string; baseUrl: string }): Mail {
  const link = videoStepLink(input.baseUrl), name = firstOf(input.firstName);
  const rows: EmailRow[] = [["Clips", String(input.clips)], ...(input.totalSeconds ? [["Total footage", footageLength(input.totalSeconds)] as EmailRow] : []), ["Sent", input.sentOn]];
  return { to: input.to, subject: FOOTAGE_RECEIVED_SUBJECT, ...renderEmail({
    preheader: "Your clips are with the team.", logoUrl: emailLogoUrl(link), label: "Your highlight video", headline: "We've got your footage.",
    blocks: [emailParagraph(`Thanks${name ? ` ${name}` : ""}. Our team checks your clips first, then your editor starts. If anything is missing, we'll tell you in your portal.`), emailRows(rows)],
  }) };
}

/** Email 22's line on change requests: today's 3 (`MAX_REVISIONS`), and how many are left on a later pass. */
export function changesLine(revisionsLeft: number): string {
  const left = Math.max(0, Math.min(MAX_REVISIONS, revisionsLeft));
  if (left === MAX_REVISIONS) return `Watch it in your portal, then approve it or ask for changes. You can ask for changes up to ${MAX_REVISIONS} times, so list everything you want changed each time.`;
  if (left === 0) return `Watch it in your portal, then approve it. You've used all ${MAX_REVISIONS} change requests. If something on it is factually wrong, like your name, club or shirt number, message us in your portal and we'll fix it.`;
  return `Watch it in your portal, then approve it or ask for changes. You have ${left} of ${MAX_REVISIONS} change requests left, so list everything you want changed in one go.`;
}

/** Design 22, highlight video ready: the admin's final check passed the video to the player (Player review). */
export const VIDEO_READY_CLUBS_LINE = "Once your CV and video are both approved, we start presenting you to clubs.";
/** Issue #598 (R3.1 spec 4.7): the line for a player whose plan is not fully paid (all three variants of email 22). */
export const VIDEO_READY_CLUBS_LINE_UNPAID = "Once your CV and video are both approved and your program is fully paid, we start presenting you to clubs.";
export function videoReadyMail(input: { to: string; firstName: string; revisionsLeft: number; baseUrl: string; notFullyPaid?: boolean }): Mail {
  const link = videoStepLink(input.baseUrl), name = firstOf(input.firstName);
  return { to: input.to, subject: name ? `${name}, your highlight video is ready` : "Your highlight video is ready", ...renderEmail({
    preheader: "Watch it and approve it in your portal.", logoUrl: emailLogoUrl(link), label: "Your highlight video", headline: name ? `${name}, your highlight video is ready.` : "Your highlight video is ready.",
    blocks: [emailParagraph(changesLine(input.revisionsLeft)), emailParagraph(input.notFullyPaid ? VIDEO_READY_CLUBS_LINE_UNPAID : VIDEO_READY_CLUBS_LINE), emailButton(link, VIDEO_READY_BUTTON)],
  }) };
}

/** Email 23's line on what the button does: today's request flow (issue #233), nothing is charged by the email. */
export const UPGRADE_OFFER_REQUEST_LINE = "Nothing is charged now. Ask for the upgrade on your Membership page and your next steps appear in your portal.";
/**
 * Design 23, Two Window upgrade offer: the first time a One Window player's video reaches Player review. `price`: today's upgrade price ("€900.00"); `endsOn`: the close date
 * ("30/11/2026", 3 days after the offer opened).
 */
export function upgradeOfferMail(input: { to: string; firstName: string; price: string; endsOn: string; baseUrl: string }): Mail {
  const link = membershipLink(input.baseUrl), name = firstOf(input.firstName);
  return { to: input.to, subject: name ? `${name}, add a second window` : "Add a second window", ...renderEmail({
    preheader: "Upgrade to Two Window for the next 3 days.", logoUrl: emailLogoUrl(link), label: "Window 2", headline: name ? `${name}, add a second window.` : "Add a second window.",
    blocks: [
      emailParagraph("Your highlight video is done, so now is the time to plan beyond Window 1. Upgrade to Two Window and we work Window 2 with you as well, building on what you do in Window 1."),
      emailParagraph(`This offer is open for 3 days only, until ${input.endsOn}.`),
      emailButton(link, UPGRADE_OFFER_BUTTON),
      emailRows([["Your program", "One Window"], ["Upgrade to", "Two Window"], ["Upgrade price", input.price, true], ["Offer ends", input.endsOn]]),
      emailNote(UPGRADE_OFFER_REQUEST_LINE),
    ],
  }) };
}
