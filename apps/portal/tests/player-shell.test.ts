import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { playerDate, playerDateTime } from "../src/lib/dates";
import { birthLabel, cardPosition, eligibleCountries, eventDate } from "../src/lib/player-detail";
import { secondDueText } from "../src/lib/payment-plan";
import { deadlineText } from "../src/lib/letter-fields";
import { PLAYER_SHELL_ROLES, usesPlayerShell } from "../src/lib/player-wizard";
import { playerMenuPages, playerTabs } from "../src/components/player-portal-shell";

/* Issue #171: the player's own mobile-first frame, DD/MM/YYYY dates on player screens, the shared copy buttons. The 375px layout is checked in the browser (e2e 101-player-shell). */
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("players (and parents where it applies) get the player frame; staff keep the admin shell", () => {
  assert.deepEqual([...PLAYER_SHELL_ROLES], ["player", "parent"]);
  for (const role of ["admin", "staff", "closer"]) assert.equal(usesPlayerShell(role), false, role);
  assert.equal(usesPlayerShell("player"), true);
  const layout = source("../src/app/(app)/layout.tsx");
  assert.match(layout, /if \(usesPlayerShell\(user\.role\)\) \{[\s\S]*?return <PlayerPortalShell /);
  assert.match(layout, /return <PortalShell /);
});

test("the player frame has no breadcrumbs, search box, sidebar or role label", () => {
  const shell = source("../src/components/player-portal-shell.tsx").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.ok(!/breadcrumb|SearchField|Go to page|SidebarNav|SidebarUser|AppShell|roleLabels|Approver/.test(shell));
  assert.match(shell, /<PlayerShell name=\{name\}/);
  // Issue #368: the one journey tracker in place of the step strip.
  assert.ok(!/PlayerStepStrip/.test(shell));
  assert.match(shell, /tracker=\{trackerView && <JourneyTracker steps=\{trackerView\.steps\} subSteps=\{trackerView\.subSteps\}/);
  assert.match(shell, /const tabs = playerTabs\(groups, pathname\)/);
  assert.match(shell, /tabs=\{tabs\.length > 1 && <PlayerTabBar tabs=\{tabs\}/, "one tab (Home while the pages are locked) is no island");
});

test("no hero (card face and journey card) on the payment step: the gate (terms, payment wizard, proof sent) and Home's Payment step; My profile keeps its own header", () => {
  const shell = source("../src/components/player-portal-shell.tsx").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.match(shell, /const hero = pathname !== PLAYER_PROFILE && pathname !== PLAYER_MARKET && !payment && selected !== "onboarding" && !readinessHome && !liveHome;/);
  assert.match(shell, /card=\{hero\}/);
  assert.match(source("../src/app/(app)/layout.tsx"), /steps=\{steps\} payment=\{locked\}[ >]/);
});

test("owner review: no account menu at the top right (the bell stays); Sign out moved to Settings for the player frame; the position reaches the card", () => {
  const shell = source("../src/components/player-portal-shell.tsx").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.ok(!/ActionMenu|Your account|ds-player-shell__account|signOut/.test(shell));
  assert.match(shell, /actions=\{notifications \? <NotificationsBell /);
  assert.match(shell, /position=\{position\}/);
  const settings = source("../src/app/(app)/settings/page.tsx");
  assert.match(settings, /\{user && usesPlayerShell\(user\.role\) && <SignOutCard \/>\}/);
  assert.match(source("../src/components/sign-out-card.tsx"), /clearFootageDraft\(\);\s*await fetch\("\/api\/auth\/sign-out"/);
  assert.match(source("../src/app/(app)/layout.tsx"), /position=\{await ownPlayerPosition\(\)\}/);
});

test("the card's position chip: a known code or full name maps to the short code; other text is kept; none hides the chip", () => {
  assert.deepEqual(cardPosition(["CM", "ST"]), { code: "CM", name: "Central Midfielder" });
  assert.deepEqual(cardPosition(["st"]), { code: "ST", name: "Striker" });
  assert.deepEqual(cardPosition(["Centre Back"]), { code: "CB", name: "Centre Back" });
  assert.deepEqual(cardPosition(["Sweeper"]), { code: "Sweeper", name: "Sweeper" });
  assert.equal(cardPosition([]), undefined);
  assert.equal(cardPosition([" "]), undefined);
});

test("the tab pages: Home first, then the open pages (profile labelled Me), never a locked one", () => {
  const groups = [{ items: [{ label: "My profile", icon: "user" as const, href: "/player/profile" }] }, { items: [{ label: "Settings", icon: "settings" as const, href: "/settings", disabled: true }] }];
  assert.deepEqual(playerMenuPages(groups), [{ label: "Home", href: "/player/home" }, { label: "Me", href: "/player/profile" }]);
  assert.deepEqual(playerTabs(groups, "/player/profile"), [{ label: "Home", href: "/player/home", icon: "home", current: false }, { label: "Me", href: "/player/profile", icon: "user", current: true }]);
});

test("every date on player screens is DD/MM/YYYY", () => {
  assert.equal(playerDate("2026-11-26"), "26/11/2026");
  assert.equal(playerDate("2026-01-05"), "05/01/2026");
  assert.equal(playerDate("2026-11-26T23:30:00Z", "Asia/Manila"), "27/11/2026");
  assert.equal(playerDateTime("2026-11-26T15:04:00Z", "UTC"), "26/11/2026, 15:04");
  assert.equal(eventDate("2026-11-26T12:00:00Z", "UTC", true), "26/11/2026");
  assert.equal(birthLabel("2002-02-14", 24, true), "14/02/2002 (24)");
  assert.equal(secondDueText({ splitSecondMinor: 130000, splitDueDate: "2026-12-24", firstFundsOn: null }, playerDate), "€1,300.00 by 24/12/2026");
  assert.match(deadlineText(Date.parse("2026-11-27T10:00:00Z"), "UTC", "copy", playerDate), /^27\/11\/2026, 10:00 UTC$/);
  // The staff forms are unchanged.
  assert.equal(secondDueText({ splitSecondMinor: 130000, splitDueDate: "2026-12-24", firstFundsOn: null }), "€1,300.00 by December 24, 2026");
  // The player screens use it: the wizard's done lines, the revision history, the payment screen's texts, My profile's activity and date of birth.
  assert.match(source("../src/components/player-wizard.tsx"), /const doneText = \(iso: string\) => playerDateTime\(iso\);/);
  assert.match(source("../src/components/player-video-board.tsx"), /\{playerDate\(revision\.requestedAt\.slice\(0, 10\)\)\}/);
  const flow = source("../src/server/payment-flow.ts"), screen = flow.slice(flow.indexOf("const split = plan.payment_option"), flow.indexOf("canUpload: second.canUpload"));
  assert.ok(!screen.includes("longDate("), "the payment screen has no long dates");
  // Issue #362: the zone reads "New York time" on the player screens.
  assert.match(screen, /playerDeadlineText\(plan, playerDate\) \?\? playerDate\(plan\.offer_expires_on\)/);
  assert.match(source("../src/components/player-detail.tsx"), /birthLabel\(player\.dateOfBirth, player\.age, audience === "player"\)/);
});

test("one main action per step, pinned to the bottom on a phone", () => {
  const wizard = source("../src/components/player-wizard.tsx");
  // Issue #179: the welcome video has no "I watched" button. Issue #365: no Rules step, so no "I accept the rules".
  assert.ok(wizard.includes("My details are correct</Button></PrimaryAction>"));
  assert.ok(!wizard.includes("I watched the welcome video"));
  assert.ok(!wizard.includes("I accept the rules"));
  assert.equal(wizard.split("<PrimaryAction><Button").length - 1, 1);
});

test("uploads open the camera roll and files directly: no capture attribute forces the camera", () => {
  for (const file of ["../../shared/design-system/src/components/upload-dropzone.tsx", "../../shared/design-system/src/components/footage-form.tsx"]) {
    const text = source(file);
    assert.match(text, /type="file"/);
    assert.ok(!/\bcapture[=\s]/.test(text), file);
  }
});

test("Playwright's phone project runs at 375px (iPhone SE width)", () => {
  assert.match(source("../playwright.config.ts"), /name: "mobile", use: \{[^}]*viewport: \{ width: 375, height: 667 \}/);
});

test("My profile hides the shell's player card (its header already shows the avatar and name); every other page keeps it", () => {
  const shell = source("../src/components/player-portal-shell.tsx");
  assert.match(shell, /const PLAYER_PROFILE = "\/player\/profile";/);
  assert.match(shell, /card=\{hero\}/);
  assert.match(source("../src/app/(app)/player/profile/page.tsx"), /DetailHeader|ds-detail-header|PlayerDetail/);
});

test("My profile's fallback header renders the club card's face above the facts line, with the first passport country and the same position (#384)", () => {
  const detail = source("../src/components/player-detail.tsx");
  assert.match(detail, /<ClubCard face heading="How clubs see you" className="player-detail__card" nameAs="h1" name=\{player\.name\} position=\{cardPosition\(player\.positions\)\} emptyText=\{NOT_RECORDED\}/);
  assert.match(detail, /\{ label: "Nationality", value: primaryCountry\?\.name \}/);
  assert.doesNotMatch(detail, /Shield/);
  assert.match(detail, /\{!admin \? \(\s*<header className="player-detail__identity">/);
  // The shell reads the same fields through the same helpers.
  const own = source("../src/server/own-player-page.ts");
  assert.match(own, /eligibleCountries\(own\.player\.passportCountry\)/);
  assert.match(own, /cardPosition\(own\.player\.positions\)/);
  assert.deepEqual(eligibleCountries(["United Kingdom", "Philippines"]).map(country => country.code), ["gb", "ph"]);
});
