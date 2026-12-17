import assert from "node:assert/strict";
import test from "node:test";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { cvFailedMail } from "../src/lib/cv-mail";
import { onboardReminderMail } from "../src/lib/onboard-by";
import { unreadMessageMail } from "../src/server/messages";

/** Issue #602 (R3.1 spec 6.1 to 6.10): the 13 x- emails use the main layout and the spec's words; the two Welcome Pack emails are switched off. */
const BASE = "https://portal.test";
const sample = (file: string) => MAIL_SAMPLES.find(item => item.file === file)!;
const lines = (text: string) => text.split("\n\n");
const label = (html: string) => /text-transform:uppercase">([^<]*)<\/div>/.exec(html)?.[1];
const FOOTER_AT = (text: string) => text.indexOf("The FUTXPERFORM Team");

test("6.4 x-cv-failed: label, headline, body, one button OPEN YOUR CV, the portal question, no Hi and no reply line", () => {
  const mail = cvFailedMail({ to: "ana@example.test", firstName: "Ana", baseUrl: BASE });
  assert.equal(label(mail.html), "Your CV");
  assert.deepEqual(lines(mail.text).slice(0, 4), [
    "Ana, your CV needs a change.",
    "We checked the CV you uploaded and left you a note in your portal. Fix it and upload it again, or create it in the portal instead.",
    "Open your CV: https://portal.test/player/home?step=cv",
    "Questions? Message us in your portal.",
  ]);
  assert.doesNotMatch(mail.text, /Hi |Reply to|Sign in to the Player Portal/);
  assert.equal([...mail.html.matchAll(/text-transform:uppercase;color:#C9A050/g)].length, 1, "one button");
});

test("6.5 x-onboard-reminder: label, counted headline, spec body with DD/MM/YYYY, the split line from 4.7, one button", () => {
  const mail = (days: number, notFullyPaid = false) => onboardReminderMail({ to: "ana@example.test", playerName: "Ana Silva", days, onboardBy: "2026-12-02", baseUrl: BASE, notFullyPaid });
  const std = mail(2);
  assert.equal(label(std.html), "Onboarding");
  assert.deepEqual(lines(std.text).slice(0, 3), [
    "Ana, 2 days left to finish onboarding.",
    "Finish your details, CV and highlight footage by 02/12/2026 so we can start presenting you to clubs this window. Your Window Ready score on Home shows what's left.",
    "Open your portal: https://portal.test/player/home",
  ]);
  assert.match(lines(mail(2, true).text)[1]!, /^Finish your details, CV and highlight footage by 02\/12\/2026 so your profile is ready\. We start presenting you to clubs once your program is fully paid\./);
  assert.equal(lines(mail(1).text)[0], "Ana, 1 day left to finish onboarding.");
  assert.equal(lines(mail(0).text)[0], "Ana, today is your last day to finish onboarding.");
  assert.doesNotMatch(std.text, /Hi Ana|Wed 2 Dec/);
});

test("6.10 x-unread-message: label, headline, body, button; no FXP and no Hi", () => {
  const mail = unreadMessageMail({ to: "ana@example.test", firstName: "Ana", baseUrl: BASE });
  assert.equal(label(mail.html), "New message");
  assert.deepEqual(lines(mail.text).slice(0, 3), ["Ana, you have a new message.", "Our team sent you a message in your portal. Sign in to read it and reply.", "Open messages: https://portal.test/player/messages"]);
  assert.doesNotMatch(`${mail.subject}\n${mail.text}`, /FXP|Hi Ana/);
});

test("6.3: the two stand-alone Welcome Pack emails are switched off in the preview list (their templates stay)", () => {
  for (const file of ["x-welcome-pack.html", "x-welcome-pack-parent.html"]) assert.equal((sample(file) as { off?: boolean }).off, true, file);
});

test("3.1 for every x- email that is on: gold label, headline ends with a full stop, one button, no Hi intro, signed by the team", () => {
  const xs = MAIL_SAMPLES.filter(item => /^x-(parent-set-password|package-upgraded|cv-failed|onboard-reminder|checkin-|opportunity-|unread-message)/.test(item.file) && !(item as { off?: boolean }).off);
  assert.ok(xs.length >= 13, `${xs.length} on x- samples`);
  for (const item of xs) {
    const { html, text } = item.mail;
    assert.ok(label(html), `${item.file}: label`);
    assert.match(/<h1[^>]*>([^<]*)<\/h1>/.exec(html)![1]!, /\.$/, `${item.file}: headline`);
    assert.equal([...html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<a [^>]*text-transform:uppercase/g)].length, 1, `${item.file}: one button`);
    assert.doesNotMatch(text, /(^|\n)Hi [A-Z]/, `${item.file}: no Hi intro`);
    assert.ok(FOOTER_AT(text) > 0, `${item.file}: sign-off`);
  }
});
