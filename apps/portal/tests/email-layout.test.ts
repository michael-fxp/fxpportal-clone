import assert from "node:assert/strict";
import test from "node:test";
import * as layout from "../src/lib/email-layout";
import { BLACK_CARD_COLOR, EMAIL_BRAND, bodyLine, emailButton, emailLayout, emailLink, emailLogoUrl, emailNote, emailParagraph, emailRows, emailSteps, emailText, escapeHtml, renderEmail } from "../src/lib/email-layout";
import { STAFF_INVITE_SECONDS, STAFF_INVITE_SUBJECT, STAFF_RESET_SECONDS, STAFF_RESET_SUBJECT, staffAuthMail } from "../src/lib/staff-auth-mail";

const hostile = `<b>"x" & y</b>`, escaped = "&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;";
const doc = { preheader: hostile, logoUrl: emailLogoUrl("https://portal.example/pay/abc?x=1"), label: "Payment", headline: "Your payment page is ready.", blocks: [emailParagraph("Hello")] };

test("issue #337: one Black Card layout, no second one, no WhatsApp helper", () => {
  for (const gone of ["brandEmailLayout", "brandParagraph", "brandButton", "brandNote", "brandLink", "emailSummaryCard", "emailStepList", "supportWhatsappUrl", "WHATSAPP_SUPPORT_LABEL", "BRAND_EMAIL_COLOR"])
    assert.equal(gone in layout, false, gone);
});

test("the layout: black in light and dark mode, 600 px with an Outlook wrapper, the mark and brand name, gold rule and label, Georgia headline, sign-off and footer", () => {
  const html = emailLayout(doc);
  assert.ok(html.startsWith("<!doctype html>") && html.includes('xmlns:v="urn:schemas-microsoft-com:vml"'));
  assert.ok(html.includes('<meta name="color-scheme" content="dark">') && html.includes('<meta name="supported-color-schemes" content="dark">') && html.includes("color-scheme:dark"));
  assert.ok(html.includes(`bgcolor="${BLACK_CARD_COLOR.page}"`) && html.includes("background-color:#000000") && html.includes("max-width:600px"));
  assert.ok(html.includes('<!--[if mso]><table role="presentation" width="600"') && html.includes("<!--[if mso]></td></tr></table><![endif]-->"));
  assert.ok(html.includes('src="https://portal.example/email/futxperform-logo.png"') && html.includes(`alt="${EMAIL_BRAND}"`) && html.includes('width="56"'));
  assert.ok(html.includes(`letter-spacing:6px;color:${BLACK_CARD_COLOR.brand}">FUTXPERFORM</td>`));
  assert.ok(html.includes(`background-color:${BLACK_CARD_COLOR.gold}`), "the short gold rule");
  assert.ok(html.includes("text-transform:uppercase\">Payment</div>"), "the gold label");
  assert.match(html, /<h1 style="[^"]*font-family:Georgia,'Times New Roman',serif;font-weight:normal[^"]*">Your payment page is ready\.<\/h1>/);
  assert.ok(html.includes(">The FUTXPERFORM Team</div>"));
  assert.ok(html.includes('Questions about the portal? <a href="mailto:onboarding@futxperform.com"') && html.includes("FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U<br>20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus"));
  assert.ok(html.includes('href="https://futxperform.com/pages/privacy-policy"') && html.includes(">Privacy Policy</a>"));
  assert.ok(html.includes(escaped) && !html.includes(hostile), "the preheader is escaped");
  assert.doesNotMatch(html, /<style|<script|<link /i, "inline styles only, no web font");
  assert.doesNotMatch(html, /wa\.me|whatsapp/i);
});

test("the staff layout: the same card, no sign-off and no support line; the label is optional", () => {
  const html = emailLayout({ ...doc, staff: true, label: undefined }), text = emailText({ ...doc, staff: true });
  assert.ok(!html.includes("The FUTXPERFORM Team") && !html.includes("onboarding@futxperform.com") && !html.includes("text-transform:uppercase\">"));
  assert.ok(html.includes("FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U<br>20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus") && html.includes(">Privacy Policy</a>") && html.includes("background-color:#000000"));
  assert.ok(!text.includes("The FUTXPERFORM Team") && !text.includes("onboarding@futxperform.com"));
});

test("the text part comes from the same blocks: headline, each block, sign-off, support line, company line and Privacy Policy link", () => {
  const parts = renderEmail({ ...doc, blocks: [emailParagraph("Pay now."), emailButton("https://p.example/pay", "Open your payment page"), emailNote("Expires in 24 hours."), emailRows([["Amount", "€2,500.00"], ["Pay before", "30/11/2026", true]]), emailSteps(["One", "Two"]), emailLink("https://p.example/guide", "Open the Welcome Guide")] });
  assert.equal(parts.text, [
    "Your payment page is ready.", "Pay now.", "Open your payment page: https://p.example/pay", "Expires in 24 hours.", "Amount: €2,500.00\nPay before: 30/11/2026", "01. One\n02. Two",
    "Open the Welcome Guide: https://p.example/guide", "The FUTXPERFORM Team", "Questions about the portal? onboarding@futxperform.com\nFUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus · Privacy Policy: https://futxperform.com/pages/privacy-policy",
  ].join("\n\n"));
});

