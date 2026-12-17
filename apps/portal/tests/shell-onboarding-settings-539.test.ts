import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { emptyAnswers } from "../src/lib/onboarding";
import type { OnboardingAnswers } from "../src/lib/onboarding";
import { userOfGate } from "../src/server/app-gate";
import type { AppGate, SectionGuard } from "../src/server/app-gate";
import { correctionPrefill } from "../src/server/correction-prefill";
import { COPY_MAX_AGE_MS, resetCopyRefreshes } from "../src/server/ghl-copy";
import type { Defer } from "../src/server/ghl-copy";
import { guardianCardState } from "../src/server/guardian";
import { GuardianSection } from "../src/components/settings-sections";
import { OnboardingFormSection } from "../src/components/onboarding-sections";
import { ACTIVE, configFor, fakeGhl, importWorld, person, seedPlayers } from "./player-import-fixtures";
import type { FakeContact, FakeGhl } from "./player-import-fixtures";

/*
 * Issue #539 (PRD #535, slice 4, AC 6 and 7): Onboarding and Settings render their shell with no GHL request. The guardian card (Settings) and the correction form's parent
 * prefill (Onboarding) read the contact copy first (#538's `copyFirst`): the D1 copy with no GHL call, a copy older than 15 minutes refreshed after the response, and GHL
 * live only with no copy, inside the section's own Suspense. A local D1 and a fake GHL that records every call. Names are made up.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const FIELDS = [
  { id: "ps", name: "Program Status", fieldKey: "contact.program_status", dataType: "MULTIPLE_OPTIONS" },
  { id: "pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "MULTIPLE_OPTIONS" },
  { id: "pn", name: "Parent Name", fieldKey: "contact.parent_name", dataType: "TEXT" },
  { id: "pe", name: "Parent Email", fieldKey: "contact.parent_email", dataType: "TEXT" },
];
const bornAged = (age: number) => `${new Date().getUTCFullYear() - age}-01-01`;
/** A 15-year-old player whose contact holds a parent (so the guardian card is open and the correction form has a parent to fill). */
const kid = (): FakeContact => {
  const base = person("c1", "Ann", "One", { tags: ACTIVE, email: "ann@example.test" });
  return { ...base, dateOfBirth: bornAged(15), customFields: [...base.customFields, { id: "pn", value: "Pat Parent" }, { id: "pe", value: "pat.parent@example.test" }] };
};
const world = (): FakeGhl => ({ ...fakeGhl([kid()]), fields: FIELDS });

/** A `Defer` that keeps the work, as `ctx.waitUntil` does. */
function deferred() {
  const work: Promise<unknown>[] = [];
  const defer: Defer = promise => { work.push(promise); };
  return { defer, work, settle: () => Promise.all(work) };
}

/** The player account `player-1`, linked to `c1` by an approved registration a guardian filled in. */
async function linkPlayer(database: D1Database) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES ('player-1','Ann','ann@example.test','player','active',1,NULL,0,0)").run();
  await database.prepare("INSERT INTO onboarding_submissions(id,player_email,answers_json,files_json,status,ghl_contact_id,player_account_id) VALUES ('s1','ann@example.test',?,'[]','approved','c1','player-1')")
    .bind(JSON.stringify({ respondentRole: "guardian", parentName: "Rita Parent", guardianEmail: "rita@example.test" })).run();
  return { id: "player-1", email: "ann@example.test", name: "Ann" };
}

/** A sent-back registration a guardian filled in with no parent name or email, so the correction form asks for the parent fill. */
const sentBack = (): OnboardingAnswers => ({ ...emptyAnswers(), respondentRole: "guardian", parentName: "", guardianEmail: "" });

