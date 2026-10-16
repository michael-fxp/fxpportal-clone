# FXP Portal Process Flows

Source: `FXP Portal Process Flows.pdf` (25 pages), supplied on 2026-10-16.

Text extracted from the PDF and transcribed from its 20 embedded workflow images. The existing PNGs are included below beside their text. Page numbers follow the PDF; page 1 has no extractable text or workflow image. Diagram branches are written as decisions and outcomes, with line wrapping normalized.

The source contains different versions of payment and access rules. Each is preserved in its original page context, without reconciling it with the other versions or treating it as implemented behavior.

## Page 2: Player Placement Process

Partner requests, player onboarding, payment stages, and opportunity access.

This document shows how partner requests move from intake to player introduction and how players progress through onboarding. It also defines the access rules for split-payment and fully paid players.

| Stage | Description |
|---|---|
| Step 1: Player Search | Jaden searches the Player Database and Lore prepares the selected player packages. |
| Step 2: Live Networking | Jaden posts the request on Live Networking and filters interested players. |
| Step 3: Onboarding | Players complete their CV, Video Highlights, Shortlist Profile, Outreach Message, Profile Setup, and Opportunities stages. |
| Access rule | Full payment and a completed CV and Video Highlights are required before Opportunities can be accessed. |

Clear feedback should be provided whenever a player is not shortlisted, not selected, or unable to proceed.

## Page 3: Partner Request Process Flow - Route 1

Route 1: Player Database Search.

![Partner request process flow - player database search](partner-request-process-flow-route-1-player-database-search.png)

1. **Partner submits request.** Country | Division | Offer | Requirements.
2. **Jaden searches the Player Database.** Identify players who match the request.
3. **Jaden sends selected names to Lore.** Lore prepares each player package.
4. **Lore sends player details to Jaden.** CV | Video Highlights | Transfermarkt Profile.
5. **Jaden forwards profiles to the Partner.** Partner reviews the proposed players.
6. **Communication with Partner is through Discord.** Jaden and the Partner discuss the player(s) via Discord.
7. **Partner selects preferred player or players.** Jaden negotiates the offer with the Partner.

**Decision: Does the Player accept the offer?**

| Outcome | Action |
|---|---|
| No | Jaden gives feedback and revisits the offer or recommends another player. |
| Yes | Once the player accepts the deal, communication with the Partner continues through WhatsApp. |

## Page 4: Partner Request Portal Process Flow - With Automation

With Automation (Steps 2 - 5 Automated).

![Partner request portal process flow with automation](partner-request-portal-process-flow-with-automation.png)

| Step | Responsibility | Action |
|---|---|---|
| 1 | Manual - Partner | Partner submits request through the portal. Country \| Division \| Other \| Requirements. |
| 2 | Automated - Portal System | System searches the Player Database. Automatically identifies players who match the request criteria. |
| 3 | Automated - Portal System | System sends selected names to Lore. Automatically sends matched player names to Lore. |
| 4 | Automated - Portal System | Lore sends player details to the system. Lore returns player details (CV \| Video Highlights \| Transfermarkt Profile) and they are attached to the request. |
| 5 | Automated - Portal System | System forwards profiles to the Partner. Automatically sends the compiled player profiles to the Partner for review. |
| 6 | Manual - Partner | Partner selects preferred player or players. Partner reviews the profiles and negotiates the offer. |

**Decision: Does the Player accept the offer?**

| Outcome | Action |
|---|---|
| No | Partner provides feedback and revises the offer or recommends another player. |
| Yes | System notifies the Partner and introduces the Player for direct communication. |

## Page 5: Partner Request Process Flow - Route 2

Route 2: Live Networking.

![Partner request process flow - live networking](partner-request-process-flow-route-2-live-networking.png)

1. **Partner submits request.** Country | Division | Offer | Requirements.
2. **Jaden posts the opportunity.** Published on Live Networking.
3. **Players request to be shortlisted.** Jaden reviews every interested player.

**Decision: Good fit or strong potential?**

| Outcome | Action |
|---|---|
| No | Jaden tells the Player the opportunity is not a suitable fit and provides clear feedback. |
| Yes | Jaden forwards the Player Profile to the Partner. |

**Decision: Does the Partner select the Player?**

| Outcome | Action |
|---|---|
| Not selected | Jaden provides proper feedback to the Player and sets clear expectations. |
| Selected | Jaden negotiates the offer, confirms acceptance, then introduces both parties. |

