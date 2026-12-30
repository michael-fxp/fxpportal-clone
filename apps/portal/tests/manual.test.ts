import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { breadcrumbsFor, buildNav, searchPages } from "../src/lib/nav";
import { HUBS, roleLabels, ROLES, STAFF_HUBS } from "../src/lib/hubs";
import { MANUAL_SUBSECTIONS, userManagement } from "../src/data/manual/user-management";
import { MANUALS, manualById } from "../src/data/manual";
import { CV_PLAYER_LABEL, CV_STATUS_LABEL, CV_STORED_STATUSES, canMoveCv } from "../src/lib/cv";
import { CV_FAILED_SUBJECT, CV_MAIL_BUTTON, CV_READY_SUBJECT } from "../src/lib/cv-mail";
import { MANUAL_CV_PATHS, MANUAL_CV_PLAYERS, manualCvPathsValid, samplePdf } from "../scripts/manual-cv-data";
import { APPROVAL_SUBJECT_CORRECTED, APPROVAL_SUBJECT_NEW } from "../src/data/manual/onboarding";
import { approvalMail, APPROVAL_REVIEW_LABEL } from "../src/lib/approval-notice";
import { withDefaults } from "../src/lib/onboarding";
import { PAYMENT_LINK_BUTTON, PAYMENT_LINK_SUBJECT } from "../src/lib/payment-link";
import { PLAYER_INVITE_BUTTON, PLAYER_INVITE_SUBJECT } from "../src/lib/player-invite-mail";
import { STAFF_INVITE_SUBJECT } from "../src/lib/staff-auth-mail";

/* Plan 0099: the admin-only User Manual page. */
const nav = (role: string) => buildNav({ role, hubs: STAFF_HUBS.map(hub => hub.key) });
const items = (role: string) => nav(role).flatMap(group => group.items);

test("admins see User Manual with the book icon, in its own pinned group directly above Workspaces (plan 0103)", () => {
  const groups = nav("admin");
  const workspaces = groups.findIndex(group => group.items.some(item => item.href === "/workspaces"));
  assert.deepEqual(groups[workspaces - 1]?.items.map(item => [item.label, item.icon, item.href]), [["User Manual", "book", "/manual"]]);
  assert.equal(groups[workspaces - 1]?.pinned, true);
  assert.match(readFileSync(resolve("../shared/design-system/src/styles/app.css"), "utf8"), /\.app-nav-group--pinned\+\.app-nav-group--pinned\{margin-top:0\}/);
});

test("staff, closers and players do not see User Manual in the sidebar or the page search", () => {
  for (const role of ["staff", "closer", "player"]) {
    assert.ok(!items(role).some(item => item.href === "/manual"), role);
    assert.ok(!searchPages(nav(role), "manual").some(page => page.id === "/manual"), role);
  }
  assert.ok(searchPages(nav("admin"), "manual").some(page => page.id === "/manual"));
});

test("the breadcrumb is Dashboard > User Manual, and Dashboard > User Manual > <title> on a manual page (plan 0103)", () => {
  assert.deepEqual(breadcrumbsFor("/manual", "admin"), [{ label: "Dashboard", href: "/" }, { label: "User Manual" }]);
  assert.deepEqual(breadcrumbsFor("/manual/onboarding", "admin", "Onboarding"), [{ label: "Dashboard", href: "/" }, { label: "User Manual", href: "/manual" }, { label: "Onboarding" }]);
  assert.deepEqual(breadcrumbsFor("/manual/onboarding", "admin").at(-1), { label: "Manual" });
});

