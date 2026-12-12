import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { ThemeProvider } from "@fxp/design-system";
import { PartnerShell } from "../src/components/partner-shell";
import { PartnerSettings } from "../src/components/partner-settings";
import { PartnersPage } from "../src/components/partners-page";
import { breadcrumbsFor, buildNav, findDestination, partnerNav, searchPages } from "../src/lib/nav";
import { filterPartners, partnerRowStatus } from "../src/lib/partners";
import type { Partner } from "../src/lib/partners";
import { STAFF_HUB_KEYS } from "../src/lib/hubs";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Issue #398: the partner portal's shell (its own sidebar groups, never `buildNav`), its Settings page, the partner session's isolation from staff pages and APIs,
 * and the /partners table (one status per row, search and filters, the row menu instead of inline buttons).
 */
const router = { push: () => undefined, replace: () => undefined, refresh: () => undefined, prefetch: () => undefined, back: () => undefined, forward: () => undefined };
const at = (pathname: string, node: ReactNode) => renderToStaticMarkup(h(ThemeProvider, { initialPreference: "light" } as never,
  h(AppRouterContext.Provider, { value: router as never }, h(PathnameContext.Provider, { value: pathname }, node))));
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]!);
/** Every staff page a sidebar can link to: what an admin with every hub sees. */
const STAFF_HREFS = buildNav({ id: "a", role: "admin", status: "active", hubs: [...STAFF_HUB_KEYS], fundsReviewer: true } as never).flatMap(group => group.items).map(item => item.href).filter((href): href is string => !!href);
const PARTNER_HREFS = ["/partner", "/partner/opportunities", "/partner/settings"];

test("the partner sidebar is My players, Opportunities and Settings, from its own builder; it shares no item with any staff role's sidebar", () => {
  const groups = partnerNav();
  assert.deepEqual(groups.map(group => group.items.map(item => [item.label, item.href])), [[["My players", "/partner"], ["Opportunities", "/partner/opportunities"]], [["Settings", "/partner/settings"]]]);
  assert.equal(groups[1]!.pinned, true, "Settings sits at the bottom");
  assert.ok(groups.flatMap(group => group.items).every(item => item.badge === undefined), "no badges");
  assert.ok(STAFF_HREFS.includes("/players") && STAFF_HREFS.includes("/partners") && STAFF_HREFS.includes("/settings"));
  for (const role of ["admin", "staff", "closer"]) {
    const staff = buildNav({ id: "x", role, status: "active", hubs: [...STAFF_HUB_KEYS] } as never).flatMap(group => group.items).map(item => item.href);
    assert.ok(!staff.some(href => href?.startsWith("/partner/") || href === "/partner"), `${role} has no partner page`);
  }
  // buildNav gives a partner nothing but the item every signed-in staff page has; the partner shell never calls it.
  assert.deepEqual(buildNav({ id: "p", role: "partner", status: "active", hubs: [] } as never).flatMap(group => group.items).map(item => item.href), ["/settings"]);
  assert.doesNotMatch(readFileSync("src/components/partner-shell.tsx", "utf8"), /buildNav/);
});

test("the partner layout renders the staff shell with only the partner pages: no staff link, no bell, the brand to /partner and the account menu", () => {
  for (const path of ["/partner", "/partner/opportunities", "/partner/settings", "/partner/players/abc"]) {
    const html = at(path, h(PartnerShell, { name: "Lee Scout", email: "lee@example.test", collapsed: false }, h("p", null, "Body")));
    const links = hrefs(html);
    for (const href of PARTNER_HREFS) assert.ok(links.includes(href), `${path}: ${href}`);
    const staff = links.filter(href => STAFF_HREFS.includes(href) || /^\/(players|approvals|users|partners|settings|onboarding|closers|cv-review|video|messages|opportunities|manual|workspaces|activity|price-book|payment-tasks|checkins|results|window-dates|line-library|privacy-requests)(\/|$)/.test(href));
    assert.deepEqual(staff, [], `${path}: no staff link`);
    assert.ok(!links.includes("/"), `${path}: no link to the staff Dashboard`);
    assert.match(html, /class="[^"]*app-shell/, "the staff shell");
    assert.doesNotMatch(html, /Notifications/, "no notifications bell");
    assert.match(html, /Lee Scout/); assert.match(html, />Partner</, "the account menu names the role");
    assert.match(html, /Body/);
  }
  const html = at("/partner/opportunities", h(PartnerShell, { name: "Lee", email: "lee@example.test", collapsed: false }, null));
  assert.match(html, /<a[^>]*href="\/partner"[^>]*>[\s\S]{0,400}FUTXPERFORM/, "the brand opens My players");
  assert.match(html, /aria-current="page"[^>]*>[\s\S]{0,300}Opportunities|href="\/partner\/opportunities"[^>]*aria-current="page"/, "the current page is lit");
});