Both the Partner and Player receive timely, clear feedback.

## Page 6: Opportunity Request Messages

Player-facing messages for blocked requests.

![Opportunity request messages](opportunity-request-messages.png)

### Outstanding balance

> This opportunity is available to view, but requests are currently limited to players who have completed their payment. Please settle your remaining balance to unlock requests. If you need help reviewing your balance, contact our team.

### Requirements not yet met

> Thank you for your interest in this opportunity. Based on the information currently in your profile, this opportunity requires a different passport status, playing level, or physical profile. This does not reflect your overall potential. Please continue building your profile and explore the opportunities that best match your current experience.

### CV incomplete

> Your request is almost ready. Please complete or submit your CV so the receiving club or partner can properly review your playing background.

### Video Highlights incomplete

> Your request is almost ready. Please upload or complete your Video Highlights so the receiving club or partner can evaluate your performance.

### Outreach Message incomplete

> Please complete your Outreach Message before sending this request. This helps introduce you clearly and professionally to the receiving club or partner.

## Page 7: Player Onboarding Process Flow

Profile preparation from welcome to opportunity access.

![Player onboarding process flow](player-onboarding-process-flow.png)

| Source step | Stage | Instructions |
|---|---|---|
| 0 | Send Discord Friend Request | After your interview, you will receive a link to send us a Discord friend request. Please add our account to proceed. |
| 1 | Welcome PDF | Player reviews the onboarding guide. |
| 2 | CV | Upload an existing CV or complete the CV Form. |
| 3 | Video Highlights | Submit a YouTube or Google Drive link, or request team creation. |
| 4 | Shortlist Profile | CV \| Highlights \| Contact \| Preferences \| Key details. |
| 5 | Outreach Message | Professional message for clubs, coaches, agents, and scouts. |
| 6 | Profile Setup | Complete and prepare the Player Profile. |
| 7 | Opportunities | Review and apply for suitable opportunities. |

**Profile Setup Check:**

- All details are correct and complete.
- CV link is accessible.
- Video highlights link is not from our editor's drive (must be your own YouTube or Google Drive link).

**Video creation materials:** CV | Video clips | 2 to 3 game photos | Google Drive link.

Opportunity access is controlled by payment and profile completion.

## Page 8: Payment and Access Rules

Decision flow after Video Highlights are completed.

![Payment and access rules](payment-and-access-rules.png)

**Video Highlights completed.** The Portal checks the Player's payment status.

**Decision: What is the payment status?**

| Outcome | Action |
|---|---|
| Split payment | The onboarding journey pauses after Video Highlights. Shortlist, Outreach Message, Profile Setup, and Opportunities remain locked. |
| Full payment | The Portal checks whether the CV and Video Highlights are complete. |

**Decision: Are the CV and Video Highlights complete?**

| Outcome | Action |
|---|---|
| No - Incomplete profile | Opportunities remain visible but locked. The Player is prompted to complete the CV and Video Highlights. |
| Yes - Complete profile | Continue to Shortlist, Outreach Message, Profile Setup, and full Opportunities access. |

**Portal message:**

> Your profile is not yet complete. Please complete your CV and Video Highlights before accessing or applying for opportunities.

## Page 9: Note for Developer

NOTE FOR DEVELOPER

## Page 10: Player Portal Process Flow

GHL setup, onboarding asset review, and activation.

![Player portal process flow - GHL setup, onboarding asset review, and activation](player-portal-process-flow-ghl-setup-onboarding-asset-review-and-activation.png)

1. **Create or identify the Player in GHL.** Prepare the contact for portal onboarding.
2. **Apply the required GHL settings.** Tag: `pro_pathway` | Contact Type: `Customer`.
3. **Player completes portal submissions.** CV and Video Highlights are submitted through Onboarding.
4. **Player appears under Player Assets.** Triggered when the Player has the `shortlist_submitted` tag.

**Decision: Are both assets ready and accessible?**

| Outcome | Action |
|---|---|
| No | Confirm the CV opens correctly. Replace any Video Highlights link that points to the editor's Drive, then check again. |
| Yes | Click Complete in the Portal. This applies the `shortlist_complete` tag in GHL. |

**Active Players:** The Player is transferred to Active Players.

## Page 11: Player Onboarding - Delayed Highlights Note

