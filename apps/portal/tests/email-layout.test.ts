import assert from "node:assert/strict";
import test from "node:test";
import { tokens } from "@fxp/design-system/tokens";
import { EMAIL_BRAND, bodyLine, emailButton, emailLayout, emailLink, emailLogoUrl, emailNote, emailParagraph, emailRows, escapeHtml } from "../src/lib/email-layout";
import { STAFF_INVITE_SECONDS, STAFF_INVITE_SUBJECT, STAFF_RESET_SECONDS, STAFF_RESET_SUBJECT, staffAuthMail } from "../src/lib/staff-auth-mail";

const hostile = `<b>"x" & y</b>`, escaped = "&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;";

test("the layout is a light-only document: canvas, white 560 px card with border and radius, the logo from the link's origin with alt text, the preheader escaped", () => {
  const html = emailLayout({ preheader: hostile, logoUrl: emailLogoUrl("https://portal.example/pay/abc?x=1"), blocks: [emailParagraph("Hello")] });
  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes('<meta name="color-scheme" content="light">') && html.includes('<meta name="supported-color-schemes" content="light">'));
  assert.ok(html.includes(`background-color:${tokens.color.canvas}`) && html.includes(`background-color:${tokens.color.surface}`));
  assert.ok(html.includes("max-width:560px") && html.includes(`border:1px solid ${tokens.color.border}`) && html.includes("border-radius:24px"));
  assert.ok(html.includes('src="https://portal.example/email/futxperform-logo.png"') && html.includes('alt="FUTXPERFORM"') && html.includes('width="64"'));
  const logo = /<img [^>]*>/.exec(html)![0];
  assert.ok(!logo.includes('height="64"') && !/[;"]width:64px|[;"]height:64px/.test(logo) && logo.includes("max-height:64px") && logo.includes("width:auto"),
    "no fixed 64 px box, so the alt text is not clipped with images off; max-height keeps the loaded logo at 64 px");
  assert.ok(logo.includes(`color:${tokens.color.text}`) && logo.includes("font-size:16px"), "the alt text is styled");
  assert.ok(html.includes(`>${EMAIL_BRAND}</p>`) && EMAIL_BRAND === "FUTXPERFORM" && !/Fut x Perform|FutXPerform/.test(html), "footer and title in the brand spelling (FUTXPERFORM)");
  assert.ok(html.includes(escaped) && !html.includes(hostile), "the preheader is escaped");
  assert.doesNotMatch(html, /<style|<script|<link /i, "inline styles only, no web font");
  assert.equal(emailLogoUrl("http://localhost:3000/accept-invite?token=t"), "http://localhost:3000/email/futxperform-logo.png");
});

test("the button is gold with dark text and a 12 px radius; every helper escapes its text and its link", () => {
  const button = emailButton(`https://p.example/a?b=1&c="2"`, hostile).html;
  assert.ok(button.includes("#cda249") && button.includes("#211a0c") && button.includes("border-radius:12px") && button.includes("font-weight:700"));
  assert.ok(button.includes('href="https://p.example/a?b=1&amp;c=&quot;2&quot;"') && button.includes(escaped));
  const link = emailLink(`https://p.example/"x"`, hostile).html;
  assert.ok(link.includes(tokens.color.accent) && link.includes('href="https://p.example/&quot;x&quot;"') && link.includes(escaped));
  for (const html of [emailParagraph(hostile).html, emailNote(hostile).html]) assert.ok(html.includes(escaped) && !html.includes(hostile));
  assert.ok(emailNote("x").html.includes(tokens.color.muted));
  const rows = emailRows([[hostile, hostile], ["Program", "VSL"]]).html;
  assert.equal(rows.split(escaped).length - 1, 2, "label and value escaped");
  assert.ok(!rows.includes(hostile) && rows.includes(tokens.color.textSecondary) && rows.includes(">VSL<"));
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});

test("staff invite and reset: subjects unchanged, the agreed wording, an HTML part on the layout with the button to the link, the lifetimes, never a password", () => {
  assert.deepEqual([STAFF_INVITE_SECONDS, STAFF_RESET_SECONDS], [7 * 86400, 3600]);
  const inviteLink = "https://portal.example/accept-invite?token=abc", resetLink = "https://portal.example/reset-password?token=abc";
  const invite = staffAuthMail({ kind: "invite", link: inviteLink }), reset = staffAuthMail({ kind: "reset", link: resetLink });
  assert.equal(invite.subject, STAFF_INVITE_SUBJECT); assert.equal(invite.subject, "Activate your FUTXPERFORM account");
  assert.equal(reset.subject, STAFF_RESET_SUBJECT); assert.equal(reset.subject, "Reset your FUTXPERFORM password");
  assert.equal(invite.text, [
    "You have been invited to the FUTXPERFORM portal. Activate your account to sign in.",
    `Activate account: ${inviteLink}`,
    "This link works once and expires in 7 days.",
    "If you did not expect this message, you can ignore it.",
  ].join("\n\n"));
  assert.equal(reset.text, [
    "Someone asked to reset the password of your FUTXPERFORM account.",
    `Reset password here: ${resetLink}`,
    "This link works once and expires in 1 hour.",
    "If you did not ask for this, you can ignore this message. Nothing changes until the link is used.",
  ].join("\n\n"));
  for (const [mail, link, label] of [[invite, inviteLink, "Activate account"], [reset, resetLink, "Reset password"]] as const) {
    for (const sentence of mail.text.split("\n\n").filter(line => !line.includes(link))) assert.ok(mail.html.includes(sentence), sentence);
    assert.ok(mail.html.includes(`href="${link}"`) && mail.html.includes(`>${label}</a>`) && mail.html.includes("https://portal.example/email/futxperform-logo.png"));
    assert.doesNotMatch(mail.text + mail.html, /password\s*:|your password is|temporary/i);
    assert.ok(!("attachments" in mail));
  }
});

test("bodyLine puts a person-supplied value on one line and keeps its angle brackets, which the block helpers then escape", () => {
  assert.equal(bodyLine("  <b>Ana</b>\r\n Bcc: x@y.test  "), "<b>Ana</b> Bcc: x@y.test");
  assert.equal(emailParagraph(`Hi ${bodyLine("<b>Ana</b>")},`).html.includes("Hi &lt;b&gt;Ana&lt;/b&gt;,"), true);
});
