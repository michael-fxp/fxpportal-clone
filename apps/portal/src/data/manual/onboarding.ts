import { APPROVAL_REVIEW_LABEL } from "@/lib/approval-notice";
import { roleLabels } from "@/lib/hubs";
import { PROGRAMS } from "@/lib/onboarding";
import { PAYMENT_LINK_BUTTON, PAYMENT_LINK_SUBJECT } from "@/lib/payment-link";
import { R3_DEFAULTS } from "@/lib/r3-settings";
import { PLAYER_INVITE_BUTTON, PLAYER_INVITE_SUBJECT, SET_PASSWORD_BUTTON, WELCOME_GUIDE_LABEL } from "@/lib/player-invite-mail";
import { NEW_LINK_LABEL } from "@/lib/login-link";
import { PAYMENT_CHECK_LABEL } from "@/lib/player-approvals";
import { LETTER_LIMITS } from "@/lib/letter-fields";
import { OTHER_MAX } from "@/lib/player-goals";
import { EMAIL_PREVIEW_CAPTION, shot } from "./types";
import type { Manual } from "./types";

/**
 * User Manual, Onboarding (plan 0101, decision 1): the staff side, from the Onboard Player form to the first sign-in of the player, with each email at the step that sends it.
 * Text is ASD-STE100. Subjects, button labels and hours come from the `lib` mail files, so the text does not drift. Update this file when a plan changes the onboarding flow.
 */
const ID = "onboarding";
const image = (name: string, alt: string, caption?: string) => shot(ID, name, alt, caption);
/** Issue #595 (R3 4.4): how long an emailed link works (the Settings page changes the numbers). */
const LINK_VALID = `Until the held date, 23:59 player time (at least ${R3_DEFAULTS.link_min_hours} hours); ${R3_DEFAULTS.link_no_held_date_days} days with no held date`;

/** The subject of the review email. It ends with the name of the player (see `approvalMail`). */
export const APPROVAL_SUBJECT_NEW = "New registration to review: <player name>";
export const APPROVAL_SUBJECT_CORRECTED = "Corrected registration to review: <player name>";

