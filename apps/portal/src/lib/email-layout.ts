import { PRIVACY_TITLE, PRIVACY_URL } from "./privacy";
import { FOOTER_LEGAL_LINE_DEFAULT } from "./r3-settings";

/**
 * Issue #337 (PRD "Email redesign (Black Card)", PR A): the ONE look of every portal email, player, parent, payer, partner and staff. It replaces the light staff layout of plan 0069
 * and the dark player layout of issue #177. A black page in light and dark mode (`color-scheme: dark`, so clients do not invert it), a 600 px column with an Outlook `mso` wrapper,
 * the round mark and the brand name, a short gold rule, a small gold label, a Georgia headline, Arial body text, one gold outline button (a VML rectangle in Outlook), an optional
 * summary table, the sign-off "The FUTXPERFORM Team" and the footer: the support address, the two legal lines (one setting, issue #600) and the Privacy Policy. Staff emails (`staff: true`) have no sign-off
 * and no support line. Inline styles only: no `<style>` block, no web font.
 *
 * Every block carries its HTML and its plain-text line, so `renderEmail` writes both parts from the same blocks: the text part has every link, amount, reference and date of the HTML
 * part (tests/mail-text-parity.test.ts). Every block helper escapes the text and the link it is given; the only raw HTML the layout accepts is the output of these helpers.
 */

/** Escapes the five characters that matter in HTML text and in a double-quoted attribute. */
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);

/** The brand name as the emails write it: header, `<title>` and the logo's alt text. */
export const EMAIL_BRAND = "FUTXPERFORM";
/** The sign-off of every email except the staff ones. */
export const EMAIL_SIGN_OFF = "The FUTXPERFORM Team";
/** Issue #337, decision 2: support in the emails is this address only (no WhatsApp link). */
export const EMAIL_SUPPORT_ADDRESS = "onboarding@futxperform.com";
export const EMAIL_SUPPORT_LINE = `Questions about the portal? ${EMAIL_SUPPORT_ADDRESS}`;

/** The Black Card colours (the design file docs/references/FXP Emails Black Card Preview (1).html). Shared with the GHL template (docs/email/README.md). */
export const BLACK_CARD_COLOR = {
  page: "#000000", gold: "#C9A050", headline: "#F2F4F3", body: "#B9C6CA", note: "#7F8F94", rule: "#1F2A2E", brand: "#9FB0B5", footer: "#6F7F84",
} as const;
const color = BLACK_CARD_COLOR;
const SERIF = "Georgia,'Times New Roman',serif", SANS = "Arial,Helvetica,sans-serif";

/**
 * A person-supplied value (first name, contact) on one line. Line breaks (CR, LF, U+2028, U+2029) become a space; `<` and `>` stay, because every block helper escapes them, so
 * `<b>Ana</b>` shows as those characters, never as markup. A subject that carries a name uses it too, so the name cannot add a header line.
 */
export const bodyLine = (value: string) => value.replace(/[\r\n\u2028\u2029]+/g, " ").trim();

/** Where the logo lives: `public/email/futxperform-logo.png`, a 128 px PNG shown at 56 px (WebP does not show in Outlook desktop and some others). */
export const EMAIL_LOGO_PATH = "/email/futxperform-logo.png";

/** The logo's absolute address on the portal that sent the mail, taken from a link the mail already carries (always built from APP_URL). */
export const emailLogoUrl = (link: string) => new URL(EMAIL_LOGO_PATH, new URL(link).origin).href;

/** One block of the card: safe HTML and its plain-text line. Only the helpers below make one. */
export type EmailBlock = { readonly html: string; readonly text: string };
const block = (html: string, text: string): EmailBlock => ({ html, text });

const para = (style: string, inner: string) => `<p style="margin:16px auto 0;max-width:440px;${style}">${inner}</p>`;
const bodyStyle = `font-family:${SANS};font-size:16px;line-height:27px;color:${color.body}`;
const noteStyle = `font-family:${SANS};font-size:12px;line-height:20px;color:${color.note}`;

/** A body paragraph. */
export const emailParagraph = (value: string) => block(para(bodyStyle, escapeHtml(value)), value);

/** Small grey text under the button or the summary: link life, safety and help lines. */
export const emailNote = (value: string) => block(para(`margin-top:24px;${noteStyle}`, escapeHtml(value)), value);

