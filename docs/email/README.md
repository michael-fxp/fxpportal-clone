# FUTXPERFORM email template (Black Card)

Issue #337 (PR A). Every email the portal sends uses one layout, the Black Card: player, parent, payer, partner and staff emails. The design is `docs/references/FXP Emails Black Card Preview (1).html`.

Use the same template for the GHL messages so that all emails look the same.

## Files

| File | What it is |
| --- | --- |
| `fxp-email-template.html` | The template for GHL. It uses GHL merge fields and absolute image addresses. Copy it into a GHL custom HTML email. |
| `apps/portal/src/lib/email-layout.ts` | The source: `emailLayout`, `emailText`, `renderEmail` and the blocks `emailParagraph`, `emailButton`, `emailLink`, `emailNote`, `emailRows`, `emailSteps`. |
| `apps/portal/scripts/mail-samples.ts` | Every portal email with sample data, one entry per variant. |
| `apps/portal/scripts/mail-preview.ts` | Writes `fxp-email-template.html` again, and writes every email in `mail-samples.ts` (HTML, text and an `index.html`) to `/tmp/fxp-mail-preview/`. |

To write the files again, run `pnpm --filter @fxp/portal mail:preview`. Do not edit `fxp-email-template.html` by hand in the repository. Change `email-layout.ts` or the scripts, then run the script.

## Layout

The layout is 600 px wide, with tables and inline styles only. There is no `<style>` block and no web font. An Outlook (`mso`) wrapper keeps the 600 px column in Outlook desktop.

1. A black page (`#000000`) in light and dark mode.
2. The round FUT mark (56 px) and the name FUTXPERFORM as small spaced text.
3. A short gold rule (`#C9A050`, 40 px by 1 px).
4. A small gold label in capitals, for example `Letter of acceptance`. Emails that the design does not show have no label.
5. A Georgia headline, for example `{{contact.first_name}}, your place is waiting.`
6. Short Arial paragraphs.
7. One gold outline button. Outlook desktop shows it as a VML rectangle. An optional gold text link can follow it.
8. Optional small grey notes: link life, safety and help lines.
9. An optional summary table: labels on the left, values on the right, thin lines between the rows. One value can be gold, for example the place-held date.
10. The sign-off "The FUTXPERFORM Team".
11. The footer: "Questions about the portal? onboarding@futxperform.com", then the two legal lines ("FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U" and "20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus") with the Privacy Policy link. The legal lines are the `email_footer_legal_line` setting (exactly two non-empty lines). The GHL template `fxp-email-template.html` is a static copy of the footer: after the setting changes, regenerate it (`mail:preview`) and paste it into GHL again.

Staff emails (approvals, staff invite and password reset, reviewer alerts and staff flags) use the same card without the sign-off and without the support line.

Every email has a plain-text part with the same facts as the HTML part: the headline, each paragraph, each link after its label, each summary row, the sign-off, the support address, the legal lines and the Privacy Policy link. `tests/mail-text-parity.test.ts` checks every email in `mail-samples.ts`.

## Colours

| Use | Colour |
| --- | --- |
| Page | `#000000` |
| Gold rule, label, button, links, highlighted value | `#C9A050` |
| Headline, sign-off and summary values | `#F2F4F3` |
| Body text | `#B9C6CA` |
| Notes and summary labels | `#7F8F94` |
| Brand name and the support link | `#9FB0B5` |
| Footer text | `#6F7F84` |
| Lines | `#1F2A2E` |

The fonts are Georgia (headline, sign-off, step numbers) and Arial (everything else), with system fallbacks.

## Dark mode

The email is black in every mode. The template declares `color-scheme: dark`, so Apple Mail shows the colours as they are and does not invert them. Gmail shows the same colours, because all styles are inline. Do not add light backgrounds: some clients invert light parts of the email in dark mode.

## Merge fields and links in the GHL template

- `{{contact.first_name}}`: the headline and the preheader.
- `{{contact.program}}` and `{{contact.offer_deadline}}`: example summary values. Replace them with the fields of each message, or remove the summary table. Write dates as DD/MM/YYYY.
- The logo is at `https://portal-production.futxperform1.workers.dev/email/futxperform-logo.png`. If the portal moves to another domain, change this address.
- The button opens `https://portal-production.futxperform1.workers.dev/login`. Change the address and the label for each message.
- Support is the email address in the footer. The template has no WhatsApp link and needs no WhatsApp custom value.

## Portal settings

The emails do not use `SUPPORT_WHATSAPP` any more, and since issue #364 no player screen does either. Keep the setting: the club-facing player card ("Contact via FXP" on the public share page) still uses it.

## Offer emails: the portal sends them, GHL stops (issue #337, PR B)

From portal 0.83.0 the portal sends these offer emails itself, in the Black Card look:

| Email | When | To |
| --- | --- | --- |
| 24, offer ends soon | In the last 24 hours before the offer deadline, while the offer is unpaid and no proof was sent | The player, the payer and the parent (one copy per address) |
| 25, offer ended | When an unpaid offer passes its deadline, once per deadline. Only deadlines that pass after the release send it: offers that ended before get nothing | The player, the payer and the parent (one copy per address) |
| 26, offer reopened | When the portal reopens an ended offer on the player's request, with the new deadline (23:59 the day after the reopen, in the player's time zone) | The player, the payer and the parent (one copy per address) |

Email 25 has the "Ask to reopen" button only while the player can still ask for the one reopen. After the reopen, it has no reopen button and no reopen offer.

**GHL must stop its own offer reminder, offer ended and reopen messages on the day of the production release.** If GHL stops too early, players get no offer messages. If GHL stops too late, players get two of each. Reynold turns them off in GHL when the owner releases the portal.

The portal also sends two payment emails (no GHL message replaced them):

- 28, small balance due: when a recorded bank transfer leaves more than €15 still due on that instalment. To the payer when someone else pays, else to the player.
- 30, fully paid: when the last instalment (the second payment, or a Custom plan's last) is recorded in full. To the payer when someone else pays, else to the player.

Each of these emails goes once per event and address. Before a send, the portal claims a key in `scheduled_sends` (`mail:<email>:<event>:<SHA-256 of the address>`) and checks again that the email still applies (`apps/portal/src/server/mail-once.ts`). On staging and locally, the recipient guard and the `[staging]` or `[local]` subject prefix apply to these emails too.

## CV, video and upgrade offer emails (issue #337, PR C)

From portal 0.84.0 the portal also sends these player emails. There was no GHL message for them before. Each one goes to the player only, once per event and address, through the same claim:

| Email | When | Stops when |
| --- | --- | --- |
| 20, CV approved | An admin approves the CV (the player's own approval sends nothing) | The CV is no longer approved from that approval, or the player's funds are not confirmed |
| 21, footage received | The player sends footage for the highlight video (one email per submission, not per file) | A second submission on the same calendar day (business time zone) sends nothing more. A submission withdrawn before the send gets nothing |
| 22, highlight video ready | The admin's final check passes the video to Player review, on every pass | The video has left Player review before the send |
| 23, Two Window upgrade offer | The first time a One Window player's video reaches Player review | The plan is Two Window, has an upgrade request, or has no upgrade price |

Email 23 stores the offer once per plan (`upgrade_offers`, migration 0083): the start, the close (3 days later), the price and the currency. While the offer is open, the Membership card shows "Offer ends" with the date. When it closes, only that line goes. The player can still request the upgrade, as before.

CVs and videos that were already approved, or already in Player review, before the release get none of these emails.
