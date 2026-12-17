import assert from "node:assert/strict";
import test from "node:test";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { playerInviteMail } from "../src/lib/player-invite-mail";

/*
 * R3.1 P3, issue #601 (spec 5.1 to 5.8): the copy changes in the existing emails, word for word, read from the rendered preview samples. Rows earlier R3 issues already did (the link
 * lines and Total rows in 5.1, 08 in 5.2, 09 in 5.3, the card email in 5.4, the upgrade offer in 5.6, the small balance and updated letter in 5.8) have their tests in r3-p1-emails,
 * link-expiry, payment-tolerance and card-request. This file holds the rows #601 changed.
 */
const sample = (file: string) => MAIL_SAMPLES.find(item => item.file === `${file}.html`)!.mail;
const headline = (file: string) => (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(sample(file).html)?.[1] ?? "").replace(/&#39;/g, "'").trim();
const says = (file: string, copy: string) => assert.ok(sample(file).text.includes(copy), `${file}: ${copy}`);
const never = (file: string, copy: RegExp) => assert.doesNotMatch(`${sample(file).subject}\n${sample(file).text}`, copy, file);

test("5.5: payment received says the player completes their steps first, then the team sets them up within 2 business days", () => {
  says("16-youre-in", "Your payment is confirmed. Complete your steps below in your portal. Our team starts setting you up within 2 business days of you submitting them.");
  says("17-youre-in-parent", "We've received the payment. Christian now completes their steps in the portal, and our team starts setting them up within 2 business days of them submitting. The Welcome Pack is attached so you can follow each step with them.");
  says("18-youre-in-payer", "We've received your payment for Christian Pecson. Christian now completes their steps in the Player Portal, and our team starts setting them up within 2 business days of them submitting.");
  for (const file of ["16-youre-in", "17-youre-in-parent", "18-youre-in-payer"]) never(file, /starts work|working days|now\./);
});

test("5.6: CV, footage and video copy", () => {
  assert.equal(sample("19-cv-ready").subject, "Christian, your CV is ready to check");
  says("19-cv-ready", "Your CV is ready. Check every detail");
  for (const file of ["20-cv-approved", "20-cv-approved-split"]) { assert.equal(sample(file).subject, "Your CV is approved"); says(file, "Your CV is approved and saved to your profile."); }
  for (const file of ["19-cv-ready", "20-cv-approved", "20-cv-approved-split", "21-footage-received", "21-footage-received-no-length"]) never(file, /\bFXP\b|\badmin\b/i);
  for (const file of ["21-footage-received", "21-footage-received-no-length"]) says(file, "Our team checks your clips first, then your editor starts.");
  for (const file of ["22-video-ready", "22-video-ready-split", "22-video-ready-revised", "22-video-ready-revised-split", "22-video-ready-last", "22-video-ready-last-split"]) assert.equal(headline(file), "Christian, your highlight video is ready.", file);
  for (const file of ["22-video-ready-last", "22-video-ready-last-split"]) says(file, "Watch it in your portal, then approve it. You've used all 3 change requests. If something on it is factually wrong, like your name, club or shirt number, message us in your portal and we'll fix it.");
  says("23-upgrade-offer", "Nothing is charged now. Ask for the upgrade on your Membership page and your next steps appear in your portal.");
});

test("5.7: offer ended says the place is no longer held, and a copy names the player's time and city", () => {
  for (const file of ["25-offer-ended", "25-offer-ended-no-reopen"]) { says(file, "so your place is no longer held."); never(file, /locked/i); }
  says("25-offer-ended", "held until 23:59 the day after the reopen, your time.");
  says("25-offer-ended-payer", "held until 23:59 the day after the reopen, Christian's time (Lisbon).");
  never("25-offer-ended-payer", /time zone|Europe\//);
  says("26-offer-reopened-parent", "Complete the payment before 02/12/2026, 23:59 Christian's time (Lisbon).");
});

test("5.8: second payment headlines and the fully paid next steps", () => {
  assert.equal(headline("29-second-payment-7d"), "Your second payment is due in 7 days.");
  assert.equal(headline("29-second-payment-1d-payer"), "Christian's second payment is due tomorrow.");
  says("30-fully-paid-custom-final", "Open your portal to see your next steps.");
  never("30-fully-paid-custom-final", /opportunities open/);
  says("30-fully-paid-payer", "Christian can follow the next steps in their Player Portal.");
  never("30-fully-paid-payer", /opportunities open/);
});

test("no email tells the reader to reply to the team: the partner invite without a contact has only the footer address, with a contact it names it", () => {
  const partner = sample("x-partner-invite");
  assert.doesNotMatch(partner.text + partner.html, /Reply to/i);
  assert.ok(partner.text.includes("Questions about the portal? onboarding@futxperform.com"));
  assert.doesNotMatch(partner.text, /Questions\? /);
  const withContact = playerInviteMail({ to: "a@example.test", firstName: "Sam", link: "https://p.test/a", subject: "Subject", contact: "help@fut.example" });
  assert.ok(withContact.text.includes("Questions? Contact us: help@fut.example"));
});
