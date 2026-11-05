# 0072 Staging mail guard allows labels on Resend's test inbox

Status: Built, staging only (portal 0.3.16). The PR is not merged to main until the owner merges it.

## Why

The onboarding test of 5 Nov 2026 used `delivered+player4@resend.dev`. The guard from plan 0067 allowed only the exact address `delivered@resend.dev`, so the payment link was refused (422) and the flow stopped at Awaiting payment. The exact address cannot be reused: an Approved registration holds it, and a new registration with it is refused as a duplicate. Each test player needs its own address.

## Change

`mailAllowed` in `apps/portal/src/lib/mail-guard.ts` also allows `delivered+label@resend.dev` outside production, where the label is letters, digits, dot, underscore or hyphen. This is still Resend's test inbox, so no person receives the mail.

The rule is narrow, and these stay refused:

- A plus alias of any other address, including another address on the list.
- Any other address on `resend.dev`, such as `bounced+x@resend.dev`.
- Everything, labels included, when the list is empty.

The list stays fixed in code, and no environment setting can widen it. Production is unchanged. The refusal message is unchanged.

## Checks

`apps/portal/tests/mail-guard.test.ts` covers the allowed label and the refused look-alikes. The deployed behaviour is checked by continuing the Christian P Player 4 onboarding test on staging.
