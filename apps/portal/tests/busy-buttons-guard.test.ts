// Issue #898 (acceptance criterion 20): a button in an onboarding screen that sends a request, or changes the page, without `useBusyAction` fails this test, which names the file.
import assert from "node:assert/strict";
import test from "node:test";
import { ONBOARDING_PAGES, busyFindings, sourceReader } from "./busy-buttons";
import type { ReadSource } from "./busy-buttons";

const read = sourceReader(new URL("../src/", import.meta.url).pathname);

/** Files that send with no press, or that are outside the scope of issue #898. Each needs its reason; a file with a button in the flow does not belong here. */
const ALLOWED: Record<string, string> = {
  "components/player-wizard.tsx": "My details are correct shows its result at once and saves in the background (#757, decision 10)",
  "components/use-shortlist-draft.ts": "the Shortlist draft saves itself, with no press (decision 10)",
  "components/web-vitals-reporter.tsx": "page timings, sent with no press",
  "components/upgrade-offer-prompt.tsx": "records that the offer was seen, with no press",
  "components/portal-shell.tsx": "the staff frame: not audited (scope, Out)",
  "components/guardian-frame.tsx": "the parent frame: not audited (scope, Out)",
  "components/notifications.tsx": "the notifications bell: not audited (scope, Out)",
  "components/double-window-alert.tsx": "the window alert: a screen after the player is Active (scope, Out)",
  "components/membership-page.tsx": "Membership: a screen after the player is Active (scope, Out)",
  "components/player-opportunities.tsx": "Opportunities: a screen after the player is Active (scope, Out)",
  "components/payments-card.tsx": "the staff payments card: money housekeeping (staff table, Out)",
  "components/adjust-due-card.tsx": "Adjust amount due: a change after the plan is agreed (staff table, Out)",
  "components/plan-change-card.tsx": "the staff plan change: a change after the plan is agreed (staff table, Out)",
  "components/payment-task-list.tsx": "payment tasks: money housekeeping (staff table, Out)",
  "components/cv-partner-copy.tsx": "the partner copy of a CV: not a step a player waits on (not in the staff table)",
  "components/cv-partner-review.tsx": "the partner copy of a CV: not a step a player waits on (not in the staff table)",
  "components/editor-deliverables.tsx": "the editor's deliverables: not in the staff table",
};

/** Still to do: the files of the slices that are not built yet. A slice removes its files from this list; the last slice removes the list. */
const TODO = [
  // Slice 2, account access.
  "components/login-form.tsx", "components/launch-flow.tsx", "components/reset-password-form.tsx", "components/change-password-form.tsx", "lib/new-link-request.ts",
  // Slice 3, payment.
  "components/pay-form.tsx", "components/payment-wizard.tsx", "components/payment-forms.tsx", "components/plan-change-request.tsx", "components/invoice-details-screen.tsx", "components/pay-rest-card.tsx",
  // Slice 4, player steps.
  "components/welcome-video.tsx", "components/cv-card.tsx", "components/withdraw-button.tsx", "components/cv-answers-form.tsx", "components/too-few-clips.tsx", "components/player-video-board.tsx",
  "components/video-card-modal.tsx", "components/shortlist-form.tsx", "components/settle-date-card.tsx",
  // Slice 5, staff.
  "components/onboarding-form.tsx", "components/player-approval-detail.tsx", "components/payment-link-button.tsx", "components/payment-plan-review.tsx", "components/cv-review-detail.tsx",
  "components/cv-attach-panel.tsx", "components/video-boards.tsx",
];

test("every onboarding page is found, so the guard reads the real screens", () => {
  assert.deepEqual(ONBOARDING_PAGES.filter(page => read(page) === undefined), []);
});

test("no onboarding screen sends a request or changes the page without useBusyAction", () => {
  const found = busyFindings(ONBOARDING_PAGES, read);
  const open = found.filter(finding => !(finding.file in ALLOWED) && !TODO.includes(finding.file));
  assert.deepEqual(open.map(finding => `${finding.file}: ${finding.problem}`), [], "wrap the button's work in useBusyAction().run() from @fxp/design-system and pass `busy` to the button");
  const files = new Set(found.map(finding => finding.file));
  assert.deepEqual(Object.keys(ALLOWED).filter(file => !files.has(file)), [], "an allowed file that no longer needs its entry: remove it");
  assert.deepEqual(TODO.filter(file => !files.has(file)), [], "a file that is done: remove it from the still-to-do list");
});

test("a new button that sends without the helper is found and named; with the helper it passes", () => {
  const page = `import { NewStep } from "@/components/new-step";\nexport default function Page() { return <NewStep />; }`;
  const bare = `"use client";\nimport { useState } from "react";\nexport function NewStep() { const [busy, setBusy] = useState(false);\n  async function save() { setBusy(true); await fetch("/api/player/new-step", { method: "POST" }); setBusy(false); }\n  return <button disabled={busy} onClick={save}>Save</button>; }`;
  const helped = `"use client";\nimport { useBusyAction } from "@fxp/design-system";\nexport function NewStep() { const action = useBusyAction();\n  return <button onClick={() => void action.run(async () => { await fetch("/api/player/new-step", { method: "POST" }); })}>Save</button>; }`;
  const tree = (step: string, extra: Record<string, string> = {}): ReadSource => path => ({ "app/(app)/player/new/page.tsx": page, "components/new-step.tsx": step, ...extra })[path];
  const check = (step: string, extra?: Record<string, string>) => busyFindings(["app/(app)/player/new/page.tsx"], tree(step, extra));
  assert.deepEqual(check(bare), [{ file: "components/new-step.tsx", problem: "sends without useBusyAction" }]);
  assert.deepEqual(check(helped), []);
  assert.deepEqual(check(helped.replace("const action", "const [busy, setBusy] = useState(false); const action")), [{ file: "components/new-step.tsx", problem: "keeps its own busy flag" }]);
  // A page change with `location` counts, a read with fetch does not, and a comment that names the hook does not pass.
  assert.equal(check(`"use client";\nexport function NewStep() { return <button onClick={() => location.assign("/player/home")}>Go</button>; }`).length, 1);
  assert.deepEqual(check(`"use client";\nexport function NewStep() { return <button onClick={() => void fetch("/api/player/home")}>Load</button>; }`), []);
  assert.equal(check(bare.replace("export function", "// useBusyAction() is not used here\nexport function")).length, 1);
  // A helper file with no button passes when the screen that calls it uses the hook, and is named when one does not.
  const helper = { "lib/send-step.ts": `export const sendStep = () => fetch("/api/player/new-step", { method: "POST" });` };
  const calls = (hook: string) => `"use client";\nimport { sendStep } from "@/lib/send-step";\nexport function NewStep() { ${hook} return <button onClick={() => void sendStep()}>Save</button>; }`;
  assert.deepEqual(check(calls("const action = useBusyAction();"), helper), []);
  assert.deepEqual(check(calls(""), helper), [{ file: "lib/send-step.ts", problem: "sends without useBusyAction" }]);
  // A layout around the page is read too, and server code (no "use client" above it) is not.
  const layout = { "app/(app)/layout.tsx": `import { NewStep } from "@/components/new-step";\nexport default function Layout() { return <NewStep />; }` };
  assert.equal(busyFindings(["app/(app)/player/other/page.tsx"], tree(bare, { ...layout, "app/(app)/player/other/page.tsx": "export default function Page() { return null; }" })).length, 1);
  assert.deepEqual(check(bare.replace(`"use client";\n`, "")), []);
});