/**
 * The one gold button of an email: a gold outline box, as a VML rectangle in Outlook desktop (so it keeps its box there) and a link elsewhere. `textLabel` is the label before the link in
 * the text part, when it must differ (the staff reset keeps the words `password:` out of the text).
 */
export const emailButton = (href: string, label: string, textLabel = label) => block(
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:40px auto 0"><tr><td style="border:1px solid ${color.gold}">`
  + `<!--[if mso]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" href="${escapeHtml(href)}" style="height:52px;v-text-anchor:middle;width:300px;" strokecolor="${color.gold}" fill="false"><center style="color:${color.gold};font-family:Arial,sans-serif;font-size:12px;letter-spacing:4px;">${escapeHtml(label.toUpperCase())}</center></v:rect><![endif]-->`
  + `<!--[if !mso]><!--><a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:18px 40px;font-family:${SANS};font-size:12px;letter-spacing:4px;text-transform:uppercase;color:${color.gold};text-decoration:none">${escapeHtml(label)}</a><!--<![endif]-->`
  + `</td></tr></table>`,
  `${textLabel}: ${href}`,
);

/** A secondary link on its own line under the button, in gold. */
export const emailLink = (href: string, label: string) => block(
  `<p style="margin:24px 0 0;font-family:${SANS};font-size:13px;line-height:20px;letter-spacing:1px"><a href="${escapeHtml(href)}" target="_blank" style="color:${color.gold};text-decoration:underline">${escapeHtml(label)}</a></p>`,
  `${label}: ${href}`,
);

/** A summary row: label, value, and `gold` for the one value to stand out (the deadline, the amount the closer entered). */
export type EmailRow = readonly [label: string, value: string, gold?: boolean];
/** The summary table: thin rules, small capital labels on the left and values on the right. */
export const emailRows = (rows: readonly EmailRow[]) => block(
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:56px;border-top:1px solid ${color.rule};border-collapse:collapse">`
  + rows.map(([label, value, gold]) => `<tr>`
    + `<td align="left" valign="top" style="padding:18px 12px 18px 0;border-bottom:1px solid ${color.rule};font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:2px;text-transform:uppercase;color:${color.note}">${escapeHtml(label)}</td>`
    + `<td align="right" valign="top" style="padding:18px 0;border-bottom:1px solid ${color.rule};font-family:${SANS};font-size:14px;line-height:18px;color:${gold ? color.gold : color.headline}">${escapeHtml(value)}</td>`
    + `</tr>`).join("")
  + `</table>`,
  rows.map(([label, value]) => `${label}: ${value}`).join("\n"),
);

/** Numbered steps (You're in: what to do now), 01, 02, 03 in gold serif. */
export const emailSteps = (items: readonly string[]) => block(
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:56px;border-top:1px solid ${color.rule};border-collapse:collapse">`
  + items.map((item, index) => `<tr>`
    + `<td valign="top" width="44" style="padding:18px 0;border-bottom:1px solid ${color.rule};font-family:${SERIF};font-size:18px;line-height:24px;color:${color.gold}">${String(index + 1).padStart(2, "0")}</td>`
    + `<td align="left" style="padding:18px 0;border-bottom:1px solid ${color.rule};font-family:${SANS};font-size:15px;line-height:24px;color:${color.headline}">${escapeHtml(item)}</td>`
    + `</tr>`).join("")
  + `</table>`,
  items.map((item, index) => `${String(index + 1).padStart(2, "0")}. ${item}`).join("\n"),
);

/** What an email says: the preheader, the small gold label (left out on the emails the design does not show), the headline and the blocks. `staff`: no sign-off, no support line. */
export type EmailDoc = { preheader: string; logoUrl: string; label?: string; headline: string; blocks: readonly EmailBlock[]; staff?: boolean; legalLine?: string };

/**
 * Issue #600 (R3 3.2): the legal lines of every footer come from one value, the `email_footer_legal_line` setting (`FOOTER_LEGAL_LINE_DEFAULT` until it is changed). The layout is pure:
 * it prints `doc.legalLine`, else the default, so previews and tests show the spec footer. The mailer reads the setting when it sends and calls `withLegalLine`.
 */
