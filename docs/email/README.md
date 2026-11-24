# FUTXPERFORM email template (player emails)

Issue #177. The portal sends the player emails on this template: the Acceptance Letter, You're in, the set-password email, the payer reminders, the card link, card declined, card returned and proof rejected emails. Staff-only alerts keep the plain light layout.

Use the same template for the GHL reminder and reopen messages so that all player emails look the same.

## Files

| File | What it is |
| --- | --- |
| `fxp-email-template.html` | The template for GHL. It uses GHL merge fields and absolute image addresses. Copy it into a GHL custom HTML email. |
| `apps/portal/src/lib/email-layout.ts` | The source: `brandEmailLayout`, `emailSummaryCard`, `brandButton`, `brandParagraph`, `brandNote`, `brandLink`, `emailStepList`. |
| `apps/portal/scripts/mail-preview.ts` | Writes `fxp-email-template.html` again, and writes previews of every portal email to `/tmp/fxp-mail-preview/`. |

To write the files again, run `pnpm --filter @fxp/portal mail:preview`. Do not edit `fxp-email-template.html` by hand in the repository. Change `email-layout.ts` or the script, then run the script.

## Layout

The layout is 600 px wide, with tables and inline styles only (no `<style>` block).

1. A dark header band (`#091418`) with the round FUT mark and the name FUTXPERFORM as text. When the owner supplies the full logo PNG, it replaces both (one change in `brandHeader`).
2. A thin gold rule (`#C9A050`, 2 px).
3. A dark card with:
   - a headline with the first name, for example `{{contact.first_name}}, your place is waiting.`;
   - one line under the headline;
   - short paragraphs;
   - an optional summary card (a gold left edge, labels and values);
   - one gold button;
   - the sign-off: Jaden Gasking, Founder.
4. A footer with the WhatsApp support link and the company line `FUTXPERFORM LTD`.

## Colours

| Use | Colour |
| --- | --- |
| Page and header band | `#091418` |
| Card | `#0F1E23` |
| Summary card and step list | `#14272D` |
| Lines and card borders | `#24383E` |
| Headline and values | `#F7F4EC` |
| Body text | `#D9D4C7` |
| Notes, labels, company line | `#B4B0A6` |
| Gold rule, button, summary card edge | `#C9A050` |
| Button text | `#091418` |
| Links and small gold titles | `#E3C27A` |

The font is Inter, with system fonts as the fallback. No web font is loaded.

## Dark mode

The email is dark in every mode. The template declares `color-scheme: light dark`, so Apple Mail shows the colours as they are and does not invert them. Gmail shows the same colours, because all styles are inline. Do not add light backgrounds: some clients invert light parts of the email in dark mode.

## Merge fields and links in the GHL template

- `{{contact.first_name}}`: the headline and the preheader.
- `{{contact.program}}` and `{{contact.offer_deadline}}`: example summary card values. Replace them with the fields of each message, or remove the summary card. Write dates as DD/MM/YYYY.
- `https://wa.me/{{custom_values.support_whatsapp}}`: the WhatsApp support link. Set the custom value to the support number in digits only (country code first, no `+`), or replace the link.
- The logo is at `https://portal-production.futxperform1.workers.dev/email/futxperform-logo.png`. If the portal moves to another domain, change this address.
- The button opens `https://portal-production.futxperform1.workers.dev/login`. Change the address and the label for each message.

## Portal settings

`SUPPORT_WHATSAPP` (optional, in the encrypted `.env.production` and `.env.staging` of `apps/portal`) is the WhatsApp support number in E.164 format, for example `+447700900123`. The portal links it as `https://wa.me/<digits>` in the footer. If the setting is not there, the footer has no WhatsApp link.
