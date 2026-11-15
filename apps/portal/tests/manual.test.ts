import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { breadcrumbsFor, buildNav, searchPages } from "../src/lib/nav";
import { HUBS, roleLabels, ROLES, STAFF_HUBS } from "../src/lib/hubs";
import { MANUAL_SUBSECTIONS, userManagement } from "../src/data/manual/user-management";
import { MANUALS, manualById } from "../src/data/manual";
import { APPROVAL_SUBJECT_CORRECTED, APPROVAL_SUBJECT_NEW } from "../src/data/manual/onboarding";
import { approvalMail, APPROVAL_REVIEW_LABEL } from "../src/lib/approval-notice";
import { withDefaults } from "../src/lib/onboarding";
import { PAYMENT_LINK_BUTTON, PAYMENT_LINK_SUBJECT } from "../src/lib/payment-link";
import { PLAYER_INVITE_BUTTON, PLAYER_INVITE_SUBJECT } from "../src/lib/player-invite-mail";
import { STAFF_INVITE_SUBJECT } from "../src/lib/staff-auth-mail";

/* Plan 0099: the admin-only User Manual page. */
const nav = (role: string) => buildNav({ role, hubs: STAFF_HUBS.map(hub => hub.key) });
const items = (role: string) => nav(role).flatMap(group => group.items);

test("admins see User Manual with the book icon, in its own group directly under Users", () => {
  const groups = nav("admin");
  const users = groups.findIndex(group => group.items.some(item => item.href === "/users"));
  assert.deepEqual(groups[users + 1]?.items.map(item => [item.label, item.icon, item.href]), [["User Manual", "book", "/manual"]]);
});

test("staff, closers and players do not see User Manual in the sidebar or the page search", () => {
  for (const role of ["staff", "closer", "player"]) {
    assert.ok(!items(role).some(item => item.href === "/manual"), role);
    assert.ok(!searchPages(nav(role), "manual").some(page => page.id === "/manual"), role);
  }
  assert.ok(searchPages(nav("admin"), "manual").some(page => page.id === "/manual"));
});

test("the breadcrumb is Dashboard > User Manual", () => {
  assert.deepEqual(breadcrumbsFor("/manual", "admin"), [{ label: "Dashboard", href: "/" }, { label: "User Manual" }]);
});

test("the layout sends anyone but an admin to /forbidden", () => {
  const layout = readFileSync(resolve("src/app/(app)/manual/layout.tsx"), "utf8");
  assert.ok(layout.includes('if (current?.user.role !== "admin") redirect("/forbidden");'));
});

test("every role has one part with all five subsections, no empty step, labels from hubs.ts", () => {
  assert.deepEqual(userManagement.roles.map(part => part.role), [...ROLES]);
  for (const part of userManagement.roles) {
    assert.equal(part.label, roleLabels[part.role]);
    for (const [key] of MANUAL_SUBSECTIONS) {
      const steps = part[key] as string[];
      assert.ok(steps.length > 0, `${part.role} ${key}`);
      for (const step of steps) {
        assert.ok(step.trim().length > 0);
        assert.doesNotMatch(step, /\b(should|may)\b|;/i, `${part.role} ${key}: ${step}`);
        for (const sentence of step.split(/(?<=\.)\s+/)) assert.ok(sentence.split(/\s+/).length <= 25, `too long: ${sentence}`);
      }
    }
  }
  assert.deepEqual(userManagement.staffWorkspaces.map(row => row.label), STAFF_HUBS.map(hub => hub.label));
  const staff = userManagement.roles.find(part => part.role === "staff")!.access.join(" ");
  assert.match(staff, /Highlight Editors is off by default/);
  assert.match(staff, new RegExp(`cannot give ${HUBS[0].label} to staff`));
  const player = userManagement.roles.find(part => part.role === "player")!.create.join(" ");
  assert.match(player, /cannot make a player account with Invite user/);
  assert.match(player, /one time only\. It is valid for 24 hours/);
  for (const role of ["admin", "staff", "closer"]) assert.match(userManagement.roles.find(part => part.role === role)!.create.join(" "), /must change the default password at the first sign-in/);
});

test("the page does not show the default password value", () => {
  const page = readFileSync(resolve("src/app/(app)/manual/page.tsx"), "utf8") + readFileSync(resolve("src/components/manual-index.tsx"), "utf8");
  assert.ok(!page.includes("DEFAULT_PASSWORD") && !readFileSync(resolve("src/data/manual/user-management.ts"), "utf8").includes("DEFAULT_PASSWORD"));
});

/* Plan 0101: the table of manuals, screenshots and the Onboarding manual. */
test("the registry lists User management then Onboarding, unique ids, each with text and steps", () => {
  assert.deepEqual(MANUALS.map(manual => [manual.id, manual.title]), [["user-management", "User management"], ["onboarding", "Onboarding"]]);
  assert.equal(new Set(MANUALS.map(manual => manual.id)).size, MANUALS.length);
  for (const manual of MANUALS) {
    assert.ok(manual.summary.trim() && manual.lastChecked.trim() && manual.sections.length > 0, manual.id);
    assert.equal(new Set(manual.sections.map(step => step.title)).size, manual.sections.length, `${manual.id}: step titles are unique`);
    for (const step of manual.sections) {
      assert.ok(step.title.trim() && step.lines.length > 0, step.title);
      for (const line of step.lines) assert.ok(line.trim().length > 0, step.title);
    }
  }
  assert.equal(manualById("onboarding")?.title, "Onboarding");
  assert.equal(manualById("nope"), undefined);
  assert.equal(manualById(null), undefined);
});