![Player onboarding discussion about delayed highlights](player-onboarding-delayed-highlights-note.png)

**Player Onboarding**

**FXP - Nicole H...** (name truncated in source), 9:54 PM Sep 22:

> Please add a note on possible scenario and workaround if the delay on "incomplete profile" is due to delay from Highlights Editor

**Aydelore Abaquita**, 5:20 PM Yesterday (relative timestamp in source):

> We don't have an existing workflow for that. The only thing to do is to follow up on the editor or re-assign to another editor.

## Page 12: Opportunity Response Timeline

A possible offer requires a quick player response.

![Opportunity response timeline](opportunity-response-timeline.png)

1. **Opportunity response arrives.** Notify the Player in the Portal and start the response clock.
2. **Response due within 24 hours.** The Player should confirm interest or decline promptly.

**Decision: Has the Player responded within 6 hours?**

| Outcome | Action |
|---|---|
| No | Send a WhatsApp reminder to check the Portal for a possible offer. |
| Yes | Jaden or the admin continues the opportunity discussion. |

**After the reminder, decision: Is there a response by the 24-hour deadline?**

| Outcome | Action |
|---|---|
| No | Admin or Jaden may close the opportunity for that Player and record the outcome. |
| Yes | Proceed according to the Player's response and update the Partner promptly. |

## Page 13: Bi-weekly Check-in Process Flow

Missed check-ins are reviewed alongside player activity and agreed holds.

![Bi-weekly check-in process flow](bi-weekly-check-in-process-flow.png)

**Bi-weekly check-in is sent.** Allow three days for the Player to submit a response.

**Decision: Did the Player respond?**

| Outcome | Action |
|---|---|
| Yes | Keep the Player active and reset the consecutive missed check-in count. |
| No - First missed check-in | After three days, send a reminder and warn that two consecutive missed check-ins may affect program status. |

**Next bi-weekly check-in:** If missed again, allow another three days for a response.

**Decision: Is the Player engaged by message or on an agreed hold?**

| Outcome | Action |
|---|---|
| Yes | Do not tag inactive for missed check-ins alone. Keep the Player active or on hold until the agreed date, and review status when the hold ends. |
| No | If inactive for one month with no opportunity requests and two missed check-ins, notify the Player that the program will be ended if no response is received. |

**Reach out to the Player (after 1 month of no response).** Contact the Player through all channels:

- Discord: Send a direct message.
- WhatsApp: Send a message.
- Email: Send an email.

**Decision: Any response received?**

| Outcome | Action |
|---|---|
| Yes | Resume normal bi-weekly check-in process and keep the Player active. |
| No | If still no response after outreach via Discord, WhatsApp, and email, mark the Player as complete on the program. |

## Page 14: Payment Gating Process

Profile activation, opportunity access, and two-window payment tracking.

This workflow separates the commitment to a payment date from the completion of a payment. Players can have a live profile before they can apply for opportunities. In a two-window plan, the first completed payment unlocks Apply while the second payment remains due and tracked.

| Item | Rule |
|---|---|
| Gate A | A committed payment date activates the profile. Preset dates are two or four weeks; custom dates require staff approval. |
| Gate A reminder | Explain the approval requirement on the lock screen. If no resubmission occurs within 48 hours, send an automatic reminder. |
| Gate B | Only an actual completed payment enables Apply on the Opportunities tab. |
| Independent flags | A live profile can coexist with a blocked Apply button. |
| Two-window plan | Full access begins after the first payment. Track an exact second due date two to six weeks later. |

## Page 15: Gate A Profile Activation

Committing a payment date activates the profile; payment is not required at this gate.

![Gate A - profile activation](gate-a-profile-activation.png)

1. **CV and Video Highlights are delivered.** The Player is prompted to commit a payment date.
2. **Player selects a payment date.** Preset: two weeks or four weeks | Custom: enter a proposed date.

**Decision: Was a preset date selected?**

| Outcome | Action |
|---|---|
| No - Custom date | Explain that staff approval is required. Keep Gate A locked and send the proposed date for review. |
| Yes - Preset date | Record the committed date and clear Gate A. |

**For a custom date, decision: Has staff approved the custom date?**

| Outcome | Action |
|---|---|
| No - Not yet approved | Keep the profile restricted. Explain why approval is needed; if the Player has not resubmitted within 48 hours, send an automatic reminder. |
| Yes - Approved | Lock in the exact date, clear Gate A, and make the profile live. |

