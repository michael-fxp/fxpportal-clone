/**
 * Issue #337: every email the portal sends, with sample data, once per variant. `scripts/mail-preview.ts` writes them as HTML files and `tests/mail-text-parity.test.ts` checks each
 * one (plain-text parity, no WhatsApp link, the support line). Pure: no env file, no database, no network; http://localhost:3000 links only. `design` is the email number in
 * docs/references/FXP Emails Black Card Preview (1).html, or null for an email the design does not show (Black Card look, today's words).
 */
import { ADMIN_FLAG_KINDS } from "../src/lib/admin-flags";
import { approvalMail } from "../src/lib/approval-notice";
import type { Mail } from "../src/lib/approval-notice";
import { cvApprovedMail, cvFailedMail, cvReadyMail } from "../src/lib/cv-mail";
import { footageReceivedMail, upgradeOfferMail, videoReadyMail } from "../src/lib/video-mail";
import { emailButton, emailLayout, emailParagraph, emailRows } from "../src/lib/email-layout";
import { onboardReminderMail } from "../src/lib/onboard-by";
import { withDefaults } from "../src/lib/onboarding";
import { PARTNER_INVITE_INTRO, PARTNER_INVITE_PREHEADER, PARTNER_INVITE_SUBJECT } from "../src/lib/partner-portal";
import { paymentLinkMail } from "../src/lib/payment-link";
import { deadlineText, zoneCity } from "../src/lib/letter-fields";
import { playerDate } from "../src/lib/dates";
import {
  SETUP_INVITE_INTRO, cardDeclinedMail, cardLinkMail, cardReturnedMail, invoiceMail, letterMail, packageUpgradedMail, payerReminderMail,
  proofRejectedMail, reviewerAlertMail, secondPaymentOverdueMail, staffFlagMail, welcomePackMail, youreInMail, offerEndedMail, offerReopenedMail, smallBalanceMail, fullyPaidMail, updatedLetterMail,
} from "../src/lib/payment-flow-mail";
import { parentInviteMail, playerInviteMail } from "../src/lib/player-invite-mail";
import { staffAuthMail } from "../src/lib/staff-auth-mail";
import { checkinMail } from "../src/server/checkins";
import { unreadMessageMail } from "../src/server/messages";
import { supportNudgeMail } from "../src/server/support-messaging";
import { guardianGroupMail } from "../src/server/group-messages";
import { launchActiveMail, launchCodeMail, useLaunchMail } from "../src/lib/launch-mail";
import { clubRespondedMail, matchedAlertMail, openAlertMail, reminderMail } from "../src/lib/opportunity-mail";

export const BASE = "http://localhost:3000";
/** The recipients of the player, parent and payer samples: neutral addresses in the repo; `MAIL_PREVIEW_TO_PLAYER`, `MAIL_PREVIEW_TO_PARENT` and `MAIL_PREVIEW_TO_PAYER` show other addresses in a preview without committing them. */
export const PLAYER = process.env.MAIL_PREVIEW_TO_PLAYER?.trim() || "player@example.test", PARENT = process.env.MAIL_PREVIEW_TO_PARENT?.trim() || "parent@example.test", PAYER = process.env.MAIL_PREVIEW_TO_PAYER?.trim() || "payer@example.test";
/** The club names a sample opportunity could involve; the opportunity emails never show a club (spec 6.9), and the preview manifest lists them so a checker can prove it. */
export const SAMPLE_CLUB_NAMES = ["Hammarby IF", "IF Brommapojkarna", "Orgryte IS"];
const token = "0123456789abcdef".repeat(4);
const pay = `${BASE}/pay/${token}`, invite = `${BASE}/accept-invite?token=${token}`, pdf = `${BASE}/api/welcome-pdf/sample.pdf`, review = `${BASE}/approvals/11111111-2222-3333-4444-555555555555`;
const answers = withDefaults({ firstName: "Christian", lastName: "Pecson", program: "Two Window", currency: "EUR", totalPrice: "2500", amountPaid: "2300" });
const notice = { submissionId: "11111111-2222-3333-4444-555555555555", answers, closer: "Casey", resubmitted: false, baseUrl: BASE };
const letter = {
  playerName: "Christian Pecson", firstName: "Christian", package: "two_window", windows: "Mid 2027 (Jun to Sep) and window 2", offerExpiresOn: "2026-11-30", deadlineOn: "2026-11-30", reference: "FXP-TRGYT4",
  paymentOption: "full", btPriceMinor: 250000, standardPriceMinor: 263000, savingMinor: 13000, splitFirstMinor: null, splitSecondMinor: null, splitDueDate: null, firstFundsOn: null, baseUrl: BASE,
};
const reminder = { playerName: "Christian Pecson", amount: "€2,500.00", date: "2026-11-30", baseUrl: BASE, reference: "FXP-TRGYT4", program: "Two Window" };
// Issue #337, PR D: email 27, the plan changed before payment (design 27: Two Window, a split of €1,600 now and €1,000 later, the place held until 30/11/2026).
const updated = { playerName: "Christian Pecson", program: "Two Window", payment: "Split, €1,600.00 now and €1,000.00 later", investment: "€2,600.00", heldUntilOn: "2026-11-30", baseUrl: BASE };
// Issue #593: the opportunity in the opportunity emails (country, league, position, type).
const opportunityFacts = { country: "Sweden", league: "Division 2", position: "Striker", type: "Trial" };
const invoiceFile = { filename: "FXP-invoice-INV-000123.pdf", content: "" };