test("every manual line is STE: no should or may, sentences of 20 words or fewer in Onboarding, 25 in User management", () => {
  for (const manual of MANUALS) for (const step of manual.sections) for (const line of step.lines) {
    assert.doesNotMatch(line, /\b(should|may)\b/i, `${manual.id}: ${line}`);
    const max = manual.id === "onboarding" ? 20 : 25;
    for (const sentence of line.split(/(?<=\.)\s+/)) assert.ok(sentence.split(/\s+/).length <= max, `too long: ${sentence}`);
  }
});

test("each image exists under public/, is a webp under 300 KB, has alt text and the 1280 by 800 size", () => {
  const images = MANUALS.flatMap(manual => manual.sections.flatMap(step => (step.image ? [step.image] : [])));
  assert.ok(images.length >= 15, `${images.length} images`);
  for (const image of images) {
    const file = resolve("public", image.src.replace(/^\//, ""));
    assert.ok(image.src.startsWith("/manual/") && image.src.endsWith(".webp") && existsSync(file), image.src);
    assert.ok(statSync(file).size < 300 * 1024, `${image.src} is over 300 KB`);
    assert.ok(image.alt.trim().length > 10, image.src);
    assert.deepEqual([image.width, image.height], [1280, 800]);
  }
});

test("User management shows the Users list, Invite user, Edit, Disable and Resend invitation, with labels from hubs.ts", () => {
  const manual = manualById("user-management")!;
  const srcs = manual.sections.flatMap(step => (step.image ? [step.image.src] : []));
  for (const name of ["users-list", "invite-user", "edit-user", "disable-user", "resend-invite", "account-page"]) assert.ok(srcs.includes(`/manual/user-management/${name}.webp`), name);
  for (const role of ROLES) assert.ok(manual.sections.some(step => step.title.startsWith(`${roleLabels[role]}: `)), role);
  const staffEmail = manual.sections.find(step => step.facts?.some(fact => fact.value === STAFF_INVITE_SUBJECT));
  assert.ok(staffEmail?.facts?.some(fact => fact.label === "Link valid for" && fact.value === "7 days"));
});

test("Onboarding goes from the form to the first sign-in, each email with its subject, recipient and validity from the lib constants", () => {
  const manual = manualById("onboarding")!, titles = manual.sections.map(step => step.title);
  assert.equal(titles.indexOf("Fill in the Onboard Player form"), 1);
  assert.equal(titles.at(-1), "The first sign-in of the player");
  const fact = (title: string, label: string) => manual.sections.find(step => step.title === title)?.facts?.find(item => item.label === label)?.value;
  assert.equal(fact("Email: payment link to the player", "Subject"), PAYMENT_LINK_SUBJECT);
  assert.equal(fact("Email: payment link to the player", "Button"), PAYMENT_LINK_BUTTON);
  assert.equal(fact("Email: payment link to the player", "Link valid for"), "24 hours");
  assert.equal(fact("Email: activation link to the player", "Subject"), PLAYER_INVITE_SUBJECT);
  assert.equal(fact("Email: activation link to the player", "Button"), PLAYER_INVITE_BUTTON);
  assert.equal(fact("Email: activation link to the player", "Link valid for"), "24 hours");
  assert.equal(fact("Email: registration to the Player Approvers", "Button"), APPROVAL_REVIEW_LABEL);
  const notice = { submissionId: "s", answers: withDefaults({ firstName: "Ana", lastName: "Test" }), closer: "C", baseUrl: "http://localhost:3000" };
  assert.equal(approvalMail({ ...notice, resubmitted: false }).subject, APPROVAL_SUBJECT_NEW.replace("<player name>", "Ana Test"));
  assert.equal(approvalMail({ ...notice, resubmitted: true }).subject, APPROVAL_SUBJECT_CORRECTED.replace("<player name>", "Ana Test"));
  for (const step of manual.sections.filter(item => item.title.startsWith("Email: "))) {
    assert.ok(step.image?.src.includes("/email-"), step.title);
    assert.equal(step.image?.caption, "Preview. The look can change in your email program.");
    assert.ok(step.facts?.some(item => item.label === "To"), step.title);
  }
});

test("the page renders the client index with ?open sync, and the screenshot script only runs locally and blocks writes", () => {
  const index = readFileSync(resolve("src/components/manual-index.tsx"), "utf8");
  assert.match(index, /params\.get\("open"\)/);
  assert.match(index, /router\.back\(\)/);
  assert.match(index, /onRowClick=/);
  const script = readFileSync(resolve("scripts/manual-screenshots.ts"), "utf8");
  assert.match(script, /only localhost is allowed/);
  assert.match(script, /"--local"/);
  assert.match(script, /request\.method\(\) === "GET"/);
});

test("no two manual images are byte-identical (plan 0101 retro)", () => {
  const seen = new Map<string, string>();
  for (const manual of MANUALS) for (const step of manual.sections) if (step.image) {
    const hash = createHash("sha256").update(readFileSync(resolve("public", step.image.src.replace(/^\//, "")))).digest("hex");
    assert.ok(!seen.has(hash) || seen.get(hash) === step.image.src, `${step.image.src} is the same image as ${seen.get(hash)}`);
    seen.set(hash, step.image.src);
  }
});

test("the Summary column wraps, so the manual table is not wider than its card (plan 0101 retro)", () => {
  assert.match(readFileSync(resolve("src/components/manual-index.tsx"), "utf8"), /className="manual-summary"/);
  assert.match(readFileSync(resolve("src/app/globals.css"), "utf8"), /\.manual-summary\{[^}]*white-space:normal/);
});
