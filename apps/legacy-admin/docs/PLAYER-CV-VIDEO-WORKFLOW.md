# Player Portal: CV and Video Workflow

## Payments → Player Portal

A GHL contact manually added from **Team → Payments** is also registered as a Player Portal contact immediately. It appears under **Player Portal → Onboarding** while its shortlist is incomplete, then follows the normal Active / Paused / Completed tabs as its GHL workflow changes. This works even when the GHL contact is not currently typed as `Customer`. Removing that manually-added contact from Payments also removes that manual Player Portal registration.

## Window

**Team → Payments** now has a **Window** dropdown with **Single** and **Double**. The selected value is saved to the player's portal record and is shown as a Window column in both **Player Portal → Onboarding** and **Player Portal → Active Players**. The Window value can be edited from Payments or from the Player Portal Window dropdown; both use the same saved portal value.

## CV Status

CV Status is an icon-first control with two actions:

- **Eye** — opens the CV link imported from Gmail. It falls back to the existing GHL CV link or a player-uploaded CV when no Gmail link is available.
- **Check** — marks the CV **Complete**. Once complete, the check remains visible in its completed state and cannot be clicked again.

The completion state still writes the `CV Status` GHL custom field when that field exists; the Cloudflare overlay remains a fallback. `vh_cv_form_submitted` remains an intake milestone and does not by itself mean the CV is complete.

## Final Video: automatic status + admin approval only

The **Final Video** column is no longer a free-form dropdown. Its displayed status is derived automatically from the current GHL video workflow tags.

| Portal status | GHL tag | Portal behavior |
|---|---|---|
| Ready for Editor | `vh_form_submitted` / intake tags | Automatic display. |
| In Progress | `vh_in_progress` | Automatic display. |
| Admin Review | `vh_review` | The text label is hidden; the Final Video cell shows only **eye** (review link) + **check** (admin approve). |
| Delivery Ready | `vh_ready_delivery` | Added by the admin check button. `vh_delivery_ready` is still recognized as a legacy alias. |
| Player Review | `vh_delivered` | Automatic display after the delivery/messaging workflow sends to the player. |
| Revision Requested | `vh_revisions` | Automatic display; editor checks player comments and works on the revision. |
| Revision Admin Review | `vh_revision_review` | The text label is hidden; the cell shows only **eye** + **check** for admin review of the revision. |
| Admin Changes Required | `vh_revision_required_for_approval` | Automatic display when GHL uses this correction state. |
| Revision Delivery Ready | `vh_revision_delivery_ready` | Added by the admin check button for a revision. |
| Complete | `vh_completed` | Automatic display when the player marks the video complete. |

### Main path

`Ready for Editor → In Progress → Admin Review → Delivery Ready → Player Review → Complete`

### Revision loop

`Player Review → Revision Requested → Revision Admin Review → Revision Delivery Ready → Player Review`

If GHL marks another admin correction, the portal shows:

`Revision Admin Review → Admin Changes Required → Revision Admin Review`

The loop repeats until GHL receives `vh_completed`.

## Admin approval behavior

The admin cannot manually jump between Final Video statuses. The only manual portal action in this column is **Approve** while the current GHL state is an admin-review state:

- `vh_review` + admin check → removes the current video state tag and adds `vh_ready_delivery`. This is the tag intended to trigger the first-cut delivery/messaging workflow.
- `vh_revision_review` + admin check → removes the current video state tag and adds `vh_revision_delivery_ready`. This is intended to trigger the revised-video delivery/messaging workflow.

The eye action opens the latest GHL review link for the current admin-review state. For the first review it prefers `Video Review Link` and falls back to `Completed Video Link`. For a revision review it prefers `Revisions Review Link`, then `Revision Completed Link`, then the initial review links. The approve button is disabled when no review link is available.

The **Video Editor** column reads the GHL `Assigned Editor` custom field first. The GHL contact owner is used only as a fallback when `Assigned Editor` is blank.

## GHL tag behavior

The portal reads these video state tags:

- `vh_in_progress`
- `vh_review`
- `vh_ready_delivery`
- `vh_delivery_ready` (legacy alias, read-only compatibility)
- `vh_delivered`
- `vh_revisions`
- `vh_revision_review`
- `vh_revision_required_for_approval`
- `vh_revision_delivery_ready`
- `vh_completed`

The portal also reads the intake/milestone tags `vh_payment_success`, `vh_form_submitted`, `vh_bundle_video_form_submitted`, `vh_form_completed`, `vh_readiness_form_submitted`, and `pro_pathway`.
