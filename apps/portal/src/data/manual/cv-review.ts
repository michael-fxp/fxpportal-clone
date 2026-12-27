import { CV_PLAYER_LABEL, CV_STATUS_LABEL, CV_STORED_STATUSES } from "@/lib/cv";
import { CV_RECORD_APPROVAL } from "@/lib/cv-player-approval";
import { CV_FAILED_SUBJECT, CV_MAIL_BUTTON, CV_READY_SUBJECT } from "@/lib/cv-mail";
import { EMAIL_PREVIEW_CAPTION, shot } from "./types";
import type { Manual } from "./types";

/**
 * User Manual, CV Review (plan 0102): the full CV flow for the player and the admin, in flow order, with the own-CV branch and the form branch. Each step title starts with the role.
 * Text is ASD-STE100. Status labels, subjects and the button label come from `lib/cv.ts` and `lib/cv-mail.ts`, so the text does not drift. Update this file when a plan changes the CV flow.
 */
const ID = "cv-review";
const image = (name: string, alt: string, caption?: string) => shot(ID, name, alt, caption);
const admin = CV_STATUS_LABEL, player = CV_PLAYER_LABEL;
/** "Admin label" (player label), for the text. */
const both = (status: keyof typeof CV_STATUS_LABEL) => `${admin[status]} (the player sees "${player[status]}")`;

