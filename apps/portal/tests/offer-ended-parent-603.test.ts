import assert from "node:assert/strict";
import test from "node:test";
import { MAIL_SAMPLES } from "../scripts/mail-samples";

/*
 * R3.1 spec 8.1 (issue #603): offer ended, to the linked parent, two versions, read from the preview samples. The send (once per parent, with email 25) is tested in
 * email-event-mails.test.ts; the preview bundle (manifest, attachments) is checked by .agent/skills/fxp-email-r3-verify/check-bundle.mjs.
 */
const sample = (file: string) => MAIL_SAMPLES.find(item => item.file === `${file}.html`)!;
const headline = (file: string) => (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(sample(file).mail.html)?.[1] ?? "").replace(/&#39;/g, "'").trim();
const label = (file: string) => /<(?:p|div|span)[^>]*C9A050[^>]*>([^<]+)</i.exec(sample(file).mail.html)?.[1]?.trim();

test("8.1 reopen allowed: label, headline, body word for word, one button OPEN YOUR PARENT PAGE", () => {
  const { mail, to, off } = sample("8-1-offer-ended-parent");
  assert.equal(to, "parent"); assert.ok(!off);
  assert.match(label("8-1-offer-ended-parent") ?? "", /^offer ended$/i);
  assert.equal(headline("8-1-offer-ended-parent"), "Christian's offer has ended.");
  assert.ok(mail.text.includes("The place held in Christian's Acceptance Letter ended on 30/11/2026. Christian can ask to reopen it once from their portal. If they do, the place and price are held until 23:59 the next day, Christian's time (Lisbon)."), mail.text);
  assert.ok(mail.text.includes("Open your parent page: http://localhost:3000/parent"));
  assert.equal((mail.html.match(/display:\s*inline-block/gi) ?? []).length, 1, "one button");
  assert.doesNotMatch(mail.text, /Europe\/|time zone/);
});

test("8.1 no reopen: the same label and headline, the team's address, no button", () => {
  const { mail } = sample("8-1-offer-ended-parent-no-reopen");
  assert.equal(headline("8-1-offer-ended-parent-no-reopen"), "Christian's offer has ended.");
  assert.ok(mail.text.includes("The place held in Christian's Acceptance Letter ended on 02/12/2026. It can't be reopened from the portal. To talk about Christian's place, email onboarding@futxperform.com."), mail.text);
  assert.doesNotMatch(mail.text, /Open your parent page|reopen it once/i);
  assert.equal((mail.html.match(/display:\s*inline-block/gi) ?? []).length, 0, "no button");
});

test("the sample player is Christian Pecson in Lisbon with neutral example.test addresses", () => {
  for (const item of MAIL_SAMPLES.filter(item => item.to === "player" || item.to === "parent" || item.to === "payer")) assert.match(item.mail.to ?? "x@example.test", /@example\.test$/, item.file);
  assert.ok(MAIL_SAMPLES.some(item => item.mail.text.includes("Christian")));
  assert.ok(!MAIL_SAMPLES.some(item => !item.file.startsWith("z-") && /\bAna\b|Silva/.test(item.mail.text)));
});