/** `off`: the template is kept but the portal never sends it (13 card link request, retired by spec 4.5); the preview lists it as switched off. */
export type MailSample = { file: string; design: string | null; to: "player" | "payer" | "parent" | "partner" | "staff"; mail: Omit<Mail, "to"> & { to?: string }; off?: true };

export const MAIL_SAMPLES: MailSample[] = [
  { file: "01-acceptance-letter.html", design: "01", to: "player", mail: letterMail({ ...letter, to: PLAYER, copy: false, setPasswordUrl: invite }) },
  { file: "02-acceptance-letter-split.html", design: "02", to: "player", mail: letterMail({ ...letter, paymentOption: "split", splitFirstMinor: 160000, splitSecondMinor: 100000, splitDueDate: "2026-12-28", to: PLAYER, copy: false, setPasswordUrl: invite }) },
  { file: "02-acceptance-letter-custom.html", design: "02", to: "player", mail: letterMail({ ...letter, paymentOption: "custom", schedule: [{ amountMinor: 100000, dueOn: "2026-11-30" }, { amountMinor: 80000, dueOn: "2026-12-30" }, { amountMinor: 70000, dueOn: "2027-01-30" }], to: PLAYER, copy: false, setPasswordUrl: invite }) },
  { file: "03-acceptance-letter-active.html", design: "03", to: "player", mail: letterMail({ ...letter, to: PLAYER, copy: false }) },
  { file: "04-acceptance-letter-parent.html", design: "04", to: "parent", mail: letterMail({ ...letter, to: PARENT, copy: false, parent: true, setPasswordUrl: invite, city: zoneCity("Europe/Lisbon") }) },
  { file: "05-acceptance-letter-payer.html", design: "05", to: "payer", mail: letterMail({ ...letter, to: PAYER, copy: true }) },
  { file: "06-player-invite.html", design: "06", to: "player", mail: playerInviteMail({ to: PLAYER, firstName: "Christian", link: invite }) },
  { file: "07-player-invite-guide.html", design: "07", to: "player", mail: playerInviteMail({ to: PLAYER, firstName: "Christian", link: invite, welcomePdfUrl: pdf }) },
  { file: "08-set-password.html", design: "08", to: "player", mail: playerInviteMail({ to: PLAYER, firstName: "Christian", link: invite, newFlow: true, intro: SETUP_INVITE_INTRO }) },
  { file: "09-payment-link.html", design: "09", to: "payer", mail: paymentLinkMail({ to: PAYER, firstName: "Christian", link: pay, playerName: "Christian Pecson", amount: "€2,500.00", reference: "FXP-TRGYT4", life: { heldUntil: "30/11/2026", city: zoneCity("Europe/Lisbon") } }) },
  { file: "10-reminder-payer.html", design: "10", to: "payer", mail: payerReminderMail({ ...reminder, to: PAYER, kind: "3d", payer: true }) },
  { file: "10-reminder-player.html", design: "10", to: "player", mail: payerReminderMail({ ...reminder, to: PLAYER, kind: "1d", payer: false }) },
  { file: "11-proof-rejected.html", design: "11", to: "player", mail: proofRejectedMail({ to: PLAYER, playerName: "Christian Pecson", reason: "The amount on the proof does not match your payment.", baseUrl: BASE }) },
  { file: "12-invoice.html", design: "12", to: "player", mail: invoiceMail({ to: PLAYER, name: "Christian Pecson", invoiceNumber: "INV-000123", amount: "€2,500.00", baseUrl: BASE, attachment: invoiceFile }) },
  { file: "13-card-link-request.html", design: "13", to: "player", mail: cardLinkMail({ to: PLAYER, playerName: "Christian Pecson", price: "€2,500.00", invoiceUrl: "https://shop.example/invoice", baseUrl: BASE, requested: true, covers: "program", program: "Two Window" }), off: true },
  { file: "13-card-link-issued.html", design: "13", to: "player", mail: cardLinkMail({ to: PLAYER, playerName: "Christian Pecson", price: "€2,500.00", invoiceUrl: "https://shop.example/invoice", baseUrl: BASE, requested: false, covers: "program", program: "Two Window" }) },
  { file: "14-card-declined.html", design: "14", to: "player", mail: cardDeclinedMail({ to: PLAYER, playerName: "Christian Pecson", reason: "country_unavailable", baseUrl: BASE }) },
  { file: "15-card-returned.html", design: "15", to: "player", mail: cardReturnedMail({ to: PLAYER, playerName: "Christian Pecson", baseUrl: BASE }) },
  { file: "16-youre-in.html", design: "16", to: "player", mail: youreInMail({ to: PLAYER, playerName: "Christian Pecson", copy: false, baseUrl: BASE, packAttached: true, program: "Two Window", reference: "FXP-TRGYT4" }) },
  { file: "17-youre-in-parent.html", design: "17", to: "parent", mail: youreInMail({ to: PARENT, playerName: "Christian Pecson", copy: false, parent: true, packAttached: true, baseUrl: BASE, program: "Two Window" }) },
  { file: "18-youre-in-payer.html", design: "18", to: "payer", mail: youreInMail({ to: PAYER, playerName: "Christian Pecson", copy: true, baseUrl: BASE, program: "Two Window", reference: "FXP-TRGYT4" }) },
  { file: "19-cv-ready.html", design: "19", to: "player", mail: cvReadyMail({ to: PLAYER, firstName: "Christian", baseUrl: BASE }) },
  { file: "20-cv-approved.html", design: "20", to: "player", mail: cvApprovedMail({ to: PLAYER, baseUrl: BASE }) },
  // Issue #598 (R3.1 spec 4.7): a player whose plan is not fully paid gets the "fully paid" line.
  { file: "20-cv-approved-split.html", design: "20", to: "player", mail: cvApprovedMail({ to: PLAYER, baseUrl: BASE, notFullyPaid: true }) },
  { file: "21-footage-received.html", design: "21", to: "player", mail: footageReceivedMail({ to: PLAYER, firstName: "Christian", clips: 8, totalSeconds: 220, sentOn: "27/11/2026", baseUrl: BASE }) },
  { file: "21-footage-received-no-length.html", design: "21", to: "player", mail: footageReceivedMail({ to: PLAYER, firstName: "Christian", clips: 3, totalSeconds: null, sentOn: "27/11/2026", baseUrl: BASE }) },
  { file: "22-video-ready.html", design: "22", to: "player", mail: videoReadyMail({ to: PLAYER, firstName: "Christian", revisionsLeft: 3, baseUrl: BASE }) },
  { file: "22-video-ready-revised.html", design: "22", to: "player", mail: videoReadyMail({ to: PLAYER, firstName: "Christian", revisionsLeft: 2, baseUrl: BASE }) },
  { file: "22-video-ready-last.html", design: "22", to: "player", mail: videoReadyMail({ to: PLAYER, firstName: "Christian", revisionsLeft: 0, baseUrl: BASE }) },
  { file: "22-video-ready-split.html", design: "22", to: "player", mail: videoReadyMail({ to: PLAYER, firstName: "Christian", revisionsLeft: 3, baseUrl: BASE, notFullyPaid: true }) },
  { file: "22-video-ready-revised-split.html", design: "22", to: "player", mail: videoReadyMail({ to: PLAYER, firstName: "Christian", revisionsLeft: 2, baseUrl: BASE, notFullyPaid: true }) },
  { file: "22-video-ready-last-split.html", design: "22", to: "player", mail: videoReadyMail({ to: PLAYER, firstName: "Christian", revisionsLeft: 0, baseUrl: BASE, notFullyPaid: true }) },
  { file: "23-upgrade-offer.html", design: "23", to: "player", mail: upgradeOfferMail({ to: PLAYER, firstName: "Christian", price: "€900.00", endsOn: "30/11/2026", baseUrl: BASE }) },
  { file: "24-offer-ends-soon-player.html", design: "24", to: "player", mail: payerReminderMail({ ...reminder, to: PLAYER, kind: "expiry", payer: false, today: "2026-11-29", deadline: "30/11/2026" }) },
  { file: "24-offer-ends-soon-payer.html", design: "24", to: "payer", mail: payerReminderMail({ ...reminder, to: PAYER, kind: "expiry", payer: true, today: "2026-11-30" }) },
  { file: "24-offer-ends-soon-parent.html", design: "24", to: "parent", mail: payerReminderMail({ ...reminder, to: PARENT, kind: "expiry", payer: true, today: "2026-11-29", deadline: "30/11/2026" }) },
  // Issue #337, PR B: emails 25, 26, 28 and 30.
  { file: "25-offer-ended.html", design: "25", to: "player", mail: offerEndedMail({ to: PLAYER, playerName: "Christian Pecson", copy: false, endedOn: "30/11/2026", canReopen: true, city: "Lisbon", baseUrl: BASE }) },
  { file: "25-offer-ended-no-reopen.html", design: "25", to: "player", mail: offerEndedMail({ to: PLAYER, playerName: "Christian Pecson", copy: false, endedOn: "02/12/2026", canReopen: false, city: "Lisbon", baseUrl: BASE }) },
  { file: "25-offer-ended-payer.html", design: "25", to: "payer", mail: offerEndedMail({ to: PAYER, playerName: "Christian Pecson", copy: true, endedOn: "30/11/2026", canReopen: true, city: "Lisbon", baseUrl: BASE }) },
  { file: "25-offer-ended-payer-no-reopen.html", design: "25", to: "payer", mail: offerEndedMail({ to: PAYER, playerName: "Christian Pecson", copy: true, endedOn: "02/12/2026", canReopen: false, city: "Lisbon", baseUrl: BASE }) },
  { file: "26-offer-reopened.html", design: "26", to: "player", mail: offerReopenedMail({ to: PLAYER, playerName: "Christian Pecson", copy: false, deadline: "02/12/2026, 23:59 your time", deadlineOn: "2026-12-02", amount: "€2,500.00", reference: "FXP-TRGYT4", baseUrl: BASE }) },
  { file: "26-offer-reopened-parent.html", design: "26", to: "parent", mail: offerReopenedMail({ to: PARENT, playerName: "Christian Pecson", copy: true, deadline: deadlineText(Date.parse("2026-12-02T23:59:00Z"), "Europe/Lisbon", "copy", playerDate, "Christian"), deadlineOn: "2026-12-02", amount: "€2,500.00", reference: "FXP-TRGYT4", baseUrl: BASE }) },
  { file: "27-updated-letter.html", design: "27", to: "player", mail: updatedLetterMail({ ...updated, to: PLAYER, copy: false }) },
  { file: "27-updated-letter-payer.html", design: "27", to: "payer", mail: updatedLetterMail({ ...updated, to: PAYER, copy: true }) },
  { file: "27-updated-letter-parent.html", design: "27", to: "parent", mail: updatedLetterMail({ ...updated, to: PARENT, copy: true }) },
  // Issue #449 (R2 §5.2): an approved change from paying in full (€2,500.00) to a split (€2,600.00 in 2 payments) shows the old total next to the new one.
  { file: "27-updated-letter-full-to-split.html", design: "27", to: "player", mail: updatedLetterMail({ ...updated, investment: "€2,600.00", to: PLAYER, copy: false, totals: { before: "€2,500.00 in full", now: "€2,600.00 in 2 payments" } }) },
  { file: "28-small-balance.html", design: "28", to: "player", mail: smallBalanceMail({ to: PLAYER, playerName: "Christian Pecson", payer: false, due: "€2,500.00", received: "€2,470.00", balance: "€30.00", reference: "FXP-TRGYT4", converted: true, later: false, baseUrl: BASE }) },
  { file: "28-small-balance-later-payer.html", design: "28", to: "payer", mail: smallBalanceMail({ to: PAYER, playerName: "Christian Pecson", payer: true, due: "€1,000.00", received: "€950.00", balance: "€50.00", reference: "FXP-TRGYT4", converted: false, later: true, baseUrl: BASE }) },
  { file: "30-fully-paid.html", design: "30", to: "player", mail: fullyPaidMail({ to: PLAYER, playerName: "Christian Pecson", payer: false, final: false, paid: "€2,600.00", program: "Two Window", reference: "FXP-TRGYT4", baseUrl: BASE }) },
  { file: "30-fully-paid-custom-final.html", design: "30", to: "player", mail: fullyPaidMail({ to: PLAYER, playerName: "Christian Pecson", payer: false, final: true, paid: "€2,500.00", program: "Two Window", reference: "FXP-TRGYT4", baseUrl: BASE }) },
  { file: "30-fully-paid-payer.html", design: "30", to: "payer", mail: fullyPaidMail({ to: PAYER, playerName: "Christian Pecson", payer: true, final: false, paid: "€2,600.00", program: "Two Window", reference: "FXP-TRGYT4", baseUrl: BASE }) },
  { file: "29-second-payment-7d.html", design: "29", to: "player", mail: payerReminderMail({ ...reminder, to: PLAYER, kind: "second_7d", payer: false, amount: "€1,000.00", date: "2026-12-28", today: "2026-12-21" }) },
  { file: "29-second-payment-1d-payer.html", design: "29", to: "payer", mail: payerReminderMail({ ...reminder, to: PAYER, kind: "second_1d", payer: true, amount: "€1,000.00", date: "2026-12-28", today: "2026-12-27" }) },
  { file: "31-approval-new.html", design: "31", to: "staff", mail: approvalMail(notice) },
  { file: "32-approval-corrected.html", design: "32", to: "staff", mail: approvalMail({ ...notice, resubmitted: true }) },
  { file: "33-staff-invite.html", design: "33", to: "staff", mail: staffAuthMail({ kind: "invite", link: `${BASE}/accept-invite?token=${token}` }) },
  { file: "34-staff-reset.html", design: "34", to: "staff", mail: staffAuthMail({ kind: "reset", link: `${BASE}/reset-password?token=${token}` }) },
  // Not in the design: the Black Card look, today's words.
  { file: "x-parent-set-password.html", design: null, to: "parent", mail: parentInviteMail({ to: PARENT, parentName: "Pat Pecson", playerName: "Christian Pecson", link: invite, packAttached: true }) },
  { file: "x-partner-invite.html", design: null, to: "partner", mail: playerInviteMail({ to: "partner@example.test", firstName: "Sam", link: invite, intro: PARTNER_INVITE_INTRO, subject: PARTNER_INVITE_SUBJECT, preheader: PARTNER_INVITE_PREHEADER }) },
  { file: "x-package-upgraded.html", design: null, to: "player", mail: packageUpgradedMail({ to: PLAYER, playerName: "Christian Pecson", program: "Two Window", windows: "Mid 2027 (Jun to Sep) and window 2", price: "€2,500.00", full: true, heldUntilOn: "2026-11-30", baseUrl: BASE }) },
  // Issue #602 (R3.1 spec 6.3): the two stand-alone Welcome Pack emails stay as templates but are switched off; the pack goes attached to 16, 17 and the parent set-password email.
  { file: "x-welcome-pack.html", design: null, to: "player", mail: welcomePackMail({ to: PLAYER, playerName: "Christian Pecson", parent: false, baseUrl: BASE }), off: true },
  { file: "x-welcome-pack-parent.html", design: null, to: "parent", mail: welcomePackMail({ to: PARENT, playerName: "Christian Pecson", parent: true, baseUrl: BASE }), off: true },
  { file: "x-cv-failed.html", design: null, to: "player", mail: cvFailedMail({ to: PLAYER, firstName: "Christian", baseUrl: BASE }) },
  { file: "x-onboard-reminder.html", design: null, to: "player", mail: onboardReminderMail({ to: PLAYER, playerName: "Christian Pecson", days: 2, onboardBy: "2026-12-02", baseUrl: BASE }) },
  { file: "x-onboard-reminder-split.html", design: null, to: "player", mail: onboardReminderMail({ to: PLAYER, playerName: "Christian Pecson", days: 2, onboardBy: "2026-12-02", baseUrl: BASE, notFullyPaid: true }) },
  // Issue #599 (R3.1 spec 8.2): second payment overdue, to the player and to the payer (the day after the due date; requests are paused).
  { file: "8-2-second-payment-overdue.html", design: null, to: "player", mail: secondPaymentOverdueMail({ to: PLAYER, playerName: "Christian Pecson", payer: false, amount: "€1,000.00", dueOn: "2026-12-28", reference: "FXP-TRGYT4", baseUrl: BASE }) },
  { file: "8-2-second-payment-overdue-payer.html", design: null, to: "payer", mail: secondPaymentOverdueMail({ to: PAYER, playerName: "Christian Pecson", payer: true, amount: "€1,000.00", dueOn: "2026-12-28", reference: "FXP-TRGYT4", baseUrl: BASE }) },
  // Issue #603 (R3.1 spec 8.1): offer ended, to the linked parent, sent with 25. Two versions: a reopen is allowed (parent page button), or it is not (no button).
  { file: "8-1-offer-ended-parent.html", design: null, to: "parent", mail: offerEndedMail({ to: PARENT, playerName: "Christian Pecson", copy: true, parent: true, endedOn: "30/11/2026", canReopen: true, city: "Lisbon", baseUrl: BASE }) },
  { file: "8-1-offer-ended-parent-no-reopen.html", design: null, to: "parent", mail: offerEndedMail({ to: PARENT, playerName: "Christian Pecson", copy: true, parent: true, endedOn: "02/12/2026", canReopen: false, city: "Lisbon", baseUrl: BASE }) },
  { file: "x-checkin-due.html", design: null, to: "player", mail: checkinMail({ to: PLAYER, name: "Christian Pecson", kind: "due", baseUrl: BASE }) },
  { file: "x-checkin-missed.html", design: null, to: "player", mail: checkinMail({ to: PLAYER, name: "Christian Pecson", kind: "missed", baseUrl: BASE }) },
  { file: "x-checkin-final.html", design: null, to: "player", mail: checkinMail({ to: PLAYER, name: "Christian Pecson", kind: "final", baseUrl: BASE }) },
  // Issue #597 (R3 4.6): the same email with the guarantee line, which shows only while the `checkin_guarantee_line` setting is on (off by default).
  { file: "x-checkin-final-guarantee.html", design: null, to: "player", mail: checkinMail({ to: PLAYER, name: "Christian Pecson", kind: "final", baseUrl: BASE, guaranteeLine: true }) },
  // Issue #593 (R3.1 spec 6.9): the four opportunity emails. Country, league, position and type only: never a club name. Reply by is in the player's own time, DD/MM/YYYY on a 24-hour clock.
  { file: "x-opportunity-alert-matched.html", design: null, to: "player", mail: matchedAlertMail({ to: PLAYER, name: "Christian Pecson", facts: opportunityFacts, replyBy: "18/12/2026, 14:30 your time", baseUrl: BASE }) },
  { file: "x-opportunity-alert-open.html", design: null, to: "player", mail: openAlertMail({ to: PLAYER, name: "Christian Pecson", facts: opportunityFacts, baseUrl: BASE }) },
  { file: "x-opportunity-club-responded.html", design: null, to: "player", mail: clubRespondedMail({ to: PLAYER, name: "Christian Pecson", facts: opportunityFacts, replyBy: "18/12/2026, 14:30 your time", baseUrl: BASE }) },
  { file: "x-opportunity-reminder.html", design: null, to: "player", mail: reminderMail({ to: PLAYER, name: "Christian Pecson", replyBy: "18/12/2026, 14:30 your time", hoursLeft: 6, baseUrl: BASE }) },
  { file: "x-unread-message.html", design: null, to: "player", mail: unreadMessageMail({ to: PLAYER, firstName: "Christian", baseUrl: BASE }) },
  // Issue #438: the team's nudge when a player's message has had no reply for 15 minutes (behind `support_messaging`); to the support address, a staff email.
  { file: "x-support-nudge.html", design: null, to: "staff", mail: supportNudgeMail({ to: "onboarding@example.test", playerName: "Christian Pecson", accountId: "11111111-2222-3333-4444-555555555555", context: "payment-trouble", baseUrl: BASE }) },
  ...(["proof", "split", "card", "due_date"] as const).map(kind => ({ file: `x-reviewer-${kind}.html`, design: null, to: "staff" as const, mail: reviewerAlertMail({ to: "jaden@example.test", kind, playerName: "Christian Pecson", reviewUrl: review, amountMinor: 250000, reason: kind === "card" || kind === "due_date" ? "Salary date" : undefined, seq: kind === "proof" ? 2 : undefined }) })),
  ...(["check", "funds", "card", "closer", "expired_invoice"] as const).map(kind => ({ file: `x-staff-flag-${kind}.html`, design: null, to: "staff" as const, mail: staffFlagMail({ to: "admin@example.test", kind, playerName: "Christian Pecson", reviewUrl: review, expiry: kind === "closer" ? { date: "2026-11-30", today: "2026-11-29" } : undefined }) })),
  // Issue #592: the six admin flags of the Flags list (R3 spec 7.3), the same staff email with its own button.
  ...ADMIN_FLAG_KINDS.map(kind => ({ file: `x-staff-flag-${kind}.html`, design: null, to: "staff" as const, mail: staffFlagMail({ to: "admin@example.test", kind, playerName: "Christian Pecson", reviewUrl: new URL("/flags", review).href, open: "Open the flags" }) })),
  // Issue #600: the emails that had no sample (the /launch emails of #478, the guardian's group chat notice of #605), so the global rules cover them too.
  { file: "x-launch-code.html", design: null, to: "player", mail: launchCodeMail({ code: "048213", baseUrl: BASE }) },
  { file: "x-launch-active.html", design: null, to: "player", mail: launchActiveMail({ baseUrl: BASE }) },
  { file: "x-launch-use.html", design: null, to: "player", mail: useLaunchMail({ baseUrl: BASE }) },
  { file: "x-guardian-group-chat.html", design: null, to: "parent", mail: guardianGroupMail({ to: PARENT, guardianName: "Pat Pecson", playerFirstName: "Christian", baseUrl: BASE }) },
  // Hostile values: a name with line breaks and markup, escaped in the body and on one line in the subject.
  { file: "z-hostile-letter.html", design: "01", to: "player", mail: letterMail({ ...letter, playerName: "<b>Ana</b>\r\nBcc: x@y.test", firstName: "<b>Ana</b>\u2028Bcc: x@y.test", to: PLAYER, copy: false, setPasswordUrl: invite }) },
  { file: "z-hostile-approval.html", design: "31", to: "staff", mail: approvalMail({ ...notice, answers: withDefaults({ firstName: "<img src=x onerror=alert(1)>", lastName: `O'Neil & "Sons"\nBcc: x@y.test`, program: "Two Window", currency: "", totalPrice: "", amountPaid: "" }), closer: `<script>alert("x")</script> Casey` }) },
];

/** The shared template for GHL (issue #177; issue #337: the Black Card): production image address, GHL merge fields, one example of each block. Replace the example text and fields per message. */
export const PRODUCTION = "https://portal-production.futxperform1.workers.dev";
export const ghlTemplate = () => emailLayout({
  preheader: "{{contact.first_name}}, your FUTXPERFORM place is waiting.", logoUrl: `${PRODUCTION}/email/futxperform-logo.png`, label: "Payment reminder",
  headline: "{{contact.first_name}}, your place is waiting.",
  blocks: [
    emailParagraph("A short paragraph with the one thing the player should do next."),
    emailButton(`${PRODUCTION}/login`, "Open your portal"),
    emailRows([["Program", "{{contact.program}}"], ["Place held until", "{{contact.offer_deadline}}", true]]),
  ],
});