test("the layout sends anyone but an admin to /forbidden", () => {
  const layout = readFileSync(resolve("src/app/(app)/manual/layout.tsx"), "utf8");
  assert.ok(layout.includes('await staffPage("manual.view");'), "issue #274: through can(), in staffPage");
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
  assert.match(player, /one time only\. It works until the place held date at 23:59 player time\. It works at least 72 hours/);
  // Issue #900: the invite and the reset each state the generated password, Regenerate, the one more showing and the forced change.
  for (const role of ["admin", "staff", "closer"]) {
    const part = userManagement.roles.find(item => item.role === role)!;
    for (const step of [/made for this account only/, /click Regenerate/, /cannot show the password again/, /must change this password at the first sign-in/]) assert.match(part.create.join(" "), step, `${role} create`);
    for (const step of [/Click Reset password\./, /new password for this account only/, /click Regenerate/, /signs the user out/, /cannot show an old password/]) assert.match(part.resendInvite.join(" "), step, `${role} reset`);
    assert.doesNotMatch([...part.create, ...part.resendInvite].join(" "), /default password/i, role);
  }
  assert.match(userManagement.roles.find(part => part.role === "player")!.resendInvite.join(" "), /Reset password is not available for players\./);
});

test("the page does not show the default password value", () => {
  const page = readFileSync(resolve("src/app/(app)/manual/page.tsx"), "utf8") + readFileSync(resolve("src/app/(app)/manual/[id]/page.tsx"), "utf8") + readFileSync(resolve("src/components/manual-index.tsx"), "utf8") + readFileSync(resolve("src/components/manual-page.tsx"), "utf8");
  assert.ok(!page.includes("DEFAULT_PASSWORD") && !readFileSync(resolve("src/data/manual/user-management.ts"), "utf8").includes("DEFAULT_PASSWORD"));
});