test("a partner's breadcrumbs and Go to page list only the three partner pages", () => {
  assert.deepEqual(breadcrumbsFor("/partner", "partner"), [{ label: "My players" }]);
  assert.deepEqual(breadcrumbsFor("/partner/opportunities", "partner"), [{ label: "My players", href: "/partner" }, { label: "Opportunities" }]);
  assert.deepEqual(breadcrumbsFor("/partner/settings/", "partner"), [{ label: "My players", href: "/partner" }, { label: "Settings" }]);
  assert.deepEqual(breadcrumbsFor("/partner/players/abc", "partner", "Ana Striker"), [{ label: "My players", href: "/partner" }, { label: "Ana Striker" }]);
  assert.deepEqual(breadcrumbsFor("/players", "partner"), [{ label: "My players" }], "never a staff crumb");
  assert.equal(breadcrumbsFor("/partner/settings", "partner").at(-1)?.label, "Settings", "the current page is the last crumb");
  assert.deepEqual(breadcrumbsFor("/settings", "admin"), [{ label: "Dashboard", href: "/" }, { label: "Settings" }], "staff crumbs are unchanged");
  const groups = partnerNav();
  assert.deepEqual(searchPages(groups, "").map(item => item.id).sort(), [...PARTNER_HREFS].sort());
  assert.deepEqual(searchPages(groups, "p").map(item => item.id).sort(), ["/partner", "/partner/opportunities"].sort());
  assert.equal(findDestination(groups, "players")?.href, "/partner");
  for (const staff of ["Users", "Partners", "Approvals", "Price Book"]) assert.equal(findDestination(groups, staff), undefined, staff);
});

test("partner Settings: change password (the staff form and API) and sign out; no staff card", () => {
  const html = at("/partner/settings", h(PartnerSettings));
  assert.match(html, /Change password/); assert.match(html, /name="newPassword"/); assert.match(html, /name="confirmPassword"/);
  assert.match(html, /Sign out/);
  for (const staff of ["Payment settings", "Welcome Pack", "GHL sync", "Your data", "Notification", "Guardian"]) assert.doesNotMatch(html, new RegExp(staff), staff);
  assert.match(readFileSync("src/components/settings-password-form.tsx", "utf8"), /"\/api\/auth\/settings\/change-password"/);
  const page = readFileSync("src/app/(partner)/partner/settings/page.tsx", "utf8");
  assert.match(page, /await partnerPage\(\)/, "gated by partnerPage");
  assert.match(page, /refusePasswordInUrl/);
});

/** Every file under `dir`, recursively. */
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : [path]; });

test("partner session isolation: only the partner pages, the partner APIs and the (app) redirect read a partner session; staff pages send a partner to /partner", () => {
  const layout = readFileSync("src/app/(partner)/layout.tsx", "utf8");
  assert.match(layout, /const \{ user \} = await partnerPage\(\);[\s\S]*return <PartnerShell /, "the layout checks the partner session before it renders the shell");
  for (const page of files("src/app/(partner)").filter(path => path.endsWith("page.tsx"))) assert.match(readFileSync(page, "utf8"), /await partnerPage\(\)/, page);
  // A partner session is no session for any caller that does not pass allowPartner (tested in partner-logins.test.ts). These are the only ones that pass it.
  const passing = files("src").filter(path => /allowPartner: true/.test(readFileSync(path, "utf8"))).sort();
  assert.deepEqual(passing, ["src/server/app-gate.ts", "src/server/partner-page.ts", "src/server/partner-session.ts"]);
  const apiUsers = files("src/app").filter(path => /partnerSessionUser/.test(readFileSync(path, "utf8")));
  assert.ok(apiUsers.length > 0 && apiUsers.every(path => path.startsWith("src/app/api/partner/")), apiUsers.join(", "));
  const pageUsers = files("src/app").filter(path => /partnerPage\(/.test(readFileSync(path, "utf8")));
  assert.ok(pageUsers.every(path => path.startsWith("src/app/(partner)/")), pageUsers.join(", "));
  // Issue #537: the gates live in appGate (cached per request); the layout redirects on its answer before any staff navigation is built.
  const appGate = readFileSync("src/server/app-gate.ts", "utf8"), appLayout = readFileSync("src/app/(app)/layout.tsx", "utf8");
  assert.match(appGate, /if \(can\(user, "partner\.self"\)\) return \{ kind: "redirect", to: "\/partner" \};/, "a partner on /players or /settings goes to /partner");
  assert.ok(appLayout.indexOf("redirect(gate.to)") > 0 && appLayout.indexOf("redirect(gate.to)") < appLayout.indexOf("buildNav("), "before any staff navigation is built");
  assert.match(readFileSync("src/app/(app)/partners/layout.tsx", "utf8"), /can\(current\.user, "partners\.manage"\)\) redirect\("\/forbidden"\)/, "/partners stays admins only");
});

const partner = (id: string, extra: Partial<Partner>): Partner => ({ id, name: id, archived: false, players: 0, accountId: null, updatedAt: "2026-12-01T10:00:00Z", countries: [], login: null, ...extra });
const ROWS = [
  partner("Agency Active", { accountId: "a1", login: { status: "active", email: "act@example.test", name: "Ana Active" }, countries: ["ES", "PT"] }),
  partner("Agency Invited", { accountId: "a2", login: { status: "invited", email: "inv@example.test", name: "Ivo Invited" }, countries: ["ES"] }),
  partner("Agency Disabled", { accountId: "a3", login: { status: "disabled", email: "dis@example.test", name: "Dee Disabled" } }),
  partner("Agency Archived", { archived: true, accountId: "a4", login: { status: "disabled", email: "arc@example.test", name: "Arc Archived" }, countries: ["IT"] }),
  partner("Agency None", { countries: ["PT"] }),
];

