import assert from "node:assert/strict";
import test from "node:test";
import { EMAIL_SIGN_OFF, EMAIL_SUPPORT_ADDRESS, EMAIL_SUPPORT_LINE } from "../src/lib/email-layout";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { FOOTER_LEGAL_LINE_DEFAULT } from "../src/lib/r3-settings";

/*
 * Issue #337 (PRD section 7, acceptance criteria 1, 2, 9, 10, 11 and 12 of PR A): every email in the preview list, every variant. The list is the one `mail:preview` writes.
 */

const LOGO = "/email/futxperform-logo.png";
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map(match => match[1]!.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'"));
const decode = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&middot;/g, "·").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const facts = (value: string) => [
  ...value.matchAll(/€[\d,]+\.\d{2}/g), ...value.matchAll(/\bFXP-[A-Z0-9]{6}\b/g), ...value.matchAll(/\bINV-\d+\b/g), ...value.matchAll(/\b\d{2}\/\d{2}\/\d{4}\b/g),
].map(match => match[0]);

test("the preview list covers every design email that exists today (01 to 26, 28 to 34) and the emails the design does not show", () => {
  const designs = new Set(MAIL_SAMPLES.map(sample => sample.design).filter(Boolean));
  for (const number of ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "28", "29", "30", "31", "32", "33", "34"]) assert.ok(designs.has(number), number);
  assert.ok(MAIL_SAMPLES.filter(sample => sample.design === null).length >= 20, "not-in-design emails are in the list too");
  assert.equal(new Set(MAIL_SAMPLES.map(sample => sample.file)).size, MAIL_SAMPLES.length, "one file per sample");
});

for (const sample of MAIL_SAMPLES) {
  const { html, text, subject } = sample.mail;
  test(`${sample.file}: Black Card document, text parity, no WhatsApp link`, () => {
    // Criterion 2: black in light and dark mode, inline styles only, no web font, a 600 px column with an Outlook wrapper.
    assert.ok(html.startsWith("<!doctype html>") && html.includes('<meta name="color-scheme" content="dark">') && html.includes("background-color:#000000"));
    assert.ok(html.includes("max-width:600px") && html.includes('<!--[if mso]><table role="presentation" width="600"'));
    assert.doesNotMatch(html, /<style|<script|<link |@import|fonts\.googleapis/i);
    assert.ok(html.includes("Georgia,'Times New Roman',serif") && html.includes("Arial,Helvetica,sans-serif"));
    assert.equal((html.match(/<h1 /g) ?? []).length, 1, "one headline");

    // Criterion 10: no wa.me link and no WhatsApp support line, in either part.
    assert.doesNotMatch(html + text, /wa\.me|whatsapp/i);

    // Criterion 11: every link of the HTML (not the logo) is in the text; mailto: by its address.
    for (const href of hrefs(html)) {
      if (href.endsWith(LOGO)) continue;
      assert.ok(text.includes(href.startsWith("mailto:") ? href.slice(7) : href), `text has ${href}`);
    }
    assert.ok(!hrefs(html).includes("#"), "no placeholder link");
    // ... every amount, reference, date and deadline of the HTML is in the text.
    for (const fact of facts(decode(html))) assert.ok(text.includes(fact), `text has ${fact}`);
    // ... the attachment line when there is an attachment.
    if (sample.mail.attachments?.length) assert.match(text, /attached/);

    // The sign-off and the support address: every email but the staff ones (criterion 1).
    if (sample.to === "staff") {
      assert.ok(!text.includes(EMAIL_SUPPORT_LINE) && !html.includes(EMAIL_SUPPORT_ADDRESS) && !html.includes(EMAIL_SIGN_OFF) && !text.includes(EMAIL_SIGN_OFF), "staff: no sign-off, no support line");
      // Criterion 12: no amounts, references or file names in a staff subject.
      assert.doesNotMatch(subject, /€|\d+\.\d{2}|FXP-|INV-|\.pdf/i);
    } else {
      assert.ok(text.includes(EMAIL_SUPPORT_LINE) && html.includes(`href="mailto:${EMAIL_SUPPORT_ADDRESS}"`), "support address in both parts");
      assert.ok(html.includes(`>${EMAIL_SIGN_OFF}</div>`) && text.includes(EMAIL_SIGN_OFF));
    }
    // Issue #600 (R3 3.2): the legal lines of every footer, staff emails too, come from the one setting value.
    assert.ok(text.includes(`${FOOTER_LEGAL_LINE_DEFAULT} · Privacy Policy: https://futxperform.com/pages/privacy-policy`) && html.includes(FOOTER_LEGAL_LINE_DEFAULT.replace("\n", "<br>")));

    // Criterion 9: a subject is one line; person-supplied markup is escaped in the body.
    assert.doesNotMatch(subject, /[\r\n\u2028\u2029]/);
    assert.doesNotMatch(html, /<b>Ana<\/b>|<img src=x|<script>alert/);
  });
}

test("a name with line breaks and markup: one line in the subject, escaped in the body", () => {
  const letter = MAIL_SAMPLES.find(sample => sample.file === "z-hostile-letter.html")!.mail;
  assert.equal(letter.subject, "<b>Ana</b>, your FUTXPERFORM Acceptance Letter");
  assert.ok(letter.html.includes("&lt;b&gt;Ana&lt;/b&gt;, you&#39;ve been accepted."));
  const approval = MAIL_SAMPLES.find(sample => sample.file === "z-hostile-approval.html")!.mail;
  assert.doesNotMatch(approval.subject, /[\r\n]/);
  assert.ok(approval.subject.startsWith("New registration to review: <img src=x onerror=alert(1)> O'Neil & \"Sons\" Bcc: x@y.test"));
  assert.ok(approval.html.includes("&lt;img src=x onerror=alert(1)&gt;") && approval.html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; Casey"));
});