/* Plan 0101: the table of manuals, screenshots and the Onboarding manual. */
test("the registry lists User management, Onboarding, CV Review then Line library, unique ids, each with text and steps", () => {
  assert.deepEqual(MANUALS.map(manual => [manual.id, manual.title]), [["user-management", "User management"], ["onboarding", "Onboarding"], ["cv-review", "CV Review"], ["line-library", "Line library"], ["shortlist", "Shortlist form"], ["referrals", "Referrals"]]);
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

test("every manual line is STE: no should or may, sentences of 20 words or fewer, 25 in User management", () => {
  for (const manual of MANUALS) for (const step of manual.sections) for (const line of step.lines) {
    assert.doesNotMatch(line, /\b(should|may)\b/i, `${manual.id}: ${line}`);
    const max = manual.id === "user-management" ? 25 : 20;
    for (const sentence of line.split(/(?<=\.)\s+/)) assert.ok(sentence.split(/\s+/).length <= max, `too long: ${sentence}`);
  }
});

test("each image exists under public/, is a webp under 300 KB, has alt text and the 1280 by 800 size", () => {
  const images = MANUALS.flatMap(manual => manual.sections.flatMap(step => (step.image ? [step.image] : [])));
  assert.ok(images.length >= 27, `${images.length} images`);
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
  assert.match(fact("Email: payment link to the player", "Link valid for") ?? "", /held date, 23:59.*72 hours.*30 days/);
  assert.equal(fact("Email: activation link to the player", "Subject"), PLAYER_INVITE_SUBJECT);
  assert.equal(fact("Email: activation link to the player", "Button"), PLAYER_INVITE_BUTTON);
  assert.match(fact("Email: activation link to the player", "Link valid for") ?? "", /held date, 23:59.*72 hours.*30 days/);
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

test("a row opens /manual/<id>, ?open=<id> redirects there, an unknown id is a 404, and the screenshot script only runs locally and blocks writes (plan 0103)", () => {
  const index = readFileSync(resolve("src/components/manual-index.tsx"), "utf8");
  assert.match(index, /router\.push\(`\/manual\/\$\{encodeURIComponent\(id\)\}`\)/);
  assert.match(index, /onRowClick=/);
  assert.ok(!index.includes("Modal"), "no manual modal");
  const page = readFileSync(resolve("src/app/(app)/manual/page.tsx"), "utf8");
  assert.match(page, /if \(manual\) redirect\(`\/manual\/\$\{encodeURIComponent\(manual\.id\)\}`\)/);
  const detail = readFileSync(resolve("src/app/(app)/manual/[id]/page.tsx"), "utf8");
  assert.match(detail, /if \(!manual\) notFound\(\)/);
  assert.match(readFileSync(resolve("src/components/manual-page.tsx"), "utf8"), /useCrumbTitle\(manual\.title\)/);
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

/* Plan 0102: the CV Review manual. */
test("CV Review: each step starts with its role, in flow order, with each status label of the admin and the player", () => {
  const manual = manualById("cv-review")!, titles = manual.sections.map(step => step.title), text = manual.sections.flatMap(step => step.lines).join(" ");
  for (const title of titles.slice(1)) assert.match(title, /^(Player|Admin|Admin and player|Email): /, title);
  const order = ["Player: open the CV Upload tab and add your CV", "Admin: check the own CV", "Email: the CV needs a change", "Player: fill in the CV form", "Admin: upload the prepared CV", "Email: the CV is ready to review", "Player: review the CV", "Admin: upload the changed CV", "Admin and player: the approved CV"];
  assert.deepEqual(order.map(title => titles.indexOf(title)), [...order.map(title => titles.indexOf(title))].sort((a, b) => a - b));
  assert.ok(order.every(title => titles.includes(title)));
  for (const status of ["not_started", ...CV_STORED_STATUSES] as const) {
    assert.ok(text.includes(CV_STATUS_LABEL[status]), status);
    assert.ok(text.includes(CV_PLAYER_LABEL[status]), status);
  }
});

test("CV Review: the two emails have the subjects and the button of lib/cv-mail, at the failed check and at sent to player", () => {
  const manual = manualById("cv-review")!, titles = manual.sections.map(step => step.title);
  const fact = (title: string, label: string) => manual.sections.find(step => step.title === title)?.facts?.find(item => item.label === label)?.value;
  assert.equal(fact("Email: the CV needs a change", "Subject"), CV_FAILED_SUBJECT);
  assert.equal(fact("Email: the CV is ready to review", "Subject"), CV_READY_SUBJECT);
  for (const title of ["Email: the CV needs a change", "Email: the CV is ready to review"]) assert.equal(fact(title, "Button"), CV_MAIL_BUTTON);
  assert.equal(titles.indexOf("Email: the CV needs a change"), titles.indexOf("Admin: check the own CV") + 1);
  assert.equal(titles.indexOf("Email: the CV is ready to review"), titles.indexOf("Admin: upload the prepared CV") + 1);
  for (const name of ["admin-queue", "admin-own-check", "admin-for-review", "admin-revision", "admin-approved", "player-add", "player-own-failed", "player-ready", "player-pdf", "player-approved"])
    assert.ok(manual.sections.some(step => step.image?.src === `/manual/cv-review/${name}.webp`), name);
  for (const title of ["Player: fill in the CV form", "Admin: move the form to review"]) assert.equal(manual.sections.find(step => step.title === title)?.image, undefined, title);
});

test("CV Review seed: made-up @example.test players, one per status, each reached only by moves canMoveCv allows; the sample PDF is a PDF", () => {
  assert.equal(MANUAL_CV_PLAYERS.length, CV_STORED_STATUSES.length + 1);
  for (const player of MANUAL_CV_PLAYERS) assert.match(player.email, /^manual-cv-[a-z-]+@example\.test$/);
  assert.ok(manualCvPathsValid());
  for (const path of Object.values(MANUAL_CV_PATHS)) for (const move of path) assert.ok(canMoveCv(move.actor, move.from, move.to) || (move.from === "not_started" && move.to === "own_check"), `${move.from} to ${move.to}`);
  const pdf = new TextDecoder().decode(samplePdf("Finn Sample"));
  assert.ok(pdf.startsWith("%PDF-1.4") && pdf.trimEnd().endsWith("%%EOF") && pdf.includes("(Finn Sample) Tj"));
});