test("one status per partner: Archived, Disabled, Active, Invited, No login, in that order of priority", () => {
  assert.deepEqual(ROWS.map(partnerRowStatus), ["active", "invited", "disabled", "archived", "none"]);
  assert.equal(partnerRowStatus({ archived: true, login: null }), "archived");
  assert.equal(partnerRowStatus({ archived: true, login: { status: "active", email: "", name: "" } }), "archived");
});

test("partners search matches the partner name, the login name and email; Status and Country filter exactly", () => {
  const names = (rows: Partner[]) => rows.map(row => row.name);
  assert.deepEqual(names(filterPartners(ROWS, {})), names(ROWS));
  assert.deepEqual(names(filterPartners(ROWS, { q: "  agency ARCH " })), ["Agency Archived"]);
  assert.deepEqual(names(filterPartners(ROWS, { q: "INV@EXAMPLE" })), ["Agency Invited"], "the login email");
  assert.deepEqual(names(filterPartners(ROWS, { q: "dee" })), ["Agency Disabled"], "the login name");
  assert.deepEqual(names(filterPartners(ROWS, { status: "none" })), ["Agency None"]);
  assert.deepEqual(names(filterPartners(ROWS, { status: "disabled" })), ["Agency Disabled"], "an archived partner is Archived only");
  assert.deepEqual(names(filterPartners(ROWS, { country: "ES" })), ["Agency Active", "Agency Invited"]);
  assert.deepEqual(names(filterPartners(ROWS, { country: "PT", status: "active", q: "agency" })), ["Agency Active"]);
  assert.deepEqual(filterPartners(ROWS, { q: "nobody" }), []);
});

test("the /partners table: Partner, Countries, Login, Status and Updated; one status chip per row; search and filters; a row menu, not inline buttons", () => {
  const html = at("/partners", h(PartnersPage, { initial: ROWS, imported: null }));
  const headers = [...html.matchAll(/<th[^>]*scope="col"[^>]*>([\s\S]*?)<\/th>/g)].map(match => match[1]!.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
  assert.deepEqual(headers, ["Partner", "Countries", "Login", "Status", "Updated", "Actions"]);
  const table = html.slice(html.indexOf("<table"), html.indexOf("</table>"));
  const chips = [...table.matchAll(/class="ds-table-status" data-status="([a-z]+)">([^<]+)</g)].map(match => [match[1], match[2]]);
  assert.deepEqual(chips, [["active", "Active"], ["invited", "Invited"], ["disabled", "Disabled"], ["archived", "Archived"], ["none", "No login"]], "one chip per row");
  assert.match(html, /placeholder="Search partners"/);
  assert.match(html, /aria-label="Add partner"/);
  assert.match(html, /aria-label="Toggle filters"/);
  assert.match(html, />All statuses</); assert.match(html, />All countries</);
  for (const row of ROWS) assert.match(html, new RegExp(`aria-label="Actions for ${row.name}"`));
  assert.match(html, /act@example\.test/); assert.match(html, /Ana Active/);
  assert.match(html, /Import from GHL/);
  const buttons = html.split("<button").slice(1).map(chunk => chunk.slice(0, chunk.indexOf("</button>")).replace(/<[^>]*>/g, "").replace(/^[^>]*>/, "").trim());
  for (const inline of ["Rename", "Invite login", "Resend invite", "Countries", "Archive", "Restore", "Disable login", "Enable login"]) assert.ok(!buttons.includes(inline), `no inline ${inline} button`);
  const empty = at("/partners", h(PartnersPage, { initial: [], imported: { importedAt: "2026-11-01T00:00:00Z", importedBy: "a", partnersAdded: 1, linksAdded: 2 } }));
  assert.match(empty, /No partners yet/); assert.doesNotMatch(empty, /Import from GHL<\/button>/);
});

test("the /partners page source: Disable and Archive go through a confirmation, the Add modal chains create, countries and invite and keeps a saved partner on a failure", () => {
  const source = readFileSync("src/components/partners-page.tsx", "utf8");
  assert.match(source, /label: "Disable login", tone: "danger" as const, onSelect: \(\) => \{ start\(\); setConfirming\(\{ partner: row, action: "disable" \}\)/);
  assert.match(source, /label: "Archive", tone: "danger" as const, onSelect: \(\) => \{ start\(\); setConfirming\(\{ partner: row, action: "archive" \}\)/);
  assert.equal(source.match(/\{ archived: true \}/g)?.length, 1, "the only archive PATCH is in confirm()");
  assert.ok(source.indexOf("{ archived: true }") > source.indexOf("async function confirm()"));
  assert.match(source, /if \(!partner\) \{\s*const made = await send\("\/api\/partners", "POST"/, "the partner is created once; a retry reuses it");
});
