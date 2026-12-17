import assert from "node:assert/strict";
import test from "node:test";
import { MAIL_SAMPLES } from "../scripts/mail-samples";
import { paymentSection } from "../src/lib/letter-header";
import { planMinors } from "../src/lib/letter-fields";
import { letterMail, updatedLetterMail, updatedPaymentText } from "../src/lib/payment-flow-mail";
import { planTotalMinor } from "../src/lib/payment-plan";
import { parentInviteMail } from "../src/lib/player-invite-mail";
import { upgradeOfferMail } from "../src/lib/video-mail";

/* R3.1 P1 (issues #588 to #591): letter totals, the parent set-password copy, the upgrade offer copy, and no placeholder address or "closer" in a player, parent or payer email. */

const BASE = "http://localhost:3000";
const letter = { playerName: "Ana Silva", package: "two_window", windows: "Summer 2027 and January 2028", offerExpiresOn: "2026-11-30", deadlineOn: "2026-11-30", reference: "FXP-TRGYT4", btPriceMinor: 250000, standardPriceMinor: 263000, savingMinor: 13000, firstFundsOn: null, splitDueDate: "2026-12-28", baseUrl: BASE, to: "ana@example.test", copy: false };
const split = { ...letter, paymentOption: "split", splitFirstMinor: 160000, splitSecondMinor: 100000 };
const schedule = [{ amountMinor: 100000, dueOn: "2026-11-30" }, { amountMinor: 80000, dueOn: "2026-12-30" }, { amountMinor: 70000, dueOn: "2027-01-30" }];
const custom = { ...letter, paymentOption: "custom", splitFirstMinor: null, splitSecondMinor: null, schedule };
const row = (text: string, label: string) => text.split("\n").find(line => line.startsWith(`${label}: `))?.slice(label.length + 2);

test("4.1: the split and custom letter emails show a Total row under the payment rows, and it equals the PDF's investment", () => {
  for (const [name, input, total] of [["split", split, "€2,600.00"], ["custom", custom, "€2,500.00"]] as const) {
    for (const variant of [{}, { copy: true }, { parent: true }]) {
      const mail = letterMail({ ...input, ...variant, setPasswordUrl: undefined });
      assert.equal(row(mail.text, "Total"), total, `${name} ${JSON.stringify(variant)}`);
      assert.ok(mail.text.indexOf("Total:") > mail.text.indexOf(name === "split" ? "Second payment:" : "Payment plan:") && mail.text.indexOf("Total:") < mail.text.indexOf("Place held until:"), "under the payment rows");
    }
    // The letter PDF's data: the payment section's investment is the sum of the plan's payments.
    const plan = { payment_option: "split", bt_price_minor: input.btPriceMinor, standard_price_minor: input.standardPriceMinor, saving_minor: input.savingMinor, split_first_minor: name === "split" ? 160000 : null, split_second_minor: name === "split" ? 100000 : null,
      split_due_date: "2026-12-28", first_funds_on: null, schedule_json: name === "custom" ? JSON.stringify(schedule) : null, second_due_pick_required: 0 };
    const pdf = paymentSection({ pathway: "Two Window", plan: planMinors(plan as Parameters<typeof planMinors>[0]), currency: "EUR", perEur: {}, rateOn: "18/11/2026", payBy: "2026-11-30" })!;
    assert.equal(pdf.payment.investment, total, `${name}: the PDF total equals the email total`);
  }
  assert.equal(row(letterMail({ ...letter, paymentOption: "full", splitFirstMinor: null, splitSecondMinor: null }).text, "Total"), undefined, "a single payment keeps its Investment row only");
});

test("4.1: a Two Window split of €1,600.00 and €1,000.00 reads €2,600.00 in every letter email sample", () => {
  const samples = MAIL_SAMPLES.filter(sample => /^(02-acceptance-letter-split|27-updated-letter(-payer|-parent)?)\.html$/.test(sample.file));
  assert.equal(samples.length, 4);
  for (const sample of samples) {
    const text = sample.mail.text;
    assert.ok(text.includes("€1,600.00") && text.includes("€1,000.00"), sample.file);
    assert.equal(row(text, "Total") ?? row(text, "Investment"), "€2,600.00", sample.file);
  }
  assert.equal(planTotalMinor({ paymentOption: "split", btPriceMinor: 250000, splitFirstMinor: 160000, splitSecondMinor: 100000, schedule: null }), 260000);
  const mail = updatedLetterMail({ to: "a@example.test", playerName: "Ana Silva", copy: false, program: "Two Window", payment: updatedPaymentText({ paymentOption: "split", btPriceMinor: 250000, splitFirstMinor: 160000, splitSecondMinor: 100000, schedule: null }), investment: "€2,600.00", heldUntilOn: "2026-11-30", baseUrl: BASE });
  assert.equal(row(mail.text, "Investment"), "€2,600.00");
});

test("6.1: the parent set-password email uses the PARENT LOGIN copy, with no contact address, no Hi line and no 'your child'", () => {
  const mail = parentInviteMail({ to: "pat@example.test", parentName: "Pat Parent", playerName: "Ana Silva", link: `${BASE}/accept-invite?token=t`, packAttached: true });
  for (const part of ["Parent login", "Pat, your parent login is ready.", "Set your password to follow Ana's program: payments, progress and each step. Ana's Welcome Pack is attached.", "Set your password",
    "This link works for 30 days. Once your password is set, it takes you to sign in. If the link has expired, choose Send me a new link on the sign in page. We never send passwords by email. If you weren't expecting this email, you can ignore it."]) {
    assert.ok(mail.text.includes(part) || mail.text.toLowerCase().includes(part.toLowerCase()), part);
  }
  assert.doesNotMatch(mail.text + mail.html, /help@futxperform|Questions\? Contact|Hi Pat|your child/i);
  assert.doesNotMatch(parentInviteMail({ to: "p@example.test", parentName: "Pat", playerName: "Ana", link: BASE }).text, /Welcome Pack is attached/, "no pack line without the pack");
});

test("5.6: the upgrade offer has the new body and note and no 'closer' or 'Window 1 minutes and footage'", () => {
  const mail = upgradeOfferMail({ to: "ana@example.test", firstName: "Ana", price: "€900.00", endsOn: "30/11/2026", baseUrl: BASE });
  for (const part of ["Your highlight video is done, so now is the time to plan beyond Window 1. Upgrade to Two Window and we work Window 2 with you as well, building on what you do in Window 1.",
    "This offer is open for 3 days only, until 30/11/2026.", "Nothing is charged now. Ask for the upgrade on your Membership page and your next steps appear in your portal."]) assert.ok(mail.text.includes(part), part);
  assert.doesNotMatch(mail.text + mail.html, /closer|Window 1 minutes and footage/i);
});

test("no email sample contains the placeholder address, and no player, parent or payer sample says 'closer'", () => {
  for (const sample of MAIL_SAMPLES) {
    assert.doesNotMatch(sample.mail.text + sample.mail.html, /help@futxperform\.example/, sample.file);
    if (sample.to !== "staff") assert.doesNotMatch(`${sample.mail.subject}\n${sample.mail.text}\n${sample.mail.html}`, /closer/i, sample.file);
  }
});
