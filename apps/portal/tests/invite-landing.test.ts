import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setOfferExpiry } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { getOrMintInvitation, sendLoginLink } from "../src/server/login-link";
import { createAccountAuth } from "../src/server/account-auth";
import { extendInvitations, inviteLanding } from "../src/server/invite-landing";
import { DEFAULT_BUSINESS_ZONE, heldEndMs } from "../src/lib/link-expiry";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { setPasswordLinkLine, playerInviteMail } from "../src/lib/player-invite-mail";
import { inviteGreeting } from "../src/lib/invite-greeting";
import { AuthCard, ThemeProvider } from "@fxp/design-system";
import { AUTH_STATEMENT, PortalAuthLayout } from "../src/components/portal-auth-layout";
import { ResetPasswordForm } from "../src/components/reset-password-form";
import { TEST_SECRET, openPortalDb } from "./portal-db";

Object.assign(globalThis, { React }); // the design system uses the classic JSX runtime under tsx
/* Issue #172: the welcoming set-password screen. Issue #595 (R3 4.4): a link works to the place held date at 23:59 (never under 72 hours), or 30 days with no held date. */
const ORIGIN = "https://portal.test", DAY = 86_400_000, NOW = Math.floor(Date.now() / 3_600_000) * 3_600_000;
const ID = seedSubmissionId("awaiting_payment"), PLAYER = "seed-pay-awaiting_payment";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error; console.log = console.error = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; } };
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** `noHeldDate`: a registration with no new-flow plan, so the account has no place held date. */
async function setup(offerExpiresOn = day(NOW + 7 * DAY), noHeldDate = false) {
  const opened = await openPortalDb(), { database } = opened;
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(database, seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: new Date(NOW).toISOString(), offerExpiresOn }));
  await database.batch([
    database.prepare("UPDATE payment_plans SET offer_deadline_at = NULL, offer_expires_time = NULL, offer_zone = NULL WHERE submission_id = ?").bind(ID),
    database.prepare("UPDATE account SET status = 'invited', name = 'Jamie Player' WHERE id = ?").bind(PLAYER),
    ...(noHeldDate ? [database.prepare("UPDATE onboarding_submissions SET flow_version = 1 WHERE id = ?").bind(ID)] : []),
  ]);
  const deps = { database, mailer: async () => undefined, environment: "production" as const, testRecipients: [], baseUrl: ORIGIN, now: () => NOW };
  const tokenExpiry = async () => (await database.prepare("SELECT expires_at FROM auth_tokens WHERE account_id = ? AND kind = 'invite'").bind(PLAYER).first<{ expires_at: number }>())!.expires_at * 1000;
  const mint = async () => new URL((await quietly(() => getOrMintInvitation(deps, PLAYER, ID))).href).searchParams.get("token")!;
  return { ...opened, deps, tokenExpiry, mint };
}

test("a link works until the held date at 23:59 in the player's zone", async () => {
  const { proxy, tokenExpiry, mint } = await setup();
  try {
    await mint();
    assert.equal(await tokenExpiry(), heldEndMs({ date: day(NOW + 7 * DAY), zone: DEFAULT_BUSINESS_ZONE }));
  } finally { await proxy.dispose(); }
});

test("a link sent with the held date only a day away still works for 72 hours, and not after", async () => {
  const { proxy, database, tokenExpiry, mint } = await setup(day(NOW + DAY));
  try {
    const token = await mint();
    assert.equal(await tokenExpiry(), NOW + 72 * 3_600_000);
    assert.equal((await inviteLanding(database, token, NOW + 72 * 3_600_000 - 1000)).state, "open", "still valid just before 72 hours");
    assert.equal((await inviteLanding(database, token, NOW + 72 * 3_600_000 + 1000)).state, "none", "invalid after 72 hours");
  } finally { await proxy.dispose(); }
});

test("a link with no held date works for 30 days", async () => {
  const { proxy, database, tokenExpiry, mint } = await setup(day(NOW + 7 * DAY), true);
  try {
    const token = await mint();
    assert.equal(await tokenExpiry(), Math.floor((NOW + 30 * DAY) / 1000) * 1000);
    assert.equal((await inviteLanding(database, token, NOW + 29 * DAY)).state, "open");
    assert.equal((await inviteLanding(database, token, NOW + 31 * DAY)).state, "none");
  } finally { await proxy.dispose(); }
});