const legalHtml = (line: string) => line.split("\n").map(escapeHtml).join("<br>");
const footerHtml = (staff: boolean | undefined, legal: string) => [
  ...(staff ? [] : [`Questions about the portal? <a href="mailto:${EMAIL_SUPPORT_ADDRESS}" style="color:${color.brand};text-decoration:underline">${EMAIL_SUPPORT_ADDRESS}</a><br>`]),
  legalHtml(legal), ` &nbsp;&middot;&nbsp; <a href="${PRIVACY_URL}" target="_blank" style="color:${color.footer};text-decoration:underline">${PRIVACY_TITLE}</a>`,
].join("");
const footerText = (legal: string) => `${legal} · ${PRIVACY_TITLE}: ${PRIVACY_URL}`;
const swapLast = (whole: string, from: string, to: string) => { const at = whole.lastIndexOf(from); return at < 0 ? whole : whole.slice(0, at) + to + whole.slice(at + from.length); };
/** An email as `renderEmail` made it, with the footer's legal lines replaced by the configured ones. The same text gives the same email back. */
export const withLegalLine = <T extends { html: string; text: string }>(mail: T, legalLine: string): T => legalLine === FOOTER_LEGAL_LINE_DEFAULT ? mail
  : { ...mail, html: swapLast(mail.html, legalHtml(FOOTER_LEGAL_LINE_DEFAULT), legalHtml(legalLine)), text: swapLast(mail.text, footerText(FOOTER_LEGAL_LINE_DEFAULT), footerText(legalLine)) };

const rule = (width: number, colour: string, margin: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:${margin}"><tr><td width="${width}" height="1" bgcolor="${colour}" style="width:${width}px;height:1px;font-size:0;line-height:0;background-color:${colour}">&nbsp;</td></tr></table>`;

/** The full HTML document of an email. */
export function emailLayout(doc: EmailDoc): string {
  const footer = footerHtml(doc.staff, doc.legalLine ?? FOOTER_LEGAL_LINE_DEFAULT);
  return `<!doctype html><html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting">`
    + `<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${EMAIL_BRAND}</title></head>`
    + `<body style="margin:0;padding:0;background-color:${color.page};color-scheme:dark">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(doc.preheader)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${color.page}" style="background-color:${color.page};width:100%"><tr><td align="center" style="padding:0">`
    + `<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">`
    + `<tr><td align="center" bgcolor="${color.page}" style="background-color:${color.page};padding:56px 28px 44px;text-align:center">`
    + `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto"><tr><td align="center">`
    + `<img src="${escapeHtml(doc.logoUrl)}" width="56" height="56" alt="${EMAIL_BRAND}" style="display:block;width:56px;height:56px;border:0;outline:none;text-decoration:none;font-family:${SANS};font-size:11px;color:${color.brand}"></td></tr>`
    + `<tr><td align="center" style="padding-top:20px;font-family:${SANS};font-size:11px;letter-spacing:6px;color:${color.brand}">${EMAIL_BRAND}</td></tr></table>`
    + rule(40, color.gold, "40px auto 44px")
    + (doc.label ? `<div style="font-family:${SANS};font-size:11px;letter-spacing:4px;color:${color.gold};text-transform:uppercase">${escapeHtml(doc.label)}</div>` : "")
    + `<h1 style="margin:${doc.label ? 18 : 0}px 0 0;font-family:${SERIF};font-weight:normal;font-size:32px;line-height:40px;color:${color.headline}">${escapeHtml(doc.headline)}</h1>`
    + `<div style="margin-top:8px">${doc.blocks.map(item => item.html).join("")}</div>`
    + (doc.staff ? "" : `<div style="margin-top:56px;font-family:${SERIF};font-size:20px;color:${color.headline}">${EMAIL_SIGN_OFF}</div>`)
    + rule(40, color.rule, "56px auto 24px")
    + `<p style="margin:0;font-family:${SANS};font-size:12px;line-height:20px;color:${color.footer}">${footer}</p>`
    + `</td></tr></table>`
    + `<!--[if mso]></td></tr></table><![endif]-->`
    + `</td></tr></table></body></html>`;
}

/** The plain-text part, from the same blocks: the headline, each block's line, the sign-off and the footer (support address, the legal lines and the Privacy Policy link, three lines). */
export function emailText(doc: EmailDoc): string {
  return [
    doc.headline, ...doc.blocks.map(item => item.text), ...(doc.staff ? [] : [EMAIL_SIGN_OFF]),
    `${doc.staff ? "" : `${EMAIL_SUPPORT_LINE}\n`}${footerText(doc.legalLine ?? FOOTER_LEGAL_LINE_DEFAULT)}`,
  ].join("\n\n");
}

/** Both parts of an email. */
export const renderEmail = (doc: EmailDoc) => ({ html: emailLayout(doc), text: emailText(doc) });