export const cvReviewManual: Manual = {
  id: ID,
  title: "CV Review",
  summary: "The CV flow of the player and the admin: upload or form, check, review, change and approval. The manual shows the two CV emails.",
  lastChecked: "27 Dec 2026",
  sections: [
    {
      title: "Overview: two paths and the statuses",
      lines: [
        "A player gets a CV in one of two ways.",
        "Own CV: the player uploads a PDF. An admin does a quick check of it.",
        "CV form: the player fills in the CV form. The team makes the CV and an admin uploads it.",
        "Each CV has a status. The admin sees one label and the player sees a different label.",
        ...(["not_started", ...CV_STORED_STATUSES] as const).map(status => `${admin[status]}: the player sees "${player[status]}".`),
        "Admins find all CVs in CV Review. The All tab shows each status.",
      ],
      image: image("admin-queue", "The CV Review page on the All tab with one made-up player in each status from Own CV check to Approved."),
    },
    {
      title: "Player: open the CV Upload tab and add your CV",
      lines: [
        "Sign in to the Player Portal. Open the CV Upload tab.",
        `The status is ${both("not_started")}.`,
        "To upload your own CV, click Upload my own CV. Then click Continue.",
        "Put one PDF file in the box. The maximum size is 10 MB. Click Upload.",
        `The status changes to ${both("own_check")}.`,
        "To use the CV form, click Create one with us.",
        `The status changes to ${both("form_sent")}.`,
      ],
      image: image("player-add", "The CV Upload tab of a made-up player with no CV. It shows the buttons Upload my own CV and Create one with us."),
    },
    {
      title: "Admin: check the own CV",
      lines: [
        `Open CV Review. Click the name of a player with the status ${admin.own_check}.`,
        "Click Open PDF. Make sure that the file is a real CV that you can read.",
        "The Approve button stays locked until you open the PDF.",
        `If the CV is correct, click Approve. Click Approve in the window. The status changes to ${admin.approved}.`,
        "If the CV is not correct, click Fail the check. Select a reason or type a note. Click Send note.",
        `The status changes to ${both("own_failed")}.`,
      ],
      image: image("admin-own-check", "The CV Review page of one player in Own CV check with Open PDF, Approve and Fail the check."),
    },
    {
      title: "Email: the CV needs a change",
      lines: [
        "The portal sends this email when an admin clicks Send note in Fail the check.",
        "The email does not show the note. The player reads the note in the portal.",
      ],
      facts: [
        { label: "Subject", value: CV_FAILED_SUBJECT },
        { label: "To", value: "The player email of the contact" },
        { label: "Button", value: CV_MAIL_BUTTON },
        { label: "Link", value: "The CV Upload tab. The player must sign in." },
      ],
      image: image("email-cv-failed", `The email with the subject ${CV_FAILED_SUBJECT} and the ${CV_MAIL_BUTTON} button.`, EMAIL_PREVIEW_CAPTION),
    },
    {
      title: "Player: upload again or use the form",
      lines: [
        `The status is ${both("own_failed")}.`,
        "Read the note from the team.",
        "To send a new file, click Upload my CV again. Put the PDF in the box and click Upload.",
        "To change to the form, click Create one with us.",
      ],
      image: image("player-own-failed", "The CV Upload tab of a made-up player with the note from the team. It shows Upload my CV again and Create one with us."),
    },
    {
      title: "Player: fill in the CV form",
      lines: [
        `The status is ${both("form_sent")}.`,
        "The CV form shows on the CV Upload tab. Fill it in and send it. The team makes your CV from it.",
        "The form is an external form. The portal cannot see if the player sent it.",
      ],
    },
    {
      title: "Admin: move the form to review",
      lines: [
        `Open the CV of a player with the status ${admin.form_sent}.`,
        "Do this step only after the form notification from GHL arrives.",
        "Type the CV review link, if you have one. This field is optional.",
        `Click Move to For Review. The status changes to ${both("for_review")}.`,
      ],
    },
    {
      title: "Admin: upload the prepared CV",
      lines: [
        `Open the CV of a player with the status ${admin.for_review}.`,
        "A Height flag alert at the top means the player is short for their primary position.",
        "The limits are 175 cm for GK and CB, and 170 cm for ST.",
        "A Height missing alert means the portal cannot read the height. Check the height with the player.",
        "The player does not see these alerts.",
        "To approve a flagged CV, tick I've checked the height flag in the Approve window.",
        "The CV history shows who ticked it and when.",
        "The Generate & Upload CV section shows the CV Generator link. It holds the answers and the photo of the player.",
        "Click Copy to copy the link. Or click Open to open the link in a new tab. Only admins see the link. Do not share it outside the team.",
        "If the section says that there is no photo, ask the player for a photo.",
        "Make the PDF in the CV Generator and download it.",
        "Put the PDF in the Upload generated PDF box. Click Upload PDF.",
        `The status changes to ${both("ready_for_player")}.`,
        "The portal sends an email to the player.",
      ],
      image: image("admin-for-review", "The CV Review page of one player in For Review. The Generate & Upload CV section shows the CV Generator link with the Copy and Open buttons, and the box for the PDF with the Upload PDF button."),
    },
    {
      title: "Email: the CV is ready to review",
      lines: [
        "The portal sends this email when an admin uploads a PDF for the player.",
        "The player opens the CV Upload tab and reviews the CV.",
      ],
      facts: [
        { label: "Subject", value: CV_READY_SUBJECT },
        { label: "To", value: "The player email of the contact" },
        { label: "Button", value: CV_MAIL_BUTTON },
        { label: "Link", value: "The CV Upload tab. The player must sign in." },
      ],
      image: image("email-cv-ready", `The email with the subject ${CV_READY_SUBJECT} and the ${CV_MAIL_BUTTON} button.`, EMAIL_PREVIEW_CAPTION),
    },
    {
      title: "Player: review the CV",
      lines: [
        `The status is ${both("ready_for_player")}.`,
        "Click Open my CV. The PDF opens in a new tab.",
        `If the CV is correct, click Approve. The status changes to ${admin.approved}.`,
        "If the CV needs a change, click Ask for a change. Type the change and click Send.",
        `The status changes to ${both("revision_requested")}.`,
      ],
      image: image("player-ready", "The CV Upload tab of a made-up player with the CV ready. It shows Open my CV, Approve and Ask for a change."),
    },
    {
      title: "Player: the CV in the PDF viewer",
      lines: [
        "The PDF opens in the PDF viewer of the browser.",
        "Read all pages. Then go back to the CV Upload tab and approve the CV or ask for a change.",
      ],
      image: image("player-pdf", "A made-up one-page sample CV in the PDF viewer of the browser."),
    },
    {
      title: "Admin: upload the changed CV",
      lines: [
        `Open the CV of a player with the status ${admin.revision_requested}.`,
        "The note is at the top of the Generate & Upload CV section. The player wrote it, or an admin wrote it with Request changes.",
        "If an admin asked for the change, the player replies in Messages first.",
        "Click Copy or Open on the CV Generator link and make the change. Download the PDF. Put the new PDF in the Upload generated PDF box. Click Upload PDF.",
        `The status changes to ${both("ready_for_player")} again.`,
        "The portal sends the CV ready email to the player again. The player also gets a notice in the portal that the CV was revised.",
      ],
      image: image("admin-revision", "The CV Review page of one player in For Revision with the change request, the CV Generator link and the box for the new PDF."),
    },
    {
      title: "Admin and player: the approved CV",
      lines: [
        `The status is ${both("approved")}. If the player approved it in the portal, the admin has no more steps.`,
        "The player clicks Open CV to see the approved CV.",
        "An approved CV also has a public link with a version number. Each new approval makes a new version.",
        "The CV & Versions section shows the CV details and each version. Click Open or Download to see a version.",
        "After the approval, the portal puts the hosted CV link in the CV Link field of the player in GHL. The CV history shows the old link.",
        "An own CV or an imported CV gets the hosted link only when an admin confirms the partner copy. Until then, the CV history says that the link waits for the partner copy.",
        "If GHL does not accept the change, the approval stays. The CV history shows the reason. Go to Players, Import from GHL, and use Switch CV links to the portal to try again.",
        "On staging, and when GHL is read-only, the portal does not change GHL. The CV history says so.",
      ],
      image: image("admin-approved", "The CV Review page of one player in Approved with the hosted link and the start of the CV & Versions section."),
    },
    {
      title: "Admin: attach an approved CV and its partner copy",
      lines: [
        "Use this when a player has an approved CV outside the portal and no CV in it.",
        "Open the player in CV Review. Put the CV in the Approved CV box as one PDF. It keeps all its contact details. Only the player and staff see it.",
        "Put the same CV with the phone number, email and home address blacked out in the Partner copy box.",
        "If the CV is a picture or a scan and shows contact details, always add a partner copy. Without one, clubs see that CV as it is.",
        `Click Attach approved CV. The status is ${admin.approved}. The player gets no email.`,
        "In the Partner copy section, click Prepare partner copy. Look at each page. Then click Confirm it is clean. Clubs cannot see the CV before that.",
        "If a contact detail still shows, click Not clean. Then put a corrected copy in the Your own partner copy box and click Upload partner copy.",
        "The same box shows when the portal cannot make a partner copy of a CV.",
      ],
    },
    {
      title: "Admin: record that the player approved the CV",
      lines: [
        "An editor can be assigned to a video only when the player has approved the CV.",
        "A CV that the team attached, imported, approved or replaced does not have the approval of the player. A CV on file of a migrated player does not need it.",
        "Send the CV to the player and ask if they approve it. Do this outside the portal.",
        `When the player approves it, open the player in CV Review. Click ${CV_RECORD_APPROVAL}. Then click Record approval.`,
        "The CV history shows who recorded it and when. The player gets no notice and no email. The hosted link does not change.",
        "If the PDF is replaced, ask the player again and record the approval again.",
        "Only admins see this button. It shows only when the approval is necessary.",
      ],
    },
    {
      title: "Player: the approved CV Upload tab",
      lines: [
        `The player sees the status ${player.approved} and the Open CV button.`,
        "The player cannot change an approved CV in the portal.",
      ],
      image: image("player-approved", "The CV Upload tab of a made-up player with the status Approved and the Open CV button."),
    },
  ],
};
