# GHL player application form field inventory

Source: https://api.leadconnectorhq.com/widget/form/5OOCvpnPNazhmbvIGH9m?notrack=true

Inspected: 19 October 2026. Form version: `FXP-LEAD-FILTER-V8-4-GHL-FORM`.

Read-only inspection of rendered controls, hidden sections, and page-delivered JavaScript. No form was submitted. IDs below identify browser controls or GHL fields, not verified API payload mappings.

## Applicant fields

### Video introduction

Required checkbox confirming the video was watched and the process understood (`fxpVideoConfirm`).

### 1. Player profile

Step 01 — Player profile How old are you? Select the age range that applies to you. Your answer helps us direct your application correctly. 16 and under 17 to 21 22 to 25 26 to 30 30+

Field: `age_band` (single choice).

- 16 and under
- 17 to 21
- 22 to 25
- 26 to 30
- 30+

Control: `age_band`.

### 2. Current level

Step 02 — Current level What level are you currently playing? Choose the closest match to your current or most recent playing situation. Amateur or youth College or university Semi pro International academy programmeSpain, Germany, UK or similar Professional

Field: `playing_level` (single choice).

- Amateur or youth
- College or university
- Semi pro
- International academy programme
- Professional

Control: `playing_level`.

### 3. Your reason

Step 03 — Your reason Now feels like the right time to turn pro because... Choose the situation that best explains why you are applying now. I've been told to keep performing and the move will come, but it hasn't. I've messaged clubs myself and heard nothing back. I've paid an agent or academy before and got nothing out of it. My season or programme is ending and I've got no next step lined up.

Field: `motivation` (single choice).

- I've been told to keep performing and the move will come, it hasn't
- I've messaged clubs myself and heard nothing back
- I've paid an agent or an academy before and got nothing out of it
- My season or programme is ending and I've got no next step lined up

Control: `motivation`.

### 4. Contact details

Required: First name (`fxpFirstName`), Last name (`fxpLastName`), Email (`fxpEmail`), WhatsApp number (`fxpPhone`) with country dial code (`fxpPhoneDial`), WhatsApp confirmation, and the 24-hour reply commitment (`fxpWhatsappPromise`). Optional: Instagram handle (`fxpInstagram`). A different WhatsApp number (`fxpAltPhone`) with its dial code (`fxpAltPhoneDial`) is conditionally requested when a different number is selected. Selecting no WhatsApp displays an installation notice.

Field: `whatsapp_confirm` (single choice).

- Yes, that's my WhatsApp
- I have WhatsApp but on a different number
- I don't have WhatsApp

### 5. Player footage

Step 05 — Player footage Do you have a highlights video? Choose the option that accurately describes the footage you can provide. Yes, I have an edited highlights video I have clips, but they're not edited I don't have clips, but I can arrange them soon I don't have clips and I can't get them

Field: `has_footage` (single choice).

- Yes, I have an edited highlights video
- I have clips but they're not edited
- I don't have clips but I can arrange it soon
- I don't have clips and I can't get them

Control: `has_footage`.

### 6. Transfer timing

Step 06 — Transfer timing When are you ready to make your next transfer? Select the timeline you can realistically commit to. Ready now, immediately Within the next 30 days The upcoming transfer window Longer than 6 months

Field: `move_timeline` (single choice).

- Ready now, immediately
- Within the next 30 days
- The upcoming transfer window
- Longer than 6 months

Control: `move_timeline`.

### 7. Passport

Required searchable multi-select: Passport country or countries. Optional checkbox: EU passport eligibility through family (`fxpEuEligible`).

### 8. Current location

Required searchable single-country selector: Country of residence (`fxpResidence` stores the selected value).

### 9. Career commitment

Single-choice career investment band. Labels currently display EUR; page code supports currency-dependent labels. The numeric bands below are the stored radio values.

Field: `budget_band` (single choice).

- Less than 1,000
- 1,000 to 2,000
- 2,000 to 3,500
- 3,500 or more

### Conditional starting commitment

Appears only when the investment band is `Less than 1,000`. Single-choice smaller-payment commitment within 48 hours. Typed confirmation (`fxpCommitmentTyped`) must equal YES (case-insensitive) for either affirmative choice; it is not required for the negative choice. This extra step changes the displayed step count; attribution was step 10 on the prior test path without this branch.

Field: `split_commitment` (single choice).

- Yes, I can commit to that
- Yes, family would be funding it and I'll have their answer before the call
- No, I can't commit to anything right now

### Final question: attribution

Final question — Attribution How did you come across FUTXPERFORM? Choose the closest answer. Social media YouTube A friend of mine worked with you Referred by a parent, coach or someone in the game Other

