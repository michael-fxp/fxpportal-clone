import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { EMAIL_SUPPORT_ADDRESS } from "../src/lib/email-layout";
import { LAUNCH_SUPPORT } from "../src/lib/launch";
import { launchCodeMail } from "../src/lib/launch-mail";
import { payerReminderMail, PARENT_INVITE_INTRO } from "../src/lib/payment-flow-mail";
import { PARENT_INVITE_SUBJECT, playerInviteMail } from "../src/lib/player-invite-mail";
import { mailDomainOf, privateChecks } from "../src/lib/release-checks";
import type { EnvApp, OpenedSettings } from "../src/lib/release-checks";

/** Issue #504 (epic #500, decision 8): players and parents see one address, onboarding@futxperform.com, as the sender and in every contact line. */
const ONBOARDING = "onboarding@futxperform.com", SENDER = `FutXPerform <${ONBOARDING}>`;
/** Every email address in a text, once each, lower case. */
const addressesIn = (text: string) => [...new Set((text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map(address => address.toLowerCase()))];
const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");

test("issue #504: the email footer, the /launch help and the .env.example sender all say onboarding@futxperform.com", () => {
  assert.equal(EMAIL_SUPPORT_ADDRESS, ONBOARDING);
  assert.equal(LAUNCH_SUPPORT, ONBOARDING);
  assert.ok(example.includes(`# RESEND_MAIL_FROM=${SENDER}\n`), "the commented RESEND_MAIL_FROM line");
  assert.ok(example.includes(`Both send mail from RESEND_MAIL_FROM=${SENDER}`), "the staging and production note");
  assert.ok(example.includes(`\nSUPPORT_CONTACT=${ONBOARDING}\n`), "the SUPPORT_CONTACT line");
  assert.deepEqual(addressesIn(example).filter(address => address.endsWith("@futxperform.com")), [ONBOARDING], "no other futxperform.com address in .env.example");
});

test("issue #504: the release check \"RESEND_MAIL_FROM uses the mail domain\" passes with the onboarding@ sender in staging and production", () => {
  assert.equal(mailDomainOf(SENDER), "futxperform.com");
  for (const env of ["staging", "production"] as const) {
    const opened: Record<EnvApp, OpenedSettings> = { portal: { RESEND_MAIL_FROM: SENDER, LETTER_MAIL_FROM: SENDER }, "portal-search-engine": null, "ghl-contact-sync": null };
    const checks = privateChecks(env, opened, "futxperform.com");
    for (const name of ["RESEND_MAIL_FROM uses the mail domain", "LETTER_MAIL_FROM uses the mail domain"]) {
      const check = checks.find(item => item.name === name);
      assert.deepEqual([check?.status, check?.detail], ["pass", "yes"], `${env}: ${name}`);
    }
  }
});

test("issue #504: with SUPPORT_CONTACT=onboarding@futxperform.com the parent invite, the /launch code and a payment email name onboarding@ as their only contact address", () => {
  const contact = example.match(/^SUPPORT_CONTACT=(.*)$/m)?.[1];
  assert.equal(contact, ONBOARDING, "the SUPPORT_CONTACT value staging and production carry");
  const base = "https://portal.example";
  const mails = {
    "parent invite": playerInviteMail({ to: "parent@example.test", firstName: "Sam", link: `${base}/accept-invite?token=t`, contact, subject: PARENT_INVITE_SUBJECT, intro: PARENT_INVITE_INTRO }),
    "/launch code": launchCodeMail({ code: "482913", baseUrl: base }),
    "payment reminder": payerReminderMail({ to: "payer@example.test", kind: "3d", playerName: "Alex Test", payer: true, amount: "EUR 500.00", date: "2026-12-15", baseUrl: base }),
  };
  for (const [name, mail] of Object.entries(mails)) {
    for (const [part, body] of [["html", mail.html], ["text", mail.text ?? ""]] as const) {
      assert.deepEqual(addressesIn(body), [ONBOARDING], `${name} (${part}): onboarding@ is the only address`);
    }
  }
  assert.ok(mails["parent invite"].text?.includes(ONBOARDING), "the parent invite carries the contact line");
});
