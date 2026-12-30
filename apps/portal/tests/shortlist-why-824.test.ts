import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { ShortlistFormCard, ShortlistStep } from "../src/components/shortlist-form-card";
import { ShortlistFormPage } from "../src/components/shortlist-form";
import { PlayerWizardView } from "../src/components/player-wizard";
import { shortlistManual } from "../src/data/manual/shortlist";
import { wizardSteps } from "../src/lib/player-wizard";
import { EMPTY_ANSWERS, NEW_VIDEO_LINK, SHORTLIST_CARD, SHORTLIST_NOT_OPEN } from "../src/lib/shortlist-form";
import type { ShortlistCardData, ShortlistStepData, ShortlistView } from "../src/lib/shortlist-form";
import { seedContactId, seedPlayerSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { VIDEO_FIRST, ownShortlistStep } from "../src/server/shortlist-form";
import { payInFull } from "./paid-in-full";
import { openPortalDb } from "./portal-db";

/* Issue #824: every entry to the Shortlist form says that it is a form and why the player fills it in. */
Object.assign(globalThis, { React });

const NAME = "Shortlist form";
const WHY = "We use these answers when we put you forward to clubs, so they can say yes faster. It takes about 5 minutes. You fill it in once and can update it later.";
const AT = "2026-12-28T10:00:00.000Z", SENT = { submittedAt: AT, grandfatheredAt: null }, COPIED = { submittedAt: null, grandfatheredAt: AT };
const render = (element: React.ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: { refresh: () => undefined } as never }, element));
const times = (html: string, text: string) => html.split(text).length - 1;

test("AC1, AC4, AC5: the card has the name, the reason and its button in every state", () => {
  const cases: [ShortlistCardData, string, string][] = [
    [{ form: null }, "", SHORTLIST_CARD.action], [{ form: null, linkOnly: true }, SHORTLIST_CARD.continueLine, SHORTLIST_CARD.continueAction],
    [{ form: COPIED }, SHORTLIST_CARD.reviewLine, SHORTLIST_CARD.edit], [{ form: SENT }, SHORTLIST_CARD.submitted, SHORTLIST_CARD.view],
    [{ form: SENT, newVideo: true }, NEW_VIDEO_LINK, SHORTLIST_CARD.action],
  ];
  for (const [data, state, action] of cases) {
    const html = render(createElement(ShortlistFormCard, data));
    assert.ok(html.includes(`<p class="fxp-item__title">${NAME}</p>`) && html.includes(WHY), JSON.stringify(data));
    assert.ok(html.includes(state) && html.includes(`href="/player/shortlist">${action}</a>`), JSON.stringify(data));
    assert.doesNotMatch(html, /clubs (see|read)/i);
  }
  for (const form of [null, SENT, COPIED]) {
    const html = render(createElement(ShortlistFormCard, { form, locked: true }));
    assert.ok(html.includes(NAME) && html.includes(WHY) && html.includes(SHORTLIST_NOT_OPEN), "issue #897: locked, the same card with what opens it");
    assert.doesNotMatch(html, /href=/);
  }
});

test("AC1, AC4, AC5: the form's page has the name and the reason in its header: first fill-in, copied answers, submitted, and a new video", () => {
  const view: ShortlistView = { profile: { firstName: "Made", lastName: "Up", email: "made-up@example.test", dateOfBirth: "", whatsapp: "", residence: "", cvUrl: "" }, answers: EMPTY_ANSWERS, saved: false, submittedAt: null, grandfatheredAt: null, updatedAt: null };
  for (const [extra, title] of [[{}, NAME], [{ grandfatheredAt: AT }, NAME], [{ submittedAt: AT }, NAME], [{ submittedAt: AT, newVideo: { previousLink: "" } }, `Edit ${NAME}`]] as [Partial<ShortlistView>, string][]) {
    const html = render(createElement(ShortlistFormPage, { view: { ...view, ...extra } }));
    assert.match(html, new RegExp(`<h1[^>]*>${title}</h1>`));
    assert.ok(html.includes(WHY), title);
    assert.doesNotMatch(html, /clubs (see|read)/i);
  }
});

