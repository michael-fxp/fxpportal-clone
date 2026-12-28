import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { IDLE_FALLBACK_MS, IDLE_TIMEOUT_MS, afterIdle } from "../src/lib/after-idle";
import type { IdleHost } from "../src/lib/after-idle";
import { prefetchTarget } from "../src/lib/prefetch";
import { withMessagesBadge } from "../src/lib/inbox-live";
import { COUNTS_PENDING, buildNav } from "../src/lib/nav";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { NavLink } from "../src/components/nav-link";

/*
 * Issue #537 (PRD #535, slice 2): the (app) layout streams. Only the gates run before the shell; counts, badges, the journey, prompts, the invoice prefill, the contacts and
 * the GHL sync tag stream in their own Suspense; links prefetch on hover or focus only; polls and sockets start after hydration and idle; every streamed section and every
 * player page runs the per-request guard, so a locked page's payload holds none of the page's values.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the layout awaits only the gates (one cached appGate, then the gate mark) and the nav's role reads before the shell", () => {
  const layout = read("src/app/(app)/layout.tsx");
  const body = layout.slice(layout.indexOf("export default async function AppLayout"));
  assert.deepEqual(body.match(/await [\w.]+/g) ?? [], ["await appGate", "await Promise.all"], "the gates, then the nav's role reads side by side; nothing else blocks the shell");
  assert.ok(body.indexOf("markGate();") > body.indexOf("await appGate") && body.indexOf("markGate();") < body.indexOf("await Promise.all"), "the gate mark right after the gates");
  assert.match(body, /cookies\(\),[\s\S]*isFundsReviewer[\s\S]*playerLiveNow\(user\.id\)[\s\S]*appEnvironment\(\)/);
  for (const read of ["pendingApprovalCount", "openTaskCount", "staffUnread", "playerUnread", "messagesV2Enabled", "ownPlayerJourney", "upgradePrompt", "invoicePrefill", "ownContacts", "readGhlSync", "ownPlayerCountries", "ownPlayerPosition"]) {
    assert.doesNotMatch(layout, new RegExp(`\\b${read}\\(`), `${read} streams (not in the layout)`);
  }
});

test("each streamed part has its own Suspense or Promise with a fitted placeholder", () => {
  const layout = read("src/app/(app)/layout.tsx"), staff = read("src/components/portal-shell.tsx"), player = read("src/components/player-portal-shell.tsx");
  assert.match(layout, /<Suspense fallback=\{INVOICE_PLACEHOLDER\}><InvoiceSection \/><\/Suspense>/);
  assert.match(layout, /<Suspense fallback=\{null\}><UpgradeSection \/><\/Suspense>/);
  assert.match(layout, /inboxSection\(playerShell \? "player" : "staff"\)/);
  assert.match(layout, /countedNavSection\(fundsReviewer\)/);
  assert.match(layout, /journeySection\(live\)/);
  assert.match(layout, /identity=\{identitySection\(\)\}/);
  assert.match(layout, /contacts=\{contactsSection\(\)\}/);
  assert.match(layout, /environment === "staging" \? ghlSyncSection\(\) : undefined/);
  assert.match(staff, /<StreamedSection value=\{counted\} fallback=\{nav\(groups\)\}>/);
  assert.match(staff, /<StreamedSection value=\{ghlSyncUntil\} fallback=\{<Skeleton className="ghl-sync-tag" width=\{112\} height=\{24\} \/>\}>/);
  assert.match(player, /<StreamedSection value=\{journey\} fallback=\{TRACKER_PLACEHOLDER\}>/);
  assert.match(player, /<StreamedSection value=\{contacts\} fallback=\{CONTACTS_PLACEHOLDER\}>/);
});

test("every streamed section runs the per-request guard itself, and the guard is cached with React cache()", () => {
  const gate = read("src/server/app-gate.ts"), sections = read("src/server/shell-sections.ts"), components = read("src/components/layout-sections.tsx");
  assert.match(gate, /export const appGate = cache\(async \(\): Promise<AppGate> => gateFor\(await portalForPage\(\)\)/);
  assert.match(gate, /export const sectionUser: SectionGuard = async \(options = \{\}\) => userOfGate\(await appGate\(\), options\);/);
  for (const source of [sections, components]) {
    const bodies = source.split(/export async function /).slice(1);
    assert.ok(bodies.length >= 2);
    for (const body of bodies) {
      // The guard is sectionUser unless a test passes its own (tests/section-guard-537.test.ts runs each section against refused sessions).
      assert.match(body.slice(0, 200), /guard(\??: SectionGuard)? = sectionUser/, `${body.slice(0, 30)} defaults its guard to sectionUser`);
      assert.match(body.slice(0, 400), /\{\n\s+(const none = [^\n]+\n\s+)?const user = await guard\(/, `${body.slice(0, 30)} calls the guard first`);
    }
  }
});

test("a player page reads nothing while a gate holds the pages: pageHeld() comes before any other await", () => {
  const root = new URL("../src/app/(app)/", import.meta.url).pathname;
  const pages = [...readdirSync(join(root, "player")).filter(name => statSync(join(root, "player", name)).isDirectory()).map(name => `player/${name}/page.tsx`), "settings/page.tsx"];
  assert.ok(pages.length >= 8);
  for (const page of pages) {
    const source = readFileSync(join(root, page), "utf8"), body = source.slice(source.indexOf("export default async function"));
    // Issue #438: the team thread is the one page a gate lets through (`threadHeld`: held unless `support_messaging` is on).
    const first = Math.max(body.indexOf("if (await pageHeld()) return null;"), body.indexOf("if (await threadHeld()) return null;"));
    assert.ok(first > 0, `${page} calls pageHeld`);
    const before = body.slice(0, first).match(/await [\w.]+\(/g) ?? [];
    assert.ok(before.every(call => /await (searchParams|refusePasswordInUrl)\b/.test(call) || call === "await searchParams("), `${page}: ${before.join(", ")} before pageHeld`);
  }
});

test("buildNav with pending counts: every link, and a badge placeholder where a count goes", () => {
  const admin = { id: "a", role: "admin", hubs: [] as string[], fundsReviewer: true } as Parameters<typeof buildNav>[0];
  const pending = buildNav(admin, COUNTS_PENDING), counted = buildNav(admin, { pendingApprovals: 3, unreadMessages: 2, paymentTasks: 1, opportunityWork: 4 });
  const items = (groups: ReturnType<typeof buildNav>) => groups.flatMap(group => group.items);
  assert.deepEqual(items(pending).map(item => item.href), items(counted).map(item => item.href), "the same links before and after the counts");
  const loading = items(pending).filter(item => item.badgeLoading).map(item => item.href);
  assert.deepEqual(loading.sort(), items(counted).filter(item => typeof item.badge === "number").map(item => item.href).sort());
  assert.ok(items(pending).every(item => !item.badgeLoading || item.badge === undefined));
});

test("withMessagesBadge: null is the placeholder, a number replaces it", () => {
  const groups = [{ items: [{ label: "Messages", icon: "messages" as const, href: "/messages", badgeLoading: true }] }];
  assert.deepEqual(withMessagesBadge(groups, "/messages", null)[0].items[0], { label: "Messages", icon: "messages", href: "/messages", badge: undefined, badgeLoading: true });
  assert.deepEqual(withMessagesBadge(groups, "/messages", 4)[0].items[0], { label: "Messages", icon: "messages", href: "/messages", badge: 4 });
  assert.deepEqual(withMessagesBadge(groups, "/messages", 0)[0].items[0], { label: "Messages", icon: "messages", href: "/messages", badge: undefined });
});

test("afterIdle: runs once at the next idle period (with a timeout), or after a short wait without requestIdleCallback; cancel stops it", () => {
  const calls: string[] = [];
  let idle: (() => void) | null = null, timeout = 0;
  const host: IdleHost = { requestIdle: (run, ms) => { idle = run; timeout = ms; return 7; }, cancelIdle: () => { calls.push("cancelled"); }, set: () => { throw new Error("no timer"); }, clear: () => undefined };
  afterIdle(() => calls.push("ran"), host);
  assert.equal(timeout, IDLE_TIMEOUT_MS);
  idle!(); idle!();
  assert.deepEqual(calls, ["ran"]);
  const cancel = afterIdle(() => calls.push("late"), host);
  cancel();
  assert.deepEqual(calls, ["ran", "cancelled"]);
  let timer: (() => void) | null = null, wait = 0;
  afterIdle(() => calls.push("fallback"), { set: (run, ms) => { timer = run; wait = ms; return 1; }, clear: () => undefined });
  assert.equal(wait, IDLE_FALLBACK_MS);
  timer!();
  assert.deepEqual(calls, ["ran", "cancelled", "fallback"]);
});

test("polls, the chat socket, the bell and the page-focus refetch wait for hydration and idle", () => {
  assert.match(read("src/components/chat-socket.ts"), /const ready = useAfterIdle\(\);[\s\S]*if \(!ready\) return;[\s\S]*\}, \[conversation, ready\]\);/);
  assert.match(read("src/components/messages.tsx"), /ready = useAfterIdle\(\);[\s\S]*useEffect\(\(\) => ready \? startPoll\(/);
  const bell = read("src/components/notifications.tsx");
  assert.match(bell, /const ready = useAfterIdle\(\);\n  const feed = useNoticeFeed\(\{ limit: BELL_COUNT, poll: ready,/);
  assert.match(bell, /useEffect\(\(\) => \{ if \(ready\) reload\(false\); \}, \[pathname, reload, ready\]\);/);
  assert.match(read("src/hooks/use-page-focus.ts"), /ready = useAfterIdle\(\);[\s\S]*if \(!ready\) return;/);
  // The browser timers are called bare (#541: "Illegal invocation" in Chrome).
  assert.match(read("src/lib/after-idle.ts"), /set: \(run, ms\) => setTimeout\(run, ms\), clear: handle => clearTimeout\(handle\)/);
});

test("the inbox provider opens no socket, and lets no page open its own, while its state is streaming", () => {
  const provider = read("src/components/inbox-live.tsx");
  assert.match(provider, /useChatSocket\(live \? "inbox" : null,/);
  assert.match(provider, /own = enabled && \(!inbox \|\| \(!inbox\.pending && !inbox\.live\)\)/);
});

test("links prefetch on hover or focus only, once, and only an in-app page", () => {
  const link = read("src/components/nav-link.tsx");
  assert.match(link, /<Link prefetch=\{false\}/);
  assert.match(link, /onMouseEnter=\{[^}]*prefetch\(\);/);
  assert.match(link, /onFocus=\{[^}]*prefetch\(\);/);
  assert.equal(prefetchTarget("/players?tab=all", "https://portal.example/"), "/players?tab=all");
  assert.equal(prefetchTarget({ pathname: "/players", query: { tab: "all" } }, "https://portal.example/"), "/players?tab=all");
  assert.equal(prefetchTarget("/players", "https://portal.example/players"), null, "not the page on screen");
  assert.equal(prefetchTarget("https://other.example/x", "https://portal.example/"), null);
  assert.equal(prefetchTarget("mailto:a@example.test", "https://portal.example/"), null);
  assert.equal(prefetchTarget("/api/chat/unread", "https://portal.example/"), null);
  assert.equal(prefetchTarget(undefined, "https://portal.example/"), null);
});

test("AC 8: no link in the portal prefetches on load: every link is NavLink (prefetch={false}, hover or focus only), and NavLink prefetches nothing when it renders", () => {
  const files = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap(name => {
    const path = `${dir}/${name}`;
    return statSync(new URL(`../${path}`, import.meta.url)).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
  const direct = files("src").filter(path => path !== "src/components/nav-link.tsx" && /from "next\/link"/.test(read(path)));
  assert.deepEqual(direct, [], "only NavLink may use next/link: a plain Link prefetches when it scrolls into view");
  for (const path of ["src/components/player-approvals-page.tsx", "src/components/player-detail.tsx", "src/components/notifications.tsx", "src/components/unpaid-home.tsx", "src/components/players-page.tsx"]) {
    assert.match(read(path), /import \{ NavLink \} from "\.\/nav-link";/, path);
  }
  const prefetched: string[] = [];
  const router = { prefetch: (href: string) => { prefetched.push(href); }, push() {}, replace() {}, refresh() {}, back() {}, forward() {}, hmrRefresh() {} };
  const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router as never }, createElement(NavLink, { href: "/players/abc", className: "player-name-link" }, "Name")));
  assert.match(html, /<a class="player-name-link" href="\/players\/abc">Name<\/a>/);
  assert.deepEqual(prefetched, [], "nothing prefetches when the link renders");
});

test("the (app) group has a loading.tsx built from the design-system Skeleton", () => {
  const loading = read("src/app/(app)/loading.tsx");
  assert.match(loading, /import \{ Skeleton \} from "@fxp\/design-system";/);
  assert.match(loading, /aria-busy="true"/);
});
