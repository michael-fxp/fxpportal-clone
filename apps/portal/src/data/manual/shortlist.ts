import type { Manual } from "./types";

/**
 * User Manual, Shortlist form (issue #702): how a player fills in the Shortlist form and how staff read and edit it. Text is ASD-STE100. Update this file when the form, its
 * rules or the Shortlist rule change.
 */
export const shortlistManual: Manual = {
  id: "shortlist",
  title: "Shortlist form",
  summary: "The form a paid player fills in after the YouTube step. The answers stay in the portal. Staff read and edit them on Player Detail.",
  lastChecked: "22 Dec 2026",
  sections: [
    {
      title: "Overview: when the form opens",
      lines: [
        "The form is part of the Shortlist. The portal setting shortlist_v1 turns it on.",
        "The form opens when the player is paid in full. An unknown payment that an admin checked also opens it.",
        "A player with a balance sees the settle date card. The form opens after the team confirms the full payment.",
        "A player is shortlisted when the profile is live, the payment is complete and the form is submitted.",
        "Players who were shortlisted on the release day stay shortlisted. They do not have to submit the form.",
        "A job copies those players' earlier GHL answers into the form, in small steps every 15 minutes. Until it has checked every player, a live and paid player stays shortlisted without the form.",
        "The job keeps whoever is live and paid when it reaches them. When shortlist_v1 is turned on late, it also keeps the players who were paid by then.",
      ],
    },
    {
      title: "Player: fill in the form",
      lines: [
        "After you save your YouTube link, the video step shows Fill in your Shortlist form. Your Home shows the same card.",
        "The form opens only after you save your YouTube link on the video step. If you have no video in the portal (an older member), it opens when your payment is complete.",
        "Click Open the form.",
        "Your name, email, date of birth, WhatsApp and country come from your profile. To change them, click Change in Profile.",
        "The CV link is your approved CV. You cannot change it here.",
        "Tick I'm a free agent when you have no club. The club and contract fields then go away.",
        "Tick I don't hold a visa when you have no visa. The visa fields then go away.",
        "Pick 1 to 5 passports. Pick your primary position first, then up to 2 secondary positions.",
        "Enter your available date and the countries you want to play in.",
        "The video highlight must be a YouTube link. A change here also updates the link on your video step. An older member with no video in the portal keeps the link in the form only.",
        "The full match link and the Transfermarkt link are optional. A Dropbox link is ideal for the full match.",
        "Click Submit. A field with a problem shows a red message under it.",
      ],
    },
    {
      title: "Player: change your answers",
      lines: [
        "Open the form again from the card. The card now shows Submitted and View / Edit.",
        "If you were on the Shortlist before the form, the card shows Review your Shortlist form and View / Edit. Check the answers we copied and save any change.",
        "Click Edit answers. Change the answers. Click Save changes.",
        "You can change your answers at any time. The portal keeps a log of each save.",
      ],
    },
    {
      title: "Staff: read the answers",
      lines: [
        "Open the player on Players. Open Market & Opportunities. The Shortlist card shows the form.",
        "The Shortlist form line shows Submitted on a date, Not submitted, or the grandfathered note.",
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
        "On the Shortlist card, choose a level in Level. Click Save level. Only admins have this field.",
        "The portal saves the level to GHL first, then in the portal, as Set level on Players does. If GHL refuses the change, nothing is saved.",
        "Not set means no admin or GHL level is stored. If the closer's plan has a level, the card shows it as a hint. It is not saved until you choose a level.",
        "Opportunity matching uses your level. Clubs and partners still see the level on the closer's plan.",
        "Each opportunity has a minimum level. A player can request it, and you can match them to it, when the level of the player is that level or higher. College or academy counts as Low semi pro. With no level, both are refused.",
      ],
    },
    {
      title: "Admin: edit the answers for a player",
      lines: [
        "On the Shortlist card, click Edit answers.",
        "The same form opens in a window. Change the answers. Click Save answers.",
        "The log shows your edit as Edited by staff. The player gets no notice.",
        "An edit by an admin counts as a submitted form.",
        "The answers stay in the portal. The portal does not write them to GHL.",
      ],
    },
  ],
};