test("a held date past 30 days keeps the link open until that date (also on a resend)", async () => {
  const { proxy, database, deps, tokenExpiry, mint } = await setup();
  try {
    const deadline = NOW + 45 * DAY;
    await database.prepare("UPDATE payment_plans SET offer_expires_on = ?, offer_deadline_at = ?, offer_zone = 'UTC' WHERE submission_id = ?").bind(day(deadline), new Date(deadline).toISOString(), ID).run();
    const expected = heldEndMs({ date: day(deadline - 60_000), zone: "UTC" });
    await mint();
    assert.equal(await tokenExpiry(), expected);
    assert.equal(await quietly(() => sendLoginLink(deps, PLAYER, "users_resend", { skipCooldown: true })), "sent");
    assert.equal(await tokenExpiry(), expected, "a resent link keeps the held date");
  } finally { await proxy.dispose(); }
});

test("a reopen (new offer deadline) extends the link to the new deadline when it is later, never shortens it", async () => {
  const { proxy, database, deps, tokenExpiry, mint } = await setup();
  try {
    const token = await mint();
    const reopen = day(NOW + 40 * DAY);
    const response = await quietly(() => setOfferExpiry(new Request(`${ORIGIN}/api/approvals/${ID}/expiry`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify({ offerExpiresOn: reopen }) }),
      { ...deps, zone: "UTC", flowEnabled: async () => true } as FlowDeps, { id: "admin-1", role: "admin", status: "active" }, ID));
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(await tokenExpiry(), Date.parse(`${reopen}T23:59:00Z`));
    assert.equal((await inviteLanding(database, token, NOW + 35 * DAY)).state, "open", "the invitation moved too");
    await extendInvitations(database, PLAYER, NOW + 2 * DAY);
    assert.equal(await tokenExpiry(), Date.parse(`${reopen}T23:59:00Z`), "an earlier deadline changes nothing");
  } finally { await proxy.dispose(); }
});

