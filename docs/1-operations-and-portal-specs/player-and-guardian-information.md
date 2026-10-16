# Player and guardian information

Status (2026-10-16): local form implementation complete. Live GHL field creation is pending at the user's request.

## Purpose

Identify who is completing Payment details and collect the player's and guardian's email addresses separately. Apply the same behavior to **Main** and **Onboarding + CV**, which share the payment form.

## Form behavior

Place **Are you the Player or the Guardian?** immediately before the email fields. Use the existing reusable dropdown with **Player** and **Guardian** choices; preselect **Player** for new drafts. Selection is required.

- **Player's Email Address**: always visible and required.
- **Guardian's Email Address**: hidden when Player is selected; visible and required when Guardian is selected.
- Keep both values when changing role. Never copy one address over the other.
- Validate required fields and email format before continuing or completing the payment-only form. Validate guardian email only when Guardian is selected; a hidden saved guardian email never blocks Player. Trim surrounding whitespace.
- Keep existing name, program, phone, payment and receipt behavior unchanged.

## Data and existing compatibility

| Form/draft key | Meaning |
| --- | --- |
| `respondent_role` | `player` or `guardian`; who is completing the form |
| `player_email` | The player's email address |
| `guardian_email` | The guardian's email address, or an empty string |
| `email` | Compatibility alias for `player_email` |

The existing email/signup summary continues to use the **player's email**. Selecting Guardian does not change login identity, account ownership, verification or access rules. Guardian account access needs a separate authentication decision.

On draft restoration, populate `player_email` from legacy `email` only when the new key is absent; preserve a separately saved guardian address. Default missing, blank or invalid respondent roles to Player; preserve a saved Guardian selection. Save/restore both addresses and role independently. Include role and both labeled addresses in the review/staff summaries; show an absent optional guardian address as **Not provided**. Keep fictional sample data consistent with this model.

## GHL custom fields and mapping

Provision these **Contact** custom fields in the connected GHL location before enabling live writes. These are proposed stable field keys; record the actual created field IDs/keys in integration configuration.

Provisioning reference: [HighLevel custom-field API](https://marketplace.gohighlevel.com/docs/ghl/locations/create-custom-field/).

| Label | Proposed key | Type / choices |
| --- | --- | --- |
| Form Respondent Role | `contact.fxp_respondent_role` | Single select: Player, Guardian |
| Player Email Address | `contact.fxp_player_email` | Single-line text containing a validated email address |
| Guardian Email Address | `contact.fxp_guardian_email` | Single-line text containing a validated email address |

Map these three values to the **player's contact record**. Maintain its built-in `email` as the player's email for compatibility. Guardian email is additional contact data; do not replace built-in email, deduplicate using guardian email or create a guardian account implicitly. Translate draft role values to the configured GHL option values. Persist an intentionally cleared optional guardian email as empty according to the eventual integration contract; do not retain a stale address.

The current onboarding page saves local drafts and does not send applications to GHL. Implement the form and draft changes now. GHL field provisioning and production write mapping are required rollout work, and must be reported separately from local UI completion; do not claim fields exist until creation is verified.

## Acceptance criteria

1. Both tabs default to Player and show only Player's Email Address. Selecting Guardian shows both clearly labeled email inputs.
2. Player requires player email; Guardian requires both addresses. Invalid visible email addresses block progression with inline errors linked to their inputs; hidden guardian values do not block Player.
3. Switching roles preserves entered values, toggles guardian visibility and requirements, and clears stale guardian validation errors.
4. Local saving/restoring and legacy migration preserve the correct addresses. Signup, review and staff summaries distinguish them consistently.
5. The role dropdown supports keyboard use, labels are associated with controls, required status and errors are accessible, and fields fit mobile layouts.
6. GHL rollout is complete only after the three custom fields and their verified IDs/keys exist and live mappings are tested; the UI-only implementation does not satisfy this criterion.