test("AC 6: the Settings guardian card with a D1 copy makes no GHL request; a stale copy renders as it is and is refreshed once after the response", async () => {
  resetCopyRefreshes();
  const { proxy, database } = await importWorld();
  try {
    const state = world(), config = configFor(state);
    await seedPlayers(config, database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    const account = await linkPlayer(database), { defer, work, settle } = deferred();
    let configs = 0;
    const getConfig = async () => { configs++; return config; };
    state.calls = [];
    const fresh = await guardianCardState(database, account, getConfig, defer);
    assert.equal(fresh.access, "eligible", JSON.stringify(fresh));
    assert.deepEqual(fresh.prefill, { name: "Rita Parent", email: "rita@example.test" });
    assert.deepEqual(state.calls, [], "fresh copy: no GHL request");
    assert.equal(work.length, 0, "fresh copy: no refresh");
    // Stale: the card still answers from D1 at once; one refresh (GHL reads only) runs after it.
    await database.prepare("UPDATE player_contacts SET contact_copied_at = ? WHERE contact_id = 'c1'").bind(new Date(Date.now() - COPY_MAX_AGE_MS - 60_000).toISOString()).run();
    const stale = await guardianCardState(database, account, getConfig, defer);
    assert.equal(stale.access, "eligible");
    assert.equal(work.length, 1, "the refresh is handed to waitUntil, not awaited");
    await settle();
    assert.ok(state.calls.length > 0 && state.calls.every(call => call.method === "GET"), "the refresh only reads GHL");
    assert.ok(configs >= 2);
  } finally { await proxy.dispose(); }
});

test("AC 6: with no D1 copy the guardian card reads GHL live (inside its own Suspense), as before; GHL down stays inside the card", async () => {
  resetCopyRefreshes();
  const { proxy, database } = await importWorld();
  try {
    const state = world(), config = configFor(state);
    await seedPlayers(config, database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    await database.prepare("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL WHERE contact_id = 'c1'").run();
    const account = await linkPlayer(database), { defer, work } = deferred();
    state.calls = [];
    const live = await guardianCardState(database, account, async () => config, defer);
    assert.equal(live.access, "eligible");
    assert.ok(state.calls.some(call => call.path === "/contacts/c1"), "no copy: GHL live");
    assert.equal(work.length, 0);
    state.fail = 503;
    const down = await guardianCardState(database, account, async () => config, defer);
    assert.equal(down.access, "unavailable");
    assert.ok(down.error);
  } finally { await proxy.dispose(); }
});

test("AC 6: the correction form's parent prefill reads the D1 copy with no GHL request; a lead with no copy is read live, as before", async () => {
  resetCopyRefreshes();
  const { proxy, database } = await importWorld();
  try {
    const state = world(), config = configFor(state);
    await seedPlayers(config, database, { id: "admin-1" }, [{ contactId: "c1", status: "active" }]);
    const { defer, work } = deferred();
    state.calls = [];
    const copied = await correctionPrefill(sentBack(), "c1", async () => config, { database, defer });
    assert.deepEqual([copied.answers.parentName, copied.answers.guardianEmail, copied.filled.sort()], ["Pat Parent", "pat.parent@example.test", ["guardianEmail", "parentName"]]);
    assert.deepEqual(state.calls, [], "the D1 copy: no GHL request");
    assert.equal(work.length, 0);
    // A lead (no `player_contacts` row): GHL live, in the streamed section only.
    await database.prepare("DELETE FROM player_contacts WHERE contact_id = 'c1'").run();
    const live = await correctionPrefill(sentBack(), "c1", async () => config, { database, defer });
    assert.equal(live.answers.parentName, "Pat Parent");
    assert.ok(state.calls.some(call => call.path === "/contacts/c1"), "no copy: GHL live");
    assert.ok(state.calls.every(call => call.method === "GET"), "GHL is only read");
  } finally { await proxy.dispose(); }
});

/** A GHL client stub that counts every request (the whole network: `fetch`). */
function countingFetch() {
  const real = globalThis.fetch, calls: string[] = [];
  globalThis.fetch = (async (input: unknown) => { calls.push(String(input)); throw new Error("no network in this test"); }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = real; } };
}

test("AC 6: before the shell, /settings and /onboarding?from= hand GHL work to a Suspense section and run none of it ", async () => {
  const settings = read("src/app/(app)/settings/page.tsx"), onboarding = read("src/app/(app)/onboarding/page.tsx");
  // The pages' own code imports nothing that reads GHL.
  for (const [name, page] of [["settings", settings], ["onboarding", onboarding]] as const) {
    assert.doesNotMatch(page, /server\/ghl"|ghlConfig|guardianCardState|correctionPrefill|getLeadContact|resolveOwnContact|playerProfile\(/, `${name} page`);
  }
  assert.match(settings, /<Suspense fallback=\{GUARDIAN_PLACEHOLDER\}><GuardianSection \/><\/Suspense>/);
  assert.match(onboarding, /<Suspense fallback=\{ONBOARDING_PLACEHOLDER\}><OnboardingFormSection from=\{from\} \/><\/Suspense>/);
  // The placeholders draw the page title (Onboarding) and the card's frame (Settings), so the shell and title do not wait for GHL.
  const sections = read("src/components/onboarding-sections.tsx");
  assert.match(sections, /export const ONBOARDING_PLACEHOLDER = \(\n\s+<div className="admin-grid onboarding-page" aria-busy="true">\n\s+<DashboardHeader \{\.\.\.ONBOARDING_TITLE\} \/>/);
  assert.match(read("src/components/onboarding-form.tsx"), /<DashboardHeader \{\.\.\.ONBOARDING_TITLE\}/);
  assert.match(read("src/components/settings-sections.tsx"), /<Card className="settings-guardian-card settings-guardian-loading">/);
});

/** The section guard as the layout's gates answer it. */
const guardOf = (gate: AppGate): SectionGuard => async options => userOfGate(gate, options);
const user = (role: string) => ({ id: `acc-${role}`, name: role, email: `${role}@example.test`, role, status: "active", hubs: [] }) as never;

test("decision 11: the streamed sections run the guard first and read nothing for a session that may not see them", async () => {
  const { calls, restore } = countingFetch();
  try {
    for (const gate of [{ kind: "redirect", to: "/login" }, { kind: "open", user: user("player"), deps: null, screen: null, home: null, invoice: true, locked: true, messaging: false }] as AppGate[]) {
      assert.equal(await GuardianSection({ guard: guardOf(gate) }), null);
      assert.equal(await OnboardingFormSection({ from: "sub-1", guard: guardOf(gate) }), null);
    }
    // The wrong role: a staff member has no guardian card; a player cannot onboard.
    assert.equal(await GuardianSection({ guard: guardOf({ kind: "open", user: user("staff"), deps: null, screen: null, home: null, invoice: false, locked: false, messaging: false }) }), null);
    assert.equal(await OnboardingFormSection({ guard: guardOf({ kind: "open", user: user("player"), deps: null, screen: null, home: null, invoice: false, locked: false, messaging: false }) }), null);
    assert.deepEqual(calls, []);
  } finally { restore(); }
});

test("AC 7: the dialogs on Onboarding and Settings load their code with next/dynamic and mount only while open; the sign-in history is read when its section opens", () => {
  const lazy = read("src/components/lazy-confirm-modal.tsx");
  assert.match(lazy, /dynamic\(\(\) => import\("@fxp\/design-system\/modal"\)\.then\(module => module\.ConfirmModal\)/);
  for (const [file, mount] of [
    ["src/components/onboarding-form.tsx", /\{confirmClear && \(\s*<LazyConfirmModal open /],
    ["src/components/privacy-settings-card.tsx", /\{confirming && <LazyConfirmModal open /],
    ["src/components/ghl-sync-card.tsx", /const modal = confirming && \(\s*<LazyConfirmModal\s+open\n/],
  ] as const) {
    const source = read(file);
    assert.doesNotMatch(source, /\bConfirmModal\b(?<!LazyConfirmModal)/, `${file}: no eager ConfirmModal`);
    assert.match(source, mount, `${file}: mounted only while open`);
  }
  // The design system exposes the modal on its own path, so the dynamic import is its own chunk.
  const pkg = JSON.parse(read("../shared/design-system/package.json")) as { exports: Record<string, unknown> };
  assert.deepEqual(pkg.exports["./modal"], { types: "./src/components/modal.tsx", default: "./src/components/modal.tsx" });
  const sessions = read("src/components/sign-in-sessions.tsx");
  assert.match(sessions, /if \(!opened\) return;\n\s+const controller = new AbortController\(\);/);
  assert.match(read("src/components/settings-view.tsx"), /<SignInSessions sectionValue="sessions" open=\{open\.includes\("sessions"\)\} \/>/);
});