## Page 16: Gate B Opportunity Access

Applying is tied to completed payment, not to the date commitment.

![Gate B - opportunity access](gate-b-opportunity-access.png)

1. **Gate A can be cleared.** The profile is live once the date commitment is locked in.
2. **Player opens Opportunities.** All posted opportunities remain visible.

**Decision: Has the required payment been completed?**

| Outcome | Action |
|---|---|
| No | Gate B remains locked. Disable Apply and show the balance or payment-completion message. |
| Yes | Clear Gate B and enable Apply, subject to the opportunity's other requirements. |

**Independent player-record flags:**

- `profile_active` = Gate A result.
- `opportunity_apply_enabled` = Gate B result.
- A player may have `profile_active = true` while `opportunity_apply_enabled = false`.

## Page 17: Two Window Payment Structure

First payment unlocks access; the second date is still committed and tracked.

![Two Window payment structure](two-window-payment-structure.png)

1. **First payment is completed.** Clear Gate B and grant full opportunity access.
2. **Set the second payment date.** Choose an exact date two to six weeks after the first payment.

**Decision: Is the date preset or custom?**

| Outcome | Action |
|---|---|
| Preset within the window | Record the exact due date and track it as a standard split payment. |
| Custom proposed date | Require staff approval before marking the date as committed. |

**Payment tracking:** Store the first-payment completion date, second-payment due date, approval state, and second-payment status separately from Gate A and Gate B.

## Page 18: Compare and Choose the Right Pathway

WHICH OPTION BEST SUITS YOU?

COMPARE AND CHOOSE THE RIGHT PATHWAY

![One Window and Two Window pathway comparison](compare-and-choose-the-right-pathway.png)

| Pathway feature | Focused Move - One Window | Recommended - Two Window |
|---|---|---|
| Global Scout Network - Pushed across Europe, UK, Asia, Australia/NZ, and North America | Included | Included |
| Direct Coach & Club Director Request - Request sent straight to our team by decision-makers themselves | Included | Included |
| Open & Ongoing Communication - Continuous updates and feedback, no chasing for where your case stands | Included | Included |
| Full Support - Logistics, travel, and off-pitch guidance (gym & nutrition) to stay match-fit and prepared | Included | Included |
| Market Pushes | 1 Focused push | 2 windows, timed to the right opportunities |
| Guarantee Attached | Trial or signing within 3 months, or we work up to 3 more months free | Trial or signing across 2 chosen windows, or we work for free until it does |
| Profile Upgrade - Rebuilt using real scout and club feedback from window one | Not Included | Included |
| Best For | Players ready to target one clear opportunity right now | Younger players building toward a bigger move, using one window to set up the next |

Checkmarks in the source image are transcribed as "Included."

## Page 19: AI Match Engine Process

Staff research first, then an approved coach-facing shortlist.

These are two separately gated tools. Internal match assist saves staff research time and never publishes its output. The later coach-facing shortlist requires Gatekeeper Approval for every match before an anonymized profile can be shown.

| Item | Description |
|---|---|
| 6a Internal assist | Reads request fields and free text, searches the FXP Player Database, and presents reasoned candidates to staff only. |
| 6b Coach shortlist | Uses the same matching logic but cannot display any match before Gatekeeper Approval. |
| Anonymization | Coach sees approved profile attributes and a highlight video without a name overlay; identity and contact stay hidden. |
| Coach response | Interested returns to the admin queue for introduction. Not a fit remains internal; staff may curate substantive feedback. |
| Build order | Build internal match assist first; release coach-facing output only after its separate approval and privacy gates are ready. |

## Page 20: Internal Match Assist

Build first. Staff-facing research aid only.

![Internal match assist](internal-match-assist.png)

1. **New request arrives.** Read structured fields and the free-text description.
2. **Cross-reference FXP Player Database.** Compare relevant player fields with the request.
3. **Generate candidate list with reasoning.** Show matching factors and missing data, not just a score.
4. **Send to internal admin queue.** Staff reviews each candidate and decides what to do next.

**Staff only:** AI output is never shown to a coach, partner, or player. It supports research; it does not make selection decisions.

## Page 21: Coach Facing Suggested Shortlist

Separate tool. Mandatory Gatekeeper Approval before any coach view.

