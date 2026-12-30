import { SHORTLIST_WHY } from "@/lib/shortlist-copy";
import type { Manual } from "./types";

/**
 * User Manual, Shortlist form (issue #702): how a player fills in the Shortlist form and how staff read and edit it. Text is ASD-STE100. Update this file when the form, its
 * rules or the Shortlist rule change.
 */
export const shortlistManual: Manual = {
  id: "shortlist",
  title: "Shortlist form",
  summary: "The form a player fills in after they send the footage and pay in full. The answers stay in the portal. Staff read and edit them on Player Detail.",
  lastChecked: "30 Dec 2026",
  sections: [
    {
      title: "Overview: when the form opens",
      lines: [
        "The form is part of the Shortlist. The portal setting shortlist_v1 turns it on.",
        "The form opens when the player is paid in full and has sent the footage for the highlight video. The player does not have to approve the video first.",
        "Paid in full means that the team confirmed the last payment. For a split, that is the second payment. For a plan with more payments, that is the last one.",
        "A player who paid the full price at once gets the form when the team confirms the funds.",
        "Until then the form is locked. The card stays on Home and on the video step. It shows The Shortlist form opens once your payment is complete, and what is left to pay.",
        "An older member with no video in the portal gets the form when the payment is complete. With a balance, that member sees the settle date card.",
        "An unknown payment that an admin checked also opens the form. An unknown payment that no admin checked keeps it locked.",
        "Answers and drafts from before the last payment stay in the portal. The player sees them again when the form opens. A form already submitted counts from that day. The player does not submit it again.",
        "A player is shortlisted when the profile is live, the payment is complete and the form is submitted.",
        "A submitted form also needs a highlights video or a video highlight link. Without one, the Shortlist card shows no highlights video yet.",
        "Players who were shortlisted on the release day stay shortlisted. They do not have to submit the form.",
        "A job copies those players' earlier GHL answers into the form, in small steps every 15 minutes. Until it has checked every player, a live and paid player stays shortlisted without the form.",
        "The job keeps whoever is live and paid when it reaches them. When shortlist_v1 is turned on late, it also keeps the players who were paid by then.",
      ],
    },
    {
      title: "Player: fill in the form",
      lines: [
        "The card, the form and the Shortlist form step have the same name, Shortlist form.",
        "They all give the player this reason:",
        SHORTLIST_WHY,
        "After you send your footage, your Home and the video step show the form's card. When you are paid in full, click Open Shortlist form.",
        "The card also shows when your highlights video is already on file as a link.",
        "While you have a payment left, the card is locked. Under it you see the payment.",
        "A second payment shows the amount, the due date and Pay now. Another balance shows the settle date question, or the amount and its date. A payment that waits for the team shows as being checked.",
        "When you click Approve on your video, the portal opens the form if you are paid in full. With a second payment to make, it opens the payment step. If not, you stay on the video step.",
        "The portal saves your answers while you type. You can stop and continue later, on any device. A draft is not a submitted form.",
        "Your name, email, date of birth, WhatsApp and country come from your profile. To change them, click Change in Profile.",
        "The CV link is your approved CV. You cannot change it here.",
        "Tick I'm a free agent when you have no club. The club and contract fields then go away.",
        "Tick I don't hold a visa when you have no visa. The visa fields then go away.",
        "Pick 1 to 5 passports. Pick your primary position first, then up to 2 secondary positions.",
        "Enter your available date and the countries you want to play in.",
        "Until you approve your video, you can leave the video highlight empty.",
        "After you approve it, the video highlight is a YouTube link, and you must enter it. Download the final video and the YouTube Cover above the field. Open How to upload for the steps. Then paste the link.",
        "When only the link is missing, the card shows Add your YouTube link. Click Continue.",
        "The full match link and the Transfermarkt link are optional. A Dropbox link is ideal for the full match.",
        "Click Submit. A field with a problem shows a red message under it.",
        "If you register again after a confirmed payment, the team continues to see the form you sent before. The form is locked for you until the new plan is paid in full.",
      ],
    },
    {
      title: "Player: change your answers",
      lines: [
        "Open the form again from the card. The card now shows Submitted and View Shortlist form.",
        "If you were on the Shortlist before the form, the card says You are on the Shortlist. Click View / Edit. Check the answers we copied and save any change.",
        "Click Edit answers. Change the answers. Click Save changes.",
        "You can change your answers at any time while the form is open. The portal keeps a log of each save.",
        "When you approve a new video, the card shows Add the link of your new video. Only the video highlight is empty. You stay shortlisted. The team sees your old link until you save the new one.",
      ],
    },
    {
      title: "Staff: read the answers",
      lines: [
        "Open the player on Players. Open Market & Opportunities. The Shortlist card shows the form.",
        "The Shortlist form line shows Submitted on a date, Draft, not submitted, Not submitted, or the grandfathered note.",
        "For a draft, the card also shows the missing fields. A draft sends no notice and does not shortlist the player.",
        "Not shortlisted: form not submitted means the player is live and paid but has not sent the form. It shows only after the grandfathering job has finished.",
        "The card shows the portal answers. When there are none, it shows the GHL Shortlist answers.",
        "The log under the answers shows each save, who made it and the names of the changed fields.",
      ],
    },
    {
      title: "Admin: the first submit notice",
      lines: [
        "When a player submits the form for the first time, each active admin gets a bell notice.",
        "The notice opens the player's Shortlist card on Player Detail.",
        "Later edits send no notice. The portal sends no email and no WhatsApp message for the form.",
      ],
    },
    {
      title: "Admin: set the player's level",
      lines: [
        "On the Shortlist card, choose a level in From and in To. Click Save level. Only admins have these fields. Set level on Players and Edit player have the same two fields.",
        "For one level, choose the same level in From and To. For a range, From must be at or below To, for example Entry Semi Pro to Semi Pro. Save level stays off until it is.",
        "The portal saves the To level to GHL first, then the range in the portal. If GHL refuses the change, nothing is saved. The change history names both levels and who saved them.",
        "If someone changes the level in GHL later, the player shows that one level. The range shows again only when GHL holds its To level.",
        "Not set means no admin or GHL level is stored. If the closer's plan has a level, the card shows it as a hint. It is not saved until you choose a level.",
        "Opportunity matching uses your level, and for a range its To level. Only staff see a range. Players, clubs and partners still see the level on the closer's plan.",
        "Each opportunity has a minimum level. A player at that level or higher can request it. You can also match that player to it. College or academy counts as Entry Semi Pro. With no level, both are refused.",
      ],
    },
    {
      title: "Admin: edit the answers for a player",
      lines: [
        "On the Shortlist card, click Edit answers. Before a player's first payment is confirmed, the card shows no form of theirs. You cannot edit the answers until then.",
        "A form sent under an earlier paid registration stays on the card, and you can edit it. Its video links can stay hidden until the new payment is confirmed.",
        "The same form opens in a window. For a player with a draft, it starts from the draft. Change the answers. Click Save answers.",
        "If the player saves or changes a draft while the window is open, your save stops. Reload the page and make the edit again.",
        "The log shows your edit as Edited by staff. The player gets no notice.",
        "An edit by an admin counts as a submitted form.",
        "The answers stay in the portal. The portal does not write them to GHL.",
      ],
    },
  ],
};
