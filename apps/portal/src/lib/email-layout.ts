import { tokens } from "@fxp/design-system/tokens";
import { PRIVACY_PATH, PRIVACY_TITLE } from "./privacy";

/**
 * The one look every portal email shares (plan 0069): the FUTXPERFORM logo on top of a white card on the grey canvas, a gold button, token colours, Inter with system fallbacks.
 * Pure and inline-styled: tables for layout, no `<style>` block, no web font, light only. Staff mails use it; the player mails use `brandEmailLayout` (issue #177, below). Every block helper escapes the text and the link it is given; the only raw HTML
 * `emailLayout` accepts is the output of these helpers.
 */

/** Escapes the five characters that matter in HTML text and in a double-quoted attribute. */
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);

const color = tokens.color, font = tokens.typography.family;
/** The brand name as the mails write it: footer, `<title>` and the logo's alt text. */
export const EMAIL_BRAND = "FUTXPERFORM";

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

/**
 * Issue #279: the Privacy Policy link in every email footer. The portal origin is the logo's (every mail's logo URL is absolute on the portal, `emailLogoUrl`); without a usable
 * origin the line is left out.
 */
export function emailPrivacyUrl(logoUrl: string): string | null {
  try { const origin = new URL(logoUrl).origin; return origin && origin !== "null" ? new URL(PRIVACY_PATH, origin).href : null; } catch { return null; }
}
const privacyFooter = (logoUrl: string, style: string, linkColor: string) => {
  const href = emailPrivacyUrl(logoUrl);
  return href ? `<p style="${style}"><a href="${escapeHtml(href)}" target="_blank" style="color:${linkColor};text-decoration:underline">${PRIVACY_TITLE}</a></p>` : "";
};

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
    + privacyFooter(input.logoUrl, `margin:4px 0 0;font-family:${family};font-size:12px;line-height:1.5;color:${color.muted}`, color.muted)
    + `</td></tr></table></body></html>`;
}

/*
 * Issue #177: the premium template of the player emails (Acceptance Letter, You're in, set-password, payer reminders, card link, declined and returned, proof rejected). Fully dark,
 * as the player shell (#091418 night, #C9A050 gold): a dark header band with the logo and a thin gold rule, a first-name headline with one line, the blocks, one gold button, a short
 * summary card, the founder's sign-off, and a footer with WhatsApp support and the company line. 600 px. Inline styles only (no `<style>`), so Gmail and Apple Mail show the same
 * colours; `color-scheme: light dark` tells Apple Mail the colours are already right for dark mode, so it does not invert them. Staff mails keep `emailLayout` above.
 */

/** The brand colours of the player emails (player-shell.css). Shared with the GHL template (docs/email/README.md). */
export const BRAND_EMAIL_COLOR = {
  night: "#091418", surface: "#0f1e23", raised: "#14272d", line: "#24383e", ink: "#f7f4ec", secondary: "#d9d4c7", muted: "#b4b0a6", gold: "#c9a050", goldText: "#e3c27a",
} as const;
/** The company line in the footer of every player email. */
export const EMAIL_COMPANY_LINE = "FUTXPERFORM LTD";
/** The founder's sign-off. */
export const EMAIL_SIGN_OFF = { name: "Jaden Gasking", role: "Founder" } as const;
export const WHATSAPP_SUPPORT_LABEL = "Message us on WhatsApp";

/**
 * SUPPORT_WHATSAPP (an E.164 number such as "+44 7700 900123") to its wa.me link, or undefined when unset or not a phone number (the footer then has no WhatsApp link).
 * Only digits, spaces, dots, dashes and brackets after an optional "+"; 8 to 15 digits.
 */
export function supportWhatsappUrl(value: string | undefined): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return undefined;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? `https://wa.me/${digits}` : undefined;
}

const brand = BRAND_EMAIL_COLOR;
const text = (size: number, colour: string, extra = "") => `font-family:${escapeHtml(font)};font-size:${size}px;line-height:1.55;color:${colour}${extra ? `;${extra}` : ""}`;