export const onboardingManual: Manual = {
  id: ID,
  title: "Onboarding",
  summary: "Register a player, send the payment link, review and approve. The manual shows each email of the flow.",
  lastChecked: "26 Dec 2026",
  sections: [
    {
      title: "Before you start",
      lines: [
        `Only an ${roleLabels.admin} or a ${roleLabels.closer} can register a player.`,
        "Get the name, the email and the WhatsApp number of the player.",
        "If a parent fills in the form for the player, also get the name and the email of the parent.",
        "Get the program and the payment details, if you have them.",
      ],
    },
    {
      title: "Fill in the Onboard Player form",
      lines: [
        "In the sidebar, click Onboard Player.",
        "Type the first name and the last name of the player.",
        `Select the program: ${PROGRAMS.join(", ")}.`,
        "Select Player or Guardian. For Guardian, type the name and the email of the parent.",
        "Type the email and the WhatsApp number of the player.",
        "Type the payment details, if you have them. These fields are optional.",
        "Click Save registration.",
        "The portal does not accept a second open registration for the same player email.",
      ],
      image: image("onboarding-form", "The Onboard Player form with the steps at the top and the fields for the player details."),
    },
    {
      // Issue #705: the always-open parts, the Edit windows, the chips and the tiles of the new payment flow form.
      title: "Onboard Player form (new payment flow)",
      lines: [
        "With the new payment flow, the form has 4 parts: Player, Payment setup, Pathway and Acceptance Letter. Save registration is below them.",
        "All parts are always open. There is no button to open or close a part.",
        "Each part shows its answers in a summary. Click the Edit button of the part to change the details in a window.",
        "Click Save changes to keep your changes. Click Cancel, press Escape or click outside the window to discard them.",
        "On a phone, the window fills the screen.",
        "There are 5 windows: Edit player details, Custom amount & deadline and Edit payer details.",
        "The other 2 windows are Edit staircase rationale and Edit acceptance letter & route.",
        "Player: type a name, an email or a WhatsApp number in Find the lead. The form fills from GHL. Click Not this lead to remove the lead.",
        "When you pick a lead, the Player part shows 2 tabs. Confirm details is open first. Do a check of the name, email, WhatsApp number, country, date of birth and passports with the player. Click Edit to correct them.",
        "From their application shows the contact details, the football background and the answers that the lead gave. You can only read them. A question with no answer does not show. The answers are not saved with the registration.",
        "If you pick another lead, the tabs show the details of the new lead. With no lead, there are no tabs.",
        "A player with no details shows a dash. Click Add player details to type them.",
        "Positions: click up to 3 chips. The number on each chip is its slot: 1 is the primary position. Click a chosen chip to remove it. The other numbers change.",
        "LW and RW together use 1 slot, so they show the same number. When all slots are used, or 2 positions do not go together, the other chips are grey. Point at a chip to read the reason.",
        "Passports: pick up to 5 countries. The counter shows how many you picked. An EU country has an EU tag. Click the cross on a chip to remove it.",
        "Payment setup: select the program, the price and the payment option. Click Edit custom amount to type a custom amount and the date of the deadline.",
        "With the split option, the second payment is due 7 days after the player approves the highlight video. The payer gets a reminder every 3 days, for up to 28 days. Then our team calls the payer. A funds reviewer can turn the reminders off for one player, which also stops the overdue email.",
        "Click Edit payer when a person other than the player pays. Untick Player is paying, or click Edit payer, then type the details of the payer.",
        "Billing details (optional): click the line under the payer to open it. If the payer gives an address on the call, type the street, city, postcode and country. If you do not know them, leave them empty.",
        "Click Save registration. If a field in a window has an error, the portal opens that window. The cursor goes to the field.",
        "If a field in Confirm details has an error, the portal opens that tab.",
        "The header of each part shows the number of errors in the part. The value with the error is red in the summary.",
        "A field that is not in a window keeps its normal behavior. The cursor goes to the first field with an error.",
      ],
      // Captured by hand from a local portal with the new payment flow on (the screenshot script's seed has it off, so it cannot make this image).
      image: image("onboarding-form-new", "The Onboard Player form of the new payment flow. The Player part shows the lead search, the summary of the player details and the position chips."),
    },
    {
      // Issue #152: the setup fields of the new payment flow that go into the Acceptance Letter.
      title: "Acceptance Letter fields (new payment flow)",
      lines: [
        "The portal puts these answers into the Acceptance Letter of the player.",
        "Onboard by: select 48 hours, 72 hours or 7 days. Or select Custom date, then pick the date you agreed on the call.",
        "The offer ends at 23:59 in the player's country.",
        "Pathway: select the verbal commitment of the player. Tick Proven spender if the player paid FXP before.",
        "Committed Two Window or Proven spender sends the Two Window only letter. It needs the Two Window program. Other answers send the Full letter.",
        "Window 1: select the upcoming window and the target level. The choices are Early (Jan to Mar) and Mid (Jun to Sep) of a year. Exact dates depend on the country.",
        "The portal does not offer the Early window of a year from March. It does not offer the Mid window from September.",
        "Window 2 ideal level: this field is optional. Select the same level as window 1 or a higher level. A lower level is struck through and you cannot select it. The player reads the level as the next target, not as a promise. Window 2 has no date.",
        "The portal picks the first why line that fits for each window. Click Edit why lines to choose another line. The higher tier line is available only when window 2 has a higher level than window 1. A line that you chose stays while it fits.",
        "The prices show under the windows. The portal reads them from your price list. You cannot change them. The program that you chose is gold. The price list does not show when you type a custom amount.",
        "The Full letter needs a One Window price and a Two Window price on your price list. If one is missing, ask an admin to add it in the Price Book.",
        "Player's time zone: select the time zone of the player. Confirm it with the player.",
        "The time must be in the future. It must occur one time on that day, not during a clock change.",
        "Strategy call date: the date of your call with the player. It is today by default. It cannot be in the future. Click Edit copy & route to change it.",
        "Current level: click one of the 7 tiles. The tiles are Amateur, High Amateur, Entry Semi Pro, Semi Pro, High Semi Pro, Entry Pro and Mid-Level Pro. The portal finds the playing level in the application, from the email of the player. Do a check of the level with the player.",
        "If the application gives a college, a university or an academy, the portal does not select a tile. Select the tile that is correct for the player.",
        "Level detail is optional and shows in brackets.",
        "The move: select the move that the player wants to make. Select one.",
        "What it's for: select 1 or 2 reasons for the move. The counter shows how many you selected. When you selected 2, the other tiles are grey.",
        "Target Regions: tick one or more of the 10 regions. The letter names every region that you tick, and the countdown of the player uses the earliest window in them.",
        "Struggles: tick each struggle that the player has. This field is optional. The letter uses at most 3. The player does not see these labels.",
        `If you select Other, in their words, type the words of the player. The limit is ${OTHER_MAX} characters. Struggles do not have Other now. An older plan keeps it.`,
        "These fields fill from GHL when the lead has them. Do a check of each value with the player.",
        `Why this pathway: the text of the package shows first. Click Edit copy & route to change it for the player. The limit is ${LETTER_LIMITS.pathway} characters. The page shows the first 2 lines of the text.`,
        "Route: select the route of the player.",
        "Case study: the portal shows the stories for this route and package, or the story of the package.",
        "Select one story, or No case study.",
        "The payer and the parent get a copy of the letter after the player gets the letter.",
      ],
    },
    {
      // Issue #762: "Pay the rest now" on Home, and the one early deposit the portal accepts by itself.
      title: "Pay the rest early (new payment flow)",
      lines: [
        "A player with a split or Custom plan who still owes money sees a payment card on Home. A parent of the player sees it too.",
        "The player clicks Pay the rest now. The payment step opens with the bank details and the proof upload.",
        "On a Custom plan with more than one instalment to pay, the button gives the number of the next instalment.",
        "While a proof or a bank deposit waits for a check, Home says so and shows no button.",
        "The plan review shows that the player chose to pay early, and when. Opening a page does not record a choice. Only the button does.",
        "A click 7 days or less before the due date, or after it, records no choice. The normal deposit rules apply then.",
        "The portal can accept an early bank deposit by itself. First, the player must have clicked the button.",
        "The deposit must have one payment reference. The currency and the amount must be the same as on the payment screen.",
        "All other early deposits go to a payment task. A person then checks the deposit.",
      ],
    },
    {
      // Issue #686: the closer's Billing details, the address the invoice details screen fills first, and the short summary.
      title: "Billing details and the invoice details screen (new payment flow)",
      lines: [
        "After the payment, the payer must send the invoice details: full legal name, street, city, postcode, country and invoice email.",
        "The portal fills the address first from your Billing details. A filled field shows the tag from your call.",
        "If a field is empty, the portal uses the address of the player in GHL. A field from GHL shows the tag from application.",
        "The portal uses the player address when the player pays. It also uses it when a parent pays and lives in the country of the player. If your billing country is not the country of the player, the portal does not use the player address.",
        "If the parent country is not known, the portal uses the player address only for a player under 18.",
        "When someone else pays, the portal uses only your Billing details.",
        "If the application has an address, the Billing details show it as a hint. Do a check of it with the payer.",
        "When all the details are filled, the payer sees a short summary. The payer ticks the box and sends it, or clicks Edit to change a field.",
        "The payer must always tick the box. The portal never ticks it.",
        "The portal does not write the address to GHL. The VAT uses the country that the payer sends.",
        "To change the Billing details before the payer sends the invoice details, open the registration. On the Invoices & Letter card, click Edit billing details.",
        "Only you (the closer who saved the registration) or an admin can change them. After the payer sends the invoice details, you cannot change them.",
      ],
    },
    {
      title: "Find the registration",
      lines: [
        "Each registration has a status.",
        "Awaiting payment: the player must pay and upload the receipt.",
        "Pending review: a Player Approver must review the registration.",
        "A registration with full payment of the price goes to Pending review immediately.",
        "An admin opens the registration in Approvals.",
        "A closer opens the registration in My Players. A closer sees only the own registrations.",
        "In My Players, a registration with a payment plan shows the program, payment plan and price of that plan.",
        "Its Payments card shows the total price, the verified amount and the remaining amount. The payment plan lists the payments.",
      ],
      image: image("approvals-list", "The Approvals page on the Awaiting payment tab with one registration. The Pending tab holds the registrations in Pending review."),
    },
    {
      title: "Send the payment link",
      lines: [
        "Open the registration with the status Awaiting payment.",
        "Click Send payment link.",
        "Type the link of the payment provider, if you have one. It must start with https://. This field is optional.",
        "Click Send link.",
        "Only an admin or the closer who saved the registration can send the link.",
        "If the link expires, click Resend payment link. The old link stops working.",
      ],
      image: image("payment-link-dialog", "The Send payment link window with the optional payment link field and the Send link button."),
    },
    {
      title: "Email: payment link to the player",
      lines: [
        "The portal sends this email when you click Send link.",
        "The player opens the link, reads the details, pays and uploads the payment receipt.",
        "The link stops working after the upload.",
      ],
      facts: [
        { label: "Subject", value: PAYMENT_LINK_SUBJECT },
        { label: "To", value: "The player email of the registration" },
        { label: "Button", value: PAYMENT_LINK_BUTTON },
        { label: "Link valid for", value: LINK_VALID },
      ],
      image: image("email-payment-link", "The payment link email with the Upload receipt button.", EMAIL_PREVIEW_CAPTION),
    },
    {
      title: "Email: registration to the Player Approvers",
      lines: [
        "The portal sends this email when the player uploads the receipt.",
        "The portal also sends it when you save a registration that is paid in full.",
        "Each Player Approver gets a separate email.",
        "A corrected registration has a different subject.",
      ],
      facts: [
        { label: "Subject", value: APPROVAL_SUBJECT_NEW },
        { label: "Subject after a correction", value: APPROVAL_SUBJECT_CORRECTED },
        { label: "To", value: "Each active admin with the Player Approver switch" },
        { label: "Button", value: APPROVAL_REVIEW_LABEL },
        { label: "Link valid for", value: "No limit. The approver must sign in." },
      ],
      image: image("email-approval", "The email to the Player Approvers with the player details and the Review registration button.", EMAIL_PREVIEW_CAPTION),
    },
    {
      title: "Review the registration",
      lines: [
        "Click Review registration in the email, or open the registration in Approvals.",
        "Make sure that the player details are correct.",
        "Open the receipt and compare it with the payment.",
        "In the Payments section, click Verify for each correct payment.",
      ],
      image: image("approval-detail", "The page of one registration with the steps, the player details, the receipt and the decision buttons."),
    },
    {
      title: "Approve, request changes or put on hold",
      lines: [
        "Only a Player Approver can do this step.",
        "To approve, click Approve.",
        `Tick the box: ${PAYMENT_CHECK_LABEL}.`,
        "Click Approve in the window.",
        "The portal adds the player to Players and updates the contact of the player in GHL.",
        "To ask for a correction, click Request changes. Type what the applicant must correct.",
        "The closer opens the form again, corrects it and saves it again.",
        "To stop the registration, click Put on hold. Type the reason.",
      ],
      image: image("approve-modal", "The Approve player window with the payment check box and the Approve button."),
    },
    {
      title: "Email: activation link to the player",
      lines: [
        "The portal sends this email after the approval.",
        "The portal makes the player account with the status Invited.",
        `The email can also have the ${WELCOME_GUIDE_LABEL} link.`,
        "The link works one time only.",
        `With the new payment flow, the portal sends no separate activation email. The Acceptance Letter email carries the ${SET_PASSWORD_BUTTON} button.`,
        `That link works until the place held date, 23:59 player time, and never less than ${R3_DEFAULTS.link_min_hours} hours. With no held date it works ${R3_DEFAULTS.link_no_held_date_days} days. A new link from a resend follows the same rule. A new held date moves the link to it.`,
        "After the password is set, the same link opens sign-in.",
      ],
      facts: [
        { label: "Subject", value: PLAYER_INVITE_SUBJECT },
        { label: "To", value: "The player email of the registration" },
        { label: "Button", value: PLAYER_INVITE_BUTTON },
        { label: "Link valid for", value: LINK_VALID },
      ],
      image: image("email-player-invite", "The activation email to the player with the Activate portal button.", EMAIL_PREVIEW_CAPTION),
    },
    {
      title: "The first sign-in of the player",
      lines: [
        `The player clicks ${PLAYER_INVITE_BUTTON}, ticks the Privacy Policy box and sets a password. For a player under 18, a parent or guardian ticks the box.`,
        "The status of the account becomes Active.",
        "The player signs in with the email and the new password.",
        "If the link expires, go to Users. Open the row menu of the player. Click Resend invite.",
        "With the new payment flow, you can also click Resend login link on the registration in Approvals.",
        `The player can also click ${NEW_LINK_LABEL} on the sign-in page.`,
        "For more data, read the User management manual.",
      ],
      image: image("users-invited-player", "The Users page with a player account in the status Invited."),
    },
  ],
};