test("the invite greets the first name; after the password is set a second click opens sign-in for the whole 30 days", async () => {
  const { proxy, database, mint } = await setup(day(NOW + 7 * DAY), true);
  try {
    const token = await mint();
    assert.deepEqual(await inviteLanding(database, token, NOW), { state: "open", firstName: "Jamie" });
    assert.equal(inviteGreeting("Jamie"), "Jamie, welcome to FUTXPERFORM");
    assert.equal(inviteGreeting(""), "Welcome to FUTXPERFORM");
    const auth = createAccountAuth(database, { APP_URL: ORIGIN, environment: "production", BETTER_AUTH_SECRET: TEST_SECRET }, async () => undefined);
    const set = await auth.handler(new Request(`${ORIGIN}/api/auth/reset-password`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", "cf-connecting-ip": "1.1.1.1" }, body: JSON.stringify({ token, newPassword: "a-good-password", privacyTick: "guardian" }) }));
    assert.equal(set.status, 200, await set.clone().text());
    assert.equal((await inviteLanding(database, token, Date.now())).state, "used");
    assert.equal((await inviteLanding(database, token, NOW + 29 * DAY)).state, "used", "still opens sign-in on day 29");
    assert.equal((await inviteLanding(database, token, NOW + 31 * DAY)).state, "none", "expired after 30 days");
    assert.equal((await inviteLanding(database, "f".repeat(64), NOW)).state, "none");
    assert.equal((await inviteLanding(database, "not-a-token", NOW)).state, "none");
  } finally { await proxy.dispose(); }
});

test("the signed-out screen: player statement, no staff chips, the card's greeting is the page's one heading; the email says how long the link works", () => {
  const render = (props: Parameters<typeof PortalAuthLayout>[0]) => renderToStaticMarkup(React.createElement(ThemeProvider, null, PortalAuthLayout(props)));
  const card = (title: string) => React.createElement(AuthCard, { title }, null);
  const html = render({ page: "Set your password", children: card(inviteGreeting("Jamie")) });
  assert.ok(html.includes(AUTH_STATEMENT.title) && AUTH_STATEMENT.title === "Your pathway starts here.");
  assert.match(html, /<h1 id="auth-title" class="auth-card__title">Jamie, welcome to FUTXPERFORM<\/h1>/);
  assert.ok(!html.includes("Welcome back"));
  for (const staff of ["Role-based", "Player pipeline", "Approvals", "Payment links", "Closer dashboard", "every role"]) assert.ok(!html.includes(staff), staff);
  // Issue #310: every signed-out screen is in the player theme for every visitor (staff too: a route can't tell them apart before sign-in), with no light/dark switch.
  for (const screen of [html, render({ page: "Sign in", children: card("Sign in") })]) {
    assert.match(screen, /<div class="auth-shell ds-player-theme" data-theme="dark">/);
    assert.ok(!/theme-toggle/.test(screen), "no theme switch");
    assert.match(screen, /<picture><source type="image\/avif" srcSet="\/auth-hero-480\.d0f523bd\.avif 480w, \/auth-hero-768\.e6c5606b\.avif 768w, \/auth-hero-1024\.7e98ebec\.avif 1024w"/, "the photo is a picture");
    assert.ok(!screen.includes("login-player"), "the old photo is gone");
  }
  const mail = playerInviteMail({ to: "x@example.test", firstName: "X", link: "https://p.test/accept-invite?token=a", newFlow: true });
  assert.ok(mail.text.includes(setPasswordLinkLine({ days: 30 })) && /works for 30 days/.test(mail.text));
  assert.ok(playerInviteMail({ to: "x@example.test", firstName: "X", link: "https://p.test/accept-invite?token=a", newFlow: true, life: { heldUntil: "30/11/2026", city: "Lisbon" } }).text.includes("This link works until 30/11/2026, 23:59 your time."));
});

/* QA on PR #193: the token is checked (read-only) before the form renders; a dead link shows "Invalid or expired link" and "Send me a new link", no password form. */
const renderForm = (invalidLink: boolean) => renderToStaticMarkup(React.createElement(ThemeProvider, null, React.createElement(ResetPasswordForm, { acceptInvite: true, linkToken: "t", invalidLink })));
const showsForm = (html: string) => html.includes("New password") && !html.includes("Invalid or expired link");
const showsExpired = (html: string) => html.includes("Invalid or expired link") && html.includes("Send me a new link") && !html.includes("New password");
const pageFor = async (database: D1Database, token: string | null, nowMs: number) => renderForm((await inviteLanding(database, token, nowMs)).state === "none");

test("pre-check: a valid link shows the password form, and checking it does not consume the token", async () => {
  const { proxy, database, mint } = await setup();
  try {
    const token = await mint();
    assert.ok(showsForm(await pageFor(database, token, NOW)));
    assert.ok(showsForm(await pageFor(database, token, NOW)), "a second load still shows the form");
    const row = await database.prepare("SELECT claim FROM auth_tokens WHERE account_id = ? AND kind = 'invite'").bind(PLAYER).first<{ claim: string | null }>();
    assert.equal(row!.claim, null, "never claimed by the check");
  } finally { await proxy.dispose(); }
});

test("pre-check: an expired link shows the message straight away", async () => {
  const { proxy, database, mint } = await setup();
  try {
    const token = await mint();
    assert.ok(showsExpired(await pageFor(database, token, NOW + 31 * DAY)));
  } finally { await proxy.dispose(); }
});

test("pre-check: a used link (token claimed, or used and expired) shows the message", async () => {
  const { proxy, database, mint } = await setup();
  try {
    const token = await mint();
    await database.prepare("UPDATE auth_tokens SET claim = 'x' WHERE account_id = ? AND kind = 'invite'").bind(PLAYER).run();
    assert.ok(showsExpired(await pageFor(database, token, NOW)), "claimed token");
    await database.prepare("UPDATE invitations SET accepted_at = CURRENT_TIMESTAMP WHERE user_id = ?").bind(PLAYER).run();
    assert.ok(showsExpired(await pageFor(database, token, NOW + 31 * DAY)), "used and past its expiry");
  } finally { await proxy.dispose(); }
});

test("pre-check: an unknown or malformed link shows the message", async () => {
  const { proxy, database } = await setup();
  try {
    for (const token of ["0".repeat(64), "not-a-token", null]) assert.ok(showsExpired(await pageFor(database, token, NOW)), String(token));
  } finally { await proxy.dispose(); }
});
