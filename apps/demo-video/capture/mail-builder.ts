// Capture helper (issue #682, never imported by the portal): builds the Acceptance Letter and You're in emails with the portal's own templates, from the staging plan row.
// capture.mjs copies this file to apps/portal/scripts/.demo-mails.tmp.ts for the run (the `@/` imports resolve only inside the portal) and deletes the copy afterwards.
// Usage: tsx scripts/.demo-mails.tmp.ts <input.json> <out.json>
import fs from "node:fs";
import { letterMail, youreInMail } from "@/lib/payment-flow-mail";
import { deadlineDateText, offerDeadlineDay, zoneCity, type LetterSnapshot } from "@/lib/letter-fields";
import { packageLabel } from "@/lib/payment-plan";

const [input, out] = process.argv.slice(2);
const { plan, snapshot, playerName, firstName, baseUrl, inviteLink } = JSON.parse(fs.readFileSync(input, "utf8"));
const snap = JSON.parse(snapshot) as LetterSnapshot;
const letterInput = {
  paymentOption: plan.payment_option, btPriceMinor: plan.bt_price_minor, standardPriceMinor: plan.standard_price_minor, savingMinor: plan.saving_minor,
  splitFirstMinor: plan.split_first_minor, splitSecondMinor: plan.split_second_minor, splitDueDate: plan.split_due_date, firstFundsOn: plan.first_funds_on, schedule: null, pickRequired: plan.pick_required === 1,
  playerName, package: plan.package, windows: plan.windows, offerExpiresOn: plan.offer_expires_on, reference: plan.reference, baseUrl,
  issuedOn: snap.issuedOn, heldUntil: deadlineDateText(Date.parse(snap.deadlineAt), snap.zone), deadlineOn: offerDeadlineDay(snap), city: zoneCity(snap.zone),
};
const letter = letterMail({ ...letterInput, to: plan.player_email, copy: false, setPasswordUrl: inviteLink, firstName });
const youre = youreInMail({ to: plan.player_email, playerName, copy: false, baseUrl, packAttached: true, program: packageLabel(plan.package), reference: plan.reference });
fs.writeFileSync(out, JSON.stringify({ letter: { ...letter, to: plan.player_email }, youre: { ...youre, to: plan.player_email } }), { mode: 0o600 });
