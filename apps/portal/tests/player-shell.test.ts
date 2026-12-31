import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { playerDate, playerDateTime } from "../src/lib/dates";
import { birthLabel, cardPosition, eligibleCountries, eventDate } from "../src/lib/player-detail";
import { secondDueText } from "../src/lib/payment-plan";
import { deadlineText } from "../src/lib/letter-fields";
import { PLAYER_SHELL_ROLES, usesPlayerShell } from "../src/lib/player-wizard";
import { isLeanFrame, isLiveFrame, playerMenuPages, playerTabs, showsContacts } from "../src/components/player-portal-shell";
import { playerNav } from "../src/lib/player-stage";

/* Issue #171: the player's own mobile-first frame, DD/MM/YYYY dates on player screens, the shared copy buttons. The 375px layout is checked in the browser (e2e 101-player-shell). */
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("players (and parents where it applies) get the player frame; staff keep the admin shell", () => {
  assert.deepEqual([...PLAYER_SHELL_ROLES], ["player", "parent"]);
  for (const role of ["admin", "staff", "closer"]) assert.equal(usesPlayerShell(role), false, role);
  assert.equal(usesPlayerShell("player"), true);
  const layout = source("../src/app/(app)/layout.tsx");
  assert.match(layout, /const playerShell = usesPlayerShell\(user\.role\)/);
  assert.match(layout, /if \(playerShell\) \{[\s\S]*?return <FullIconMap><InboxLiveProvider [^>]*><PlayerPortalShell /);
  assert.match(layout, /return <FullIconMap><InboxLiveProvider [^>]*><PortalShell /);
});

test("the player frame has no breadcrumbs, search box, sidebar or role label", () => {
  const shell = source("../src/components/player-portal-shell.tsx").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.ok(!/breadcrumb|SearchField|Go to page|SidebarNav|SidebarUser|AppShell|roleLabels|Approver/.test(shell));
  assert.match(shell, /<PlayerShell name=\{name\}/);
  // Issue #368: the one journey tracker in place of the step strip.
  assert.ok(!/PlayerStepStrip/.test(shell));
  assert.match(shell, /return view && <JourneyTracker steps=\{view\.steps\} subSteps=\{view\.subSteps\}/);
  assert.match(shell, /tracker=\{trackerSlot\}/);
  assert.match(shell, /const tabs = playerTabs\(withMessagesBadge\(groups, PLAYER_MESSAGES, unread \?\? 0\), pathname\)/);
  assert.match(shell, /tabs=\{tabs\.length > 1 && <PlayerTabBar tabs=\{tabs\}/, "one tab (Home while the pages are locked) is no island");
});

test("no hero (card face and journey card) on the payment step: the gate (terms, payment wizard, proof sent) and Home's Payment step; My profile keeps its own header", () => {
  const shell = source("../src/components/player-portal-shell.tsx").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.match(shell, /const hero = pathname !== PLAYER_PROFILE && pathname !== PLAYER_MARKET && !payment && selected !== "onboarding" && !readinessHome && !liveHome;/);
  assert.match(shell, /card=\{hero\}/);
  assert.match(source("../src/app/(app)/layout.tsx"), /payment=\{locked\}[ >]/);
});

test("owner review: no account menu at the top right (the bell stays); Sign out moved to Settings for the player frame; the position reaches the card", () => {
  const shell = source("../src/components/player-portal-shell.tsx").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.ok(!/ActionMenu|Your account|ds-player-shell__account|signOut/.test(shell));
  assert.match(shell, /actions=\{notifications \? <NotificationsBell /);
  assert.match(shell, /position=\{position\}/);
  const settings = source("../src/app/(app)/settings/page.tsx");
  assert.match(settings, /\{user && usesPlayerShell\(user\.role\) && <SignOutCard \/>\}/);
  assert.match(source("../src/components/sign-out-card.tsx"), /clearFootageDraft\(\);\s*await fetch\("\/api\/auth\/sign-out"/);
  // Issue #537: the flags and position stream (identitySection).
  assert.match(source("../src/app/(app)/layout.tsx"), /identity=\{identitySection\(\)\}/);
  assert.match(source("../src/server/shell-sections.ts"), /ownPlayerPosition\(\)/);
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
  assert.match(deadlineText(Date.parse("2026-11-27T10:00:00Z"), "UTC", "staff", playerDate), /^27\/11\/2026, 10:00 UTC$/);
  // The staff forms are unchanged.
  assert.equal(secondDueText({ splitSecondMinor: 130000, splitDueDate: "2026-12-24", firstFundsOn: null }), "€1,300.00 by December 24, 2026");
  // The player screens use it: the wizard's done lines, the revision history, the payment screen's texts, My profile's activity and date of birth.
  assert.match(source("../src/components/player-wizard.tsx"), /const doneText = \(iso: string\) => playerDateTime\(iso\);/);
  assert.match(source("../src/components/player-video-board.tsx"), /\{playerDate\(revision\.requestedAt\.slice\(0, 10\)\)\}/);
  const flow = source("../src/server/payment-flow.ts"), screen = flow.slice(flow.indexOf("const split = plan.payment_option"), flow.indexOf("canUpload: second.canUpload"));
  assert.ok(!screen.includes("longDate("), "the payment screen has no long dates");
  // Issue #362: the zone reads "New York time" on the player screens.
  assert.match(screen, /playerDeadlineText\(plan, playerDate\) \?\? playerDate\(plan\.offer_expires_on\)/);
  // Issue #659: the Date of Birth row is in the registry the page reads (lib/player-sections.ts).
  assert.match(source("../src/lib/player-sections.ts"), /birthLabel\(d\.player\.dateOfBirth, d\.player\.age, audience === "player"\)/);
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

test("screens 07 to 12: the live frame (its recipes) is for live screens only; step screens, the payment gate and pre-live screens are not live (screens 01 to 06 use the lean frame)", () => {
  const base = { live: true, payment: false, compact: false, step: null, tab: null };
  for (const pathname of ["/player/home", "/player/market", "/player/opportunities", "/player/profile", "/player/membership", "/player/messages"]) assert.equal(isLiveFrame({ ...base, pathname }), true, pathname);
  assert.equal(isLiveFrame({ ...base, live: false, pathname: "/player/home" }), false, "pre-live: not the live frame");
  assert.equal(isLiveFrame({ ...base, payment: true, pathname: "/player/home" }), false, "the payment gate");
  assert.equal(isLiveFrame({ ...base, compact: true, pathname: "/player/home" }), false, "a step picked on Home");
  assert.equal(isLiveFrame({ ...base, pathname: "/player/home", step: "cv" }), false, "a ?step= screen");
  assert.equal(isLiveFrame({ ...base, pathname: "/player/home", tab: "cv" }), false, "an old ?tab= screen");
  const shell = source("../src/components/player-portal-shell.tsx");
  assert.match(shell, /contacts=\{contactsCard\} live=\{liveFrame\} lean=\{leanFrame\}/);
  assert.match(shell, /tracker=\{trackerSlot\}/, "the shell still passes the tracker; PlayerShell live and lean leave it out (DS player-live and player-onboarding tests)");
});

test("screens 01 to 06: the lean frame drops the top bar, tracker and hero on Home before live (Accepted, Readiness, every ?step= screen) and under the payment gate; Me and Messages keep the chrome before live", () => {
  const pre = { liveFrame: false, payment: false };
  assert.equal(isLeanFrame({ ...pre, pathname: "/player/home" }), true, "Home: the unpaid Home, the readiness score and the step screens");
  assert.equal(isLeanFrame({ ...pre, payment: true, pathname: "/player/home" }), true, "the payment gate (Payment, Released, Invoice details)");
  for (const pathname of ["/player/profile", "/player/messages"]) assert.equal(isLeanFrame({ ...pre, pathname }), false, `pre-live ${pathname} keeps the chrome`);
  for (const pathname of ["/player/home", "/player/market", "/player/profile"]) assert.equal(isLeanFrame({ liveFrame: true, payment: false, pathname }), true, `live ${pathname}: live implies lean`);
  const shell = source("../src/components/player-portal-shell.tsx");
  assert.match(shell, /leanFrame = isLeanFrame\(\{ liveFrame, payment, pathname \}\)/);
});

test("screens 07 to 12: the contacts card stays reachable on Me in the live frame and leaves every other live screen; before live it shows everywhere (at the end of the page in the lean frame of screens 01 to 06)", () => {
  assert.equal(showsContacts(true, true, "/player/profile"), true, "Me");
  for (const pathname of ["/player/home", "/player/market", "/player/opportunities", "/player/membership"]) assert.equal(showsContacts(true, true, pathname), false, pathname);
  for (const pathname of ["/player/home", "/player/profile"]) assert.equal(showsContacts(true, false, pathname), true, `pre-live ${pathname}`);
  assert.equal(showsContacts(false, false, "/player/home"), false, "no contacts, no card");
});

test("screens 07 to 12: the live tab island is Home, Market, Opportunities, Messages (with its unread badge) and Me", () => {
  const tabs = playerTabs(playerNav(true, { unread: 3 }), "/player/home");
  assert.deepEqual(tabs.map(tab => tab.label), ["Home", "Market", "Opportunities", "Messages", "Me"]);
  assert.equal(tabs.find(tab => tab.label === "Messages")?.badge, 3);
  assert.equal(tabs.find(tab => tab.label === "Home")?.current, true);
  assert.equal(playerTabs(playerNav(true, { unread: 0 }), "/player/home").find(tab => tab.label === "Messages")?.badge, undefined, "no badge at zero");
});

test("08 Home: the live Home leads with its own header row (logo, avatar, greeting, bell)", () => {
  const page = source("../src/app/(app)/player/home/page.tsx");
  assert.match(page, /const bell = player && canUseNotifications\(player\) \? <NotificationsBell cardClassName="ds-player-menu" \/> : undefined;/);
  assert.match(page, /<PaidHomeView home=\{paid\} header=\{\{ avatar, actions: bell \}\} welcomeVideo=\{welcomeVideo\} \/>/);
  assert.match(source("../src/components/paid-home.tsx"), /\{header \? <HomeHeader greeting=\{home\.greeting\} name=\{home\.name\} avatar=\{header\.avatar\} actions=\{header\.actions\} brand=\{header\.brand\} \/> : <HomeGreeting/);
});