Field: `attribution` (single choice).

- Social media
- YouTube
- A friend of mine worked with you
- Referred by a parent, coach or someone in the game
- Other

Control: `attribution`.

### Review and consent

Required checkbox (`fxpConsent`): information is accurate and may be processed in accordance with the Terms and Privacy Policy. This is separate from the submit action.

## Native GHL backing fields present in the page

These standard/custom controls are also present beneath the custom application UI. They are not additional applicant questions. Field names are taken from the rendered backing form; IDs are the controls' `name` attributes.

- **Email Address**: `email`.
- **First Name**: `first_name`.
- **Last Name**: `last_name`.
- **Phone**: `phone`.
- **Application Age Band**: `r7LzbVs34znokmKdXTMj`.
- **Application Playing Level**: `QLlLDsofbMdl5ZRlrfq0`.
- **Application Motivation**: `RrvpmRBl789JnfNwNIU2`.
- **WhatsApp Confirmation**: `WfxDTX8ixBgSuOI7dF9h`.
- **WhatsApp 24-Hour Commitment**: `f3zklM1gq5VtDqEcDgVg`.
- **Highlights Video Status**: `c8x6EotTTvp2o0hkosFz`.
- **Transfer Timeline**: `cQfkXWGruHJdEYAIXyQp`.
- **Passport Countries**: `QP5lJfuYXgq35z3dVK4a`.
- **Current Country of Residence**: `S9fh7lrzRjSccpj0lcie`.
- **Career Investment Band**: `45b5SrT1woOeZdNCA7Tv`.
- **FUTXPERFORM Attribution**: `M7YgPOwVgotsHiHTPS4i`.
- **Instagram Handle**: `rLlV5qRoMkRVYgch85zQ`.
- **Alternative WhatsApp Number**: `qi1QYbPb6faftRHYwpGR`.
- **Original Entered Phone**: `MhMFywznLFecBXRPQ3u0`.
- **EU Passport Eligibility**: `k5JpgsJ4e1C3kU8smduq`.
- **Budget Currency Group**: `aMEaWCm490idt4yC2KIJ`.
- **Split Payment Commitment**: `Cvs250dpObBUIEffnjMr`.
- **Typed Commitment Confirmation**: `wViUYSaeGFRAe9n5eBvT`.
- **Route Destination**: `jV3Wyp3n4W1wQJ6taIw1`.
- **Assigned Closer**: `crqGQEDZEh0m2jVRzJ14`.
- **Application Tags**: `iXChyHXpdkXiF0OVrxBt`.
- **Closer Brief**: `KaYXhdzOrAGvX6SZ7y6X`.
- **Transfer Delay Reason**: `1nRn8h0LTVQdQj3GlXn9`.

## Internal and auxiliary fields

- Original Entered Phone, Budget Currency Group, Route Destination, Assigned Closer, Application Tags, and Closer Brief are backing/internal fields rather than separate visible questions.
- Transfer Delay Reason is present as a GHL backing field, but no corresponding applicant input is rendered in this version; the custom script resets its state to an empty string.
- Country search boxes and phone dial-code search boxes are picker utilities, not separate application answers.
- `cf-turnstile-response` is an anti-bot integration field, not an applicant question. No token values were recorded.
- The page reports optional/recommended fields missing: Qualification Result, Primary DQ Reason, All DQ Reasons, Passport Region, Geographic Result, and Application Version. They are not confirmed existing fields in this form.
- Required/optional notes above follow UI labels and custom validation where inspected. Native HTML `required` attributes are false, so they are not a reliable indication of the custom form's validation.
- No guardian email, program selection, program price, payment receipt upload, or actual payment transaction fields are rendered in this lead application. The budget and commitment questions concern readiness, not a payment record.

## Referral code (issue #795)

The portal forwards `/r/<code>` to this form with `?referral_code=<code>`. The form needs one hidden field, **Referral Code**, a single-line contact field with the key `contact.referral_code` and the query key `referral_code`. The field replaces the typed referral name question. The values already stored in **Application Referral Name** stay in GHL.

A workflow ("Form submitted", this form) waits 5 minutes, so that GHL lists the submission by then, and sends a Custom Webhook to `POST /api/webhooks/ghl/referral-application` with the body `{ "contact_id": "{{contact.id}}" }` and the header `x-fxp-referral-secret`. The portal then reads the contact and its submissions of this form from GHL. A copy of the form has another form ID, so its submissions do not count. Do trials on a copy with a separate test contact and delete that contact afterwards, because a contact keeps its trial code. A 503 that says "lists no form submission with this code" means that the contact has a code but GHL shows no submission of this form with it; nothing was recorded for that code. See the portal README, "Referral links".
