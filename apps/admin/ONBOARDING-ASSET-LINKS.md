# Onboarding player asset links

The **Onboarding** workflow includes editable **Payment Status** and **Payment Notes** columns plus a combined **Player Assets** column. The Raw Videos column is not shown.

Payment Status offers `split` and `Full`. Payment Notes and Payment Status save to the matching GHL contact custom fields.

Each onboarding player row shows two eye buttons:

- first eye: opens the GHL **Additional Info → CV Link** value
- second eye: opens the GHL **Additional Info → Video Highlight** value

Links open in a new tab. If a GHL value is missing or is not an HTTP/HTTPS URL, the corresponding eye is disabled.

The Active Player and field-definition cache keys are bumped so **Additional Info → CV Link**, **Video Highlight**, and **Transfermarkt Link** are picked up immediately after deployment. These three links are treated as GHL-authoritative and stale portal overlay values cannot override them.

## Source archive note

The uploaded RAR's active `futxperform-player-management` source did not yet include the **Onboarding** tab shown in the screenshot. The existing code already separated pre-shortlist players as an `other` workflow; this build exposes that existing group as **Onboarding** and shows the new asset column only there.