/** A body paragraph on the dark card. */
export const brandParagraph = (value: string) => block(`<p style="margin:0 0 16px;${text(16, brand.secondary)}">${escapeHtml(value)}</p>`);
/** Small muted text on the dark card: expiry and safety lines. */
export const brandNote = (value: string) => block(`<p style="margin:0 0 12px;${text(13, brand.muted)}">${escapeHtml(value)}</p>`);
/** A secondary link on its own line, in gold text. */
export const brandLink = (href: string, label: string) => block(
  `<p style="margin:0 0 16px;${text(15, brand.goldText)}"><a href="${escapeHtml(href)}" target="_blank" style="color:${brand.goldText};font-weight:600;text-decoration:underline">${escapeHtml(label)}</a></p>`,
);
/** The one gold button of a mail: a table button, so it keeps its background where padding on links is ignored. */
export const brandButton = (href: string, label: string) => block(
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;border-collapse:separate"><tr>`
  + `<td align="center" bgcolor="${brand.gold}" style="background-color:${brand.gold};border-radius:12px">`
  + `<a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:15px 28px;${text(16, brand.night, "font-weight:700;line-height:1.2;text-decoration:none;border-radius:12px")}">${escapeHtml(label)}</a>`
  + `</td></tr></table>`,
);
/** The short summary of a mail: an optional title, then labels and values on a raised panel with a gold edge. */
export const emailSummaryCard = (rows: readonly (readonly [string, string])[], title?: string) => block(
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${brand.raised}" style="margin:4px 0 24px;width:100%;background-color:${brand.raised};border:1px solid ${brand.line};border-left:3px solid ${brand.gold};border-radius:12px;border-collapse:separate">`
  + (title ? `<tr><td colspan="2" style="padding:16px 20px 4px;${text(12, brand.goldText, "font-weight:700;letter-spacing:1.5px;text-transform:uppercase")}">${escapeHtml(title)}</td></tr>` : "")
  + rows.map(([label, value], index) => `<tr>`
    + `<td valign="top" style="padding:${index === 0 && !title ? 16 : 8}px 12px ${index === rows.length - 1 ? 16 : 8}px 20px;${text(14, brand.muted)};width:40%">${escapeHtml(label)}</td>`
    + `<td valign="top" style="padding:${index === 0 && !title ? 16 : 8}px 20px ${index === rows.length - 1 ? 16 : 8}px 0;${text(14, brand.ink, "font-weight:600")}">${escapeHtml(value)}</td>`
    + `</tr>`).join("")
  + `</table>`,
);
/** A short list of steps on the raised panel (You're in: the next 2 business days). */
export const emailStepList = (title: string, items: readonly string[]) => block(
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${brand.raised}" style="margin:4px 0 24px;width:100%;background-color:${brand.raised};border:1px solid ${brand.line};border-left:3px solid ${brand.gold};border-radius:12px;border-collapse:separate">`
  + `<tr><td colspan="2" style="padding:16px 20px 8px;${text(12, brand.goldText, "font-weight:700;letter-spacing:1.5px;text-transform:uppercase")}">${escapeHtml(title)}</td></tr>`
  + items.map((item, index) => `<tr>`
    + `<td valign="top" width="28" style="padding:6px 0 ${index === items.length - 1 ? 18 : 6}px 20px;${text(14, brand.gold, "font-weight:700")}">${index + 1}</td>`
    + `<td valign="top" style="padding:6px 20px ${index === items.length - 1 ? 18 : 6}px 8px;${text(14, brand.ink)}">${escapeHtml(item)}</td>`
    + `</tr>`).join("")
  + `</table>`,
);

/** The header band: the round mark and the brand name as text. One swap point for the full logo PNG when the owner supplies it (an `<img>` in place of both). */
const brandHeader = (logoUrl: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>`
  + `<td valign="middle" style="padding:0 14px 0 0"><img src="${escapeHtml(logoUrl)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border:0;outline:none;text-decoration:none"></td>`
  + `<td valign="middle" style="${text(18, brand.ink, "font-weight:800;letter-spacing:4px;line-height:1")}">${EMAIL_BRAND}</td>`
  + `</tr></table>`;

/**
 * The full HTML document of a player email (issue #177): hidden preheader, dark canvas, 600 px column with the header band and gold rule, the dark card (headline, line, blocks,
 * sign-off), then the footer (WhatsApp support when `whatsappUrl` is set, the company line).
 */
export function brandEmailLayout(input: { preheader: string; logoUrl: string; headline: string; line?: string; blocks: readonly EmailBlock[]; whatsappUrl?: string }): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${EMAIL_BRAND}</title></head>`
    + `<body style="margin:0;padding:0;background-color:${brand.night};color-scheme:light dark">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(input.preheader)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${brand.night}" style="background-color:${brand.night};width:100%"><tr><td align="center" style="padding:0 12px 32px">`
    + `<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse">`
    + `<tr><td bgcolor="${brand.night}" style="background-color:${brand.night};padding:32px 28px 24px">${brandHeader(input.logoUrl)}</td></tr>`
    + `<tr><td bgcolor="${brand.gold}" height="2" style="background-color:${brand.gold};height:2px;font-size:0;line-height:0">&nbsp;</td></tr>`
    + `<tr><td style="padding:28px 0 0">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${brand.surface}" style="width:100%;background-color:${brand.surface};border:1px solid ${brand.line};border-radius:20px;border-collapse:separate">`
    + `<tr><td style="padding:36px 32px 28px">`
    + `<h1 style="margin:0 0 10px;${text(28, brand.ink, "font-weight:800;line-height:1.2;letter-spacing:-0.3px")}">${escapeHtml(input.headline)}</h1>`
    + (input.line ? `<p style="margin:0 0 24px;${text(17, brand.secondary)}">${escapeHtml(input.line)}</p>` : `<div style="height:14px;line-height:14px;font-size:0">&nbsp;</div>`)
    + input.blocks.map(item => item.html).join("")
    + `<p style="margin:24px 0 0;padding-top:20px;border-top:1px solid ${brand.line};${text(15, brand.ink, "font-weight:700")}">${EMAIL_SIGN_OFF.name}</p>`
    + `<p style="margin:2px 0 0;${text(14, brand.muted)}">${EMAIL_SIGN_OFF.role}</p>`
    + `</td></tr></table></td></tr>`
    + `<tr><td align="center" style="padding:28px 24px 0">`
    + (input.whatsappUrl ? `<p style="margin:0 0 10px;${text(14, brand.secondary)}">Questions? <a href="${escapeHtml(input.whatsappUrl)}" target="_blank" style="color:${brand.goldText};font-weight:600;text-decoration:underline">${WHATSAPP_SUPPORT_LABEL}</a></p>` : "")
    + `<p style="margin:0;${text(12, brand.muted, "letter-spacing:1px")}">${EMAIL_COMPANY_LINE}</p>`
    + privacyFooter(input.logoUrl, `margin:8px 0 0;${text(12, brand.muted)}`, brand.muted)
    + `</td></tr></table>`
    + `<!--[if mso]></td></tr></table><![endif]-->`
    + `</td></tr></table></body></html>`;
}