![Coach-facing suggested shortlist](coach-facing-suggested-shortlist.png)

1. **Matching logic proposes candidates.** Use the same request-to-database comparison as internal match assist.
2. **Every suggestion enters Gatekeeper Approval.** No exceptions for high AI confidence or trusted clubs.

**Decision: Did the Gatekeeper approve this match?**

| Outcome | Action |
|---|---|
| No | Do not release the suggestion to the coach. Keep the outcome internal. |
| Yes | Prepare and release an anonymized profile only. |

**Coach-visible profile:** Position | Age | Passport or visa eligibility | Height | Playstyle notes.

Highlight video must have no name overlay. Exclude player identity and contact details until FXP makes the introduction.

## Page 22: Coach Response Process Flow

Interest and not-a-fit actions return to the internal team.

![Coach response process flow](coach-response-process-flow.png)

**Coach reviews approved anonymized profile.** No identity or direct contact details are available at this stage.

**Decision: What is the coach's response?**

| Outcome | Action |
|---|---|
| Interested | Flag the profile in the admin queue. Admin speaks with the Player or provides contact to the coach, based on internal judgment. |
| Not a fit | Do not display a blunt rejection. Optionally collect the coach's reason and log it internally. |

**Staff reviews reason:** Only a substantive reason may become a curated Feedback Tab entry for the Player.

**Player-facing status boundary:** Never expose the raw pass or optional raw reason. Follow the existing player-sector status tracker floor and ceiling rules.

## Page 23: Player Portal Access Flow

Account approval, player profile governance, and approval routing.

![Player portal access flow](player-portal-access-flow.png)

1. **Player signs up.** Full intake form becomes the CV data source.
2. **Admin approves access.** Payment is verified outside the portal before access opens.
3. **Profile changes route for review.** Fast lane and slow lane approvals, with no auto-approve.
4. **Live profile faces clubs and scouts.** Only approved information becomes visible externally.

**Legend:** Manual step | Portal/system | Decision | Deny / revise.

**Source footer:** Deck overview.

## Page 24: Account Creation & Access Approval

Signup is decoupled from payment so Jaden can use bank transfer, Shopify, Zoho invoices, or future channels.

![Account creation and access approval](account-creation-and-access-approval.png)

| Step | Owner | Action |
|---|---|---|
| 1 | Player | Player signs up and completes full intake form. The intake form captures the profile/CV data once, avoiding duplicate entry later. |
| 2 | Portal | Account enters pending queue. No platform access is granted until payment has been manually verified. |
| 3 | Admin | Admin checks payment record. Cross-reference the player name/email against Zoho, Shopify, bank transfer, or invoice records. |

**Decision: Payment verified?**

| Step | Owner | Outcome | Action |
|---|---|---|---|
| 4 | Admin | No - deny access | Player remains blocked. Admin can add a short denial note. |
| 4 | Admin | Yes - approve access | Player can enter the platform and manage profile details. |

**Use the existing approval interface pattern:** Approve / deny should feel like the current CV and video approval flow - not a new UI concept.

**Legend:** Manual step | Portal/system | Decision | Deny / revise.

**Source footer:** Account creation & approval.

## Page 25: Player Profile Process Flow

Player-editable and club/scout-facing, but every visible change requires approval.

![Player profile process flow](player-profile-process-flow.png)

| Step | Owner | Action |
|---|---|---|
| 1 | Player | Player edits their profile. The profile is the club/scout-facing source of truth. |
| 2 | Portal | Form enforces data integrity before submission. Max 3 positions; compatible families only; EU/non-EU only; completeness checklist. |
| 3 | Portal | Pending state appears on the player view. Players can see what is waiting for approval and what is already live. |

**Decision: What kind of edit?**

| Lane | Changes and review |
|---|---|
| Fast lane | Photo, recent club, or basic bio. Same-day manual review target. |
| Slow lane | Highlights video or any club-judgment change. Proper review, no fixed SLA. |

**Step 4 - Admin:** Admin manually approves or denies. No auto-approve on either tier. Review uses the lightweight CV/video approval pattern.

**Decision: Approved?**

| Outcome | Action |
|---|---|
| No - do not publish | Old live profile remains visible. Player sees feedback or pending/declined status. |
| Yes - publish live | Approved profile changes become visible to clubs and scouts. |

**Source footer:** Player profile workflow.