test("the button is a gold outline (a VML rectangle in Outlook); every helper escapes its text and its link", () => {
  const button = emailButton(`https://p.example/a?b=1&c="2"`, hostile);
  assert.ok(button.html.includes(`border:1px solid ${BLACK_CARD_COLOR.gold}`) && button.html.includes("<v:rect") && button.html.includes('fill="false"') && button.html.includes("<!--[if !mso]><!-->"));
  assert.equal((button.html.match(/href="https:\/\/p\.example\/a\?b=1&amp;c=&quot;2&quot;"/g) ?? []).length, 2, "the VML and the link both point at the escaped address");
  assert.ok(button.html.includes(escaped) && !button.html.includes(hostile));
  assert.equal(emailButton("https://p.example/r", "Reset your password", "Reset your password here").text, "Reset your password here: https://p.example/r");
  const link = emailLink(`https://p.example/"x"`, hostile).html;
  assert.ok(link.includes(BLACK_CARD_COLOR.gold) && link.includes('href="https://p.example/&quot;x&quot;"') && link.includes(escaped));
  for (const html of [emailParagraph(hostile).html, emailNote(hostile).html, emailSteps([hostile]).html]) assert.ok(html.includes(escaped) && !html.includes(hostile));
  const rows = emailRows([[hostile, hostile], ["Place held until", "30/11/2026", true]]).html;
  assert.equal(rows.split(escaped).length - 1, 2, "label and value escaped");
  assert.ok(!rows.includes(hostile) && rows.includes(`color:${BLACK_CARD_COLOR.gold}">30/11/2026<`), "the gold value");
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});

test("staff invite and reset (designs 33 and 34): the design subjects and wording, the staff card, the lifetimes, never a password", () => {
  assert.deepEqual([STAFF_INVITE_SECONDS, STAFF_RESET_SECONDS], [7 * 86400, 3600]);
  const inviteLink = "https://portal.example/accept-invite?token=abc", resetLink = "https://portal.example/reset-password?token=abc";
  const invite = staffAuthMail({ kind: "invite", link: inviteLink }), reset = staffAuthMail({ kind: "reset", link: resetLink });
  assert.equal(invite.subject, STAFF_INVITE_SUBJECT); assert.equal(invite.subject, "You've been invited to the FUTXPERFORM portal");
  assert.equal(reset.subject, STAFF_RESET_SUBJECT); assert.equal(reset.subject, "Reset your FUTXPERFORM password");
  assert.equal(invite.text, [
    "You've been invited to the portal.", "Activate your account to sign in to the FUTXPERFORM portal.", `Activate your account: ${inviteLink}`,
    "This link works once and expires in 7 days. If you did not expect this message, you can ignore it.", "FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus · Privacy Policy: https://futxperform.com/pages/privacy-policy",
  ].join("\n\n"));
  assert.equal(reset.text, [
    "Reset your password.", "Someone asked to reset the password for your FUTXPERFORM account.", `Reset your password here: ${resetLink}`,
    "This link works once and expires in 1 hour. If you did not ask for this, ignore this email. Nothing changes until the link is used.", "FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus · Privacy Policy: https://futxperform.com/pages/privacy-policy",
  ].join("\n\n"));
  for (const [mail, link, label, eyebrow] of [[invite, inviteLink, "Activate your account", "Team access"], [reset, resetLink, "Reset your password", "Password reset"]] as const) {
    assert.ok(mail.html.includes(`href="${link}"`) && mail.html.includes(`>${label}</a>`) && mail.html.includes(`>${eyebrow}</div>`) && !mail.html.includes("The FUTXPERFORM Team"));
    assert.doesNotMatch(mail.text + mail.html, /password\s*:|your password is|temporary/i);
    assert.ok(!("attachments" in mail));
  }
});

test("bodyLine puts a person-supplied value on one line and keeps its angle brackets, which the block helpers then escape", () => {
  assert.equal(bodyLine("  <b>Ana</b>\r\nBcc: x@y.test  "), "<b>Ana</b> Bcc: x@y.test");
  assert.equal(bodyLine("Ana\u2028Bcc:\u2029x"), "Ana Bcc: x");
  assert.equal(emailParagraph(`Hi ${bodyLine("<b>Ana</b>")},`).html.includes("Hi &lt;b&gt;Ana&lt;/b&gt;,"), true);
});

// Issue #600 (R3 3.2): one editable value for the legal lines of every footer.
test("the footer's legal lines are one value: the setting's default in the layout, the saved value after the mailer swaps it", async () => {
  const { FOOTER_LEGAL_LINE_DEFAULT } = await import("../src/lib/r3-settings");
  const { withLegalLine } = layout;
  const { withFooterSetting } = await import("../src/server/approval-notice-runtime");
  const moved = "FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n1 New Street, 3000 Limassol, Cyprus";
  const made = renderEmail(doc), customised = renderEmail({ ...doc, legalLine: moved });
  assert.ok(made.text.endsWith(`Questions about the portal? onboarding@futxperform.com\n${FOOTER_LEGAL_LINE_DEFAULT} · Privacy Policy: https://futxperform.com/pages/privacy-policy`));
  assert.deepEqual(withLegalLine(made, moved), customised, "the mailer's swap gives the same email as rendering with the value");
  assert.deepEqual(withLegalLine(made, FOOTER_LEGAL_LINE_DEFAULT), made);
  assert.ok(!customised.html.includes("Dimou") && customised.html.includes("1 New Street, 3000 Limassol, Cyprus &nbsp;&middot;") && customised.text.includes("1 New Street, 3000 Limassol, Cyprus · Privacy Policy"));
  const staff = renderEmail({ ...doc, staff: true });
  assert.ok(staff.text.endsWith(`${FOOTER_LEGAL_LINE_DEFAULT} · Privacy Policy: https://futxperform.com/pages/privacy-policy`) && !staff.text.includes("Questions about the portal?"), "staff: the legal lines, no support line");
  const sent: string[] = [];
  const mailer = withFooterSetting(async mail => { sent.push(mail.text); }, async () => moved);
  await mailer({ to: "a@example.test", subject: "s", ...made });
  assert.equal(sent[0], customised.text);
});
