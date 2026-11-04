import { tokens } from "@fxp/design-system/tokens";

/**
 * The one look every portal email shares (plan 0069): the FutXPerform logo on top of a white card on the grey canvas, a gold button, token colours, Inter with system fallbacks.
 * Pure and inline-styled: tables for layout, no `<style>` block, no web font, light only. Every block helper escapes the text and the link it is given; the only raw HTML
 * `emailLayout` accepts is the output of these helpers.
 */

/** Escapes the five characters that matter in HTML text and in a double-quoted attribute. */
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);

const color = tokens.color, font = tokens.typography.family;
/** The brand name as the mails write it: footer, `<title>` and the logo's alt text. */
export const EMAIL_BRAND = "FutXPerform";

/**
 * A person-supplied value (first name, contact) on one line for the body. Line breaks become a space; `<` and `>` stay, because every block helper escapes them, so
 * `<b>Ana</b>` shows as those characters, never as markup. None of these values goes into a header: the player mails' subjects are fixed and `to` is the address.
 */
export const bodyLine = (value: string) => value.replace(/[\r\n\u2028\u2029]+/g, " ").trim();

/** Where the logo lives: `public/email/futxperform-logo.png`, a 128 px PNG shown at 64 px (WebP does not show in Outlook desktop and some others).
 * Sized by `width="64"` (Outlook desktop) and `max-height:64px` with auto CSS size, not a fixed 64 px box: with images off the alt text then shows in full instead of clipped. */
export const EMAIL_LOGO_PATH = "/email/futxperform-logo.png";

/** The logo's absolute address on the portal that sent the mail, taken from a link the mail already carries (always built from APP_URL). */
export const emailLogoUrl = (link: string) => new URL(EMAIL_LOGO_PATH, new URL(link).origin).href;

/** One block of the card, already safe HTML. Only the helpers below make one. */
export type EmailBlock = { readonly html: string };
const block = (html: string): EmailBlock => ({ html });

/** A body paragraph. */
export const emailParagraph = (text: string) => block(`<p style="margin:0 0 16px;font-family:${escapeHtml(font)};font-size:15px;line-height:1.5;color:${color.text}">${escapeHtml(text)}</p>`);

/** The main call to action: a table button, so it keeps its gold background where padding on links is ignored. */
export const emailButton = (href: string, label: string) => block(
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;border-collapse:separate"><tr>`
  + `<td align="center" bgcolor="${color.action}" style="background-color:${color.action};border-radius:${tokens.radius.control}">`
  + `<a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:13px 24px;font-family:${escapeHtml(font)};font-size:15px;font-weight:700;line-height:1.2;color:${color.actionText};text-decoration:none;border-radius:${tokens.radius.control}">${escapeHtml(label)}</a>`
  + `</td></tr></table>`,
);

/** A secondary link on its own line, in the accent colour. */
export const emailLink = (href: string, label: string) => block(
  `<p style="margin:0 0 16px;font-family:${escapeHtml(font)};font-size:15px;line-height:1.5"><a href="${escapeHtml(href)}" target="_blank" style="color:${color.accent};font-weight:600;text-decoration:underline">${escapeHtml(label)}</a></p>`,
);

/** Small grey text: expiry, safety and help lines. */
export const emailNote = (text: string) => block(`<p style="margin:0 0 12px;font-family:${escapeHtml(font)};font-size:13px;line-height:1.5;color:${color.muted}">${escapeHtml(text)}</p>`);

/** A two-column list of labels and values (the approvers' notice). */
export const emailRows = (rows: readonly (readonly [string, string])[]) => block(
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border-collapse:collapse">`
  + rows.map(([label, value]) => `<tr>`
    + `<td valign="top" style="padding:8px 12px 8px 0;border-top:1px solid ${color.border};font-family:${escapeHtml(font)};font-size:14px;line-height:1.4;color:${color.textSecondary};width:42%">${escapeHtml(label)}</td>`
    + `<td valign="top" style="padding:8px 0;border-top:1px solid ${color.border};font-family:${escapeHtml(font)};font-size:14px;line-height:1.4;font-weight:600;color:${color.text}">${escapeHtml(value)}</td>`
    + `</tr>`).join("")
  + `</table>`,
);

/** The full HTML document of a mail: hidden preheader, grey canvas, centred 560 px white card with the logo on top, the blocks, and a muted footer line. */
export function emailLayout(input: { preheader: string; logoUrl: string; blocks: readonly EmailBlock[] }): string {
  const family = escapeHtml(font);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${EMAIL_BRAND}</title></head>`
    + `<body style="margin:0;padding:0;background-color:${color.canvas};color-scheme:light">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(input.preheader)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${color.canvas}" style="background-color:${color.canvas};width:100%"><tr><td align="center" style="padding:32px 12px">`
    + `<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${color.surface}" style="width:100%;max-width:560px;background-color:${color.surface};border:1px solid ${color.border};border-radius:${tokens.radius.card};border-collapse:separate">`
    + `<tr><td style="padding:32px 28px 16px;font-family:${family};color:${color.text}">`
    + `<img src="${escapeHtml(input.logoUrl)}" width="64" alt="${EMAIL_BRAND}" style="display:block;width:auto;height:auto;max-height:64px;margin:0 0 24px;border:0;outline:none;text-decoration:none;font-family:${family};font-size:16px;line-height:24px;font-weight:700;color:${color.text}">`
    + input.blocks.map(item => item.html).join("")
    + `</td></tr></table>`
    + `<!--[if mso]></td></tr></table><![endif]-->`
    + `<p style="margin:16px 0 0;font-family:${family};font-size:12px;line-height:1.5;color:${color.muted}">${EMAIL_BRAND}</p>`
    + `</td></tr></table></body></html>`;
}