test("AC2, AC6: with the form on, the old flow's step shows the name and the reason once and never Coming soon; with it off it still says Coming soon", () => {
  const steps = wizardSteps({ onboarding: "approved", cv: null, video: null });
  const step = (data?: ShortlistStepData) => render(createElement(PlayerWizardView, {
    steps, selected: "shortlist", onSelect: () => undefined, shortlist: data?.card ? createElement(ShortlistFormCard, data.card) : undefined, shortlistStep: data && createElement(ShortlistStep, { data }),
  }));
  for (const data of [{ card: { form: null } }, { card: { form: null, locked: true } }, { card: null, opens: SHORTLIST_NOT_OPEN }, { card: null }] satisfies ShortlistStepData[]) {
    const html = step(data);
    assert.match(html, new RegExp(`<h1[^>]*>${NAME}</h1>`));
    assert.match(html, new RegExp(`Step 4 of 5 · .*${NAME}`));
    assert.equal(times(html, WHY), 1, "Home's card is not drawn a second time");
    assert.doesNotMatch(html, /coming soon/i);
    assert.equal(html.includes('href="/player/shortlist"'), !!data.card && !("locked" in data.card), "a way in only when the form is open");
  }
  assert.ok(step({ card: null, opens: SHORTLIST_NOT_OPEN }).includes(SHORTLIST_NOT_OPEN));
  assert.match(step(), /<strong>Shortlist form<\/strong> is coming soon\./);
});

test("AC6: the step's content comes from the same check as the form: off, not open yet, open, and no contact", async () => {
  const opened = await openPortalDb(), { database } = opened, deps = { database, zone: "UTC", now: () => Date.parse(AT) }, STATE = "proof_uploaded" as const, account = `seed-pay-${STATE}`;
  try {
    await database.batch(seedPlayerSql(STATE, { passwordHash: "hash", now: AT, offerExpiresOn: "2027-01-30" }).split(";\n").map(sql => sql.trim()).filter(Boolean).map(sql => database.prepare(sql)));
    assert.equal(await ownShortlistStep(deps, account), null, "off");
    await database.prepare("INSERT INTO portal_settings(key, value, updated_at) VALUES ('shortlist_v1', 'on', ?) ON CONFLICT(key) DO UPDATE SET value = 'on'").bind(AT).run();
    assert.deepEqual(await ownShortlistStep(deps, account), { card: null, opens: VIDEO_FIRST });
    assert.deepEqual(await ownShortlistStep(deps, "nobody"), { card: null }, "no contact yet: the name and the reason only");
    await database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v-1', ?, 'Made Up', 'admin_review', ?, ?)").bind(seedContactId(STATE), AT, AT).run();
    assert.deepEqual(await ownShortlistStep(deps, account), { card: { form: null, locked: true, balance: { kind: "first", checking: true } } }, "issue #897");
    await payInFull(database, seedSubmissionId(STATE), AT);
    assert.deepEqual(await ownShortlistStep(deps, account), { card: { form: null } });
  } finally { await opened.proxy.dispose(); }
});

test("#824, #897: the manual says the form opens once the player is paid in full and the footage is sent, as the code does; no line opens it with money owing", () => {
  const lines = shortlistManual.sections.flatMap(section => section.lines);
  assert.match(shortlistManual.summary, /after they send the footage and pay in full/);
  assert.ok(lines.some(line => line.startsWith("The form opens when the player is paid in full and has sent the footage")));
  assert.ok(lines.some(line => line.startsWith("After you send your footage, your Home and the video step show the form's card.")));
  for (const line of [shortlistManual.summary, ...lines]) assert.doesNotMatch(line, /form opens when the player (approves|sends)|after they approve the highlight video|also opens when the player still owes|If you still owe money/);
});

test("AC7: the manual calls it Shortlist form and gives the reason", () => {
  assert.equal(shortlistManual.title, NAME);
  assert.ok(shortlistManual.sections.some(section => section.lines.some(line => line.includes(WHY))));
});
