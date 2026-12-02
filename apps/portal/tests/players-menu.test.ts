import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActionMenuEntry, ActionMenuItem } from "@fxp/design-system";
import { playerColumns, playerHref, playerMenuItems, TAB_COLUMNS } from "../src/components/players-page";
import type { PlayerMenuHandlers } from "../src/components/players-page";
import { profileText } from "../src/lib/players";
import type { Player, PlayerTab, WorkflowAction } from "../src/lib/players";
import type { ViewTab } from "../src/lib/player-query";

/*
 * Plan 0044: the Players row menu as data (no browser here). The items by tab, the link items that switch off without a URL,
 * Copy profile and the divider. Opening the menu, the toast and the dialogs are covered by the Playwright spec.
 */
// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

const player: Player = {
  id: "c1", name: "Ada Lovelace", window: "Single", passportRegion: "Europe", passportCountry: ["England"], positions: ["CM"], partners: [],
  cvUrl: "https://example.test/cv", videoUrl: "https://example.test/video", tmUrl: "https://example.test/tm", age: 20, preferredCountries: [], club: "", paymentPlan: "",
};
const noLinks: Player = { ...player, cvUrl: "", videoUrl: "", tmUrl: "" };

const isItem = (entry: ActionMenuEntry): entry is ActionMenuItem => !("divider" in entry);
const labels = (entries: ActionMenuEntry[]) => entries.map(entry => isItem(entry) ? entry.label : "---");
const item = (entries: ActionMenuEntry[], label: string) => {
  const found = entries.find(entry => isItem(entry) && entry.label === label);
  assert.ok(found && isItem(found), `${label} is in the menu`);
  return found;
};
/** Handlers that only record what was asked of them. */
function recorder() {
  const calls: string[] = [];
  const handlers: PlayerMenuHandlers = {
    view: (target: Player) => calls.push(`view ${target.id}`),
    open: url => calls.push(`open ${url}`),
    copy: (text, message) => calls.push(`copy ${JSON.stringify(text)} -> ${message}`),
    workflow: (target: Player, action: WorkflowAction) => calls.push(`${action} ${target.id}`),
  };
  return { calls, handlers };
}
/** Issue #153: the menu follows the row's own status, so "the menu on a tab" is the menu of a row with that status. */
const menu = (status: PlayerTab, target: Player = player) => playerMenuItems({ ...target, status }, recorder().handlers);

const LINKS = ["View details", "Open CV", "Copy CV link", "Open video", "Copy video link", "Open TM", "Copy TM link", "Copy profile"];

test("Active: the links, a divider, then Mark complete and Pause", () => {
  assert.deepEqual(labels(menu("active")), [...LINKS, "---", "Mark complete", "Pause"]);
});

test("Paused offers Unpause and Completed offers Renew, each after the divider", () => {
  assert.deepEqual(labels(menu("paused")), [...LINKS, "---", "Unpause"]);
  assert.deepEqual(labels(menu("completed")), [...LINKS, "---", "Renew"]);
});

test("Onboarding: the links, a divider, then Activate (plan 0083)", () => {
  assert.deepEqual(labels(menu("onboarding")), [...LINKS, "---", "Activate"]);
});

test("the divider appears exactly when both groups exist, and never first or last", () => {
  for (const tab of ["active", "paused", "completed", "onboarding"] as const) {
    const entries = menu(tab), dividers = entries.filter(entry => !isItem(entry)).length;
    assert.equal(dividers, 1, `${tab}: every tab has a workflow item since plan 0083`);
    if (dividers) assert.ok(isItem(entries[0]) && isItem(entries[entries.length - 1]), `${tab}: the divider is between groups`);
  }
});

test("a missing link disables its Open and Copy items only; Copy profile and the workflow stay enabled", () => {
  const entries = menu("active", noLinks);
  for (const label of ["Open CV", "Copy CV link", "Open video", "Copy video link", "Open TM", "Copy TM link"]) assert.equal(item(entries, label).disabled, true, label);
  for (const label of ["View details", "Copy profile", "Mark complete", "Pause"]) assert.ok(!item(entries, label).disabled, label);
  const partial = menu("active", { ...player, videoUrl: "" });
  assert.deepEqual(partial.filter(entry => isItem(entry) && entry.disabled).map(entry => (entry as ActionMenuItem).label), ["Open video", "Copy video link"]);
});

test("a present link enables its items", () => {
  const entries = menu("active");
  for (const label of LINKS) assert.ok(!item(entries, label).disabled, label);
});

test("Open hands the URL to the opener; each Copy sends its URL with its toast message", () => {
  const { calls, handlers } = recorder(), entries = playerMenuItems({ ...player, status: "active" }, handlers);
  for (const label of ["Open CV", "Open video", "Open TM", "Copy CV link", "Copy video link", "Copy TM link"]) item(entries, label).onSelect();
  assert.deepEqual(calls, [
    "open https://example.test/cv", "open https://example.test/video", "open https://example.test/tm",
    'copy "https://example.test/cv" -> CV link copied', 'copy "https://example.test/video" -> Video link copied', 'copy "https://example.test/tm" -> TM link copied',
  ]);
});

test("Copy profile copies profileText (name plus the three links, n/a for a missing one)", () => {
  const { calls, handlers } = recorder();
  item(playerMenuItems({ ...player, status: "onboarding" }, handlers), "Copy profile").onSelect();
  assert.deepEqual(calls, [`copy ${JSON.stringify(profileText(player))} -> Profile copied`]);
  assert.match(profileText(player), /^Ada Lovelace\n- CV - https:\/\/example\.test\/cv\n- Video - https:\/\/example\.test\/video\n- TM - https:\/\/example\.test\/tm$/);
  const none = recorder();
  item(playerMenuItems({ ...noLinks, status: "active" }, none.handlers), "Copy profile").onSelect();
  assert.deepEqual(none.calls, [`copy ${JSON.stringify("Ada Lovelace\n- CV - n/a\n- Video - n/a\n- TM - n/a")} -> Profile copied`]);
});

test("workflow items start their action for this player", () => {
  const { calls, handlers } = recorder();
  for (const [tab, label] of [["onboarding", "Activate"], ["active", "Mark complete"], ["active", "Pause"], ["paused", "Unpause"], ["completed", "Renew"]] as const) item(playerMenuItems({ ...player, status: tab }, handlers), label).onSelect();
  assert.deepEqual(calls, ["activate c1", "complete c1", "pause c1", "unpause c1", "renew c1"]);
});

test("the table has the default columns and one Actions column holding a menu labelled with the player's name (issue #153 PR B)", () => {
  const columns = playerColumns("active", recorder().handlers);
  assert.deepEqual(columns.map(column => column.header), ["Player", "Age", "Passport", "Positions", "Level", "Manager", "Payment", "Issues", "Video", "Partners", "Actions"], "issue #356 adds Manager after Level");
  const markup = renderToStaticMarkup(columns[columns.length - 1].render(player) as never);
  assert.match(markup, /aria-label="Actions for Ada Lovelace"/);
  assert.match(markup, /aria-haspopup="menu"/);
});

test("the Window cell (in the picker, hidden by default) is plain text, not a dropdown, and a dash when empty (plan 0064)", () => {
  const window = playerColumns("active", recorder().handlers, ["name", "window", "actions"]).find(column => column.header === "Window")!;
  const markup = renderToStaticMarkup(window.render(player) as never);
  assert.equal(markup, "Single");
  assert.doesNotMatch(markup, /combobox|<button|<select|aria-haspopup/);
  assert.match(renderToStaticMarkup(window.render({ ...player, window: "" }) as never), /—/);
});

test("View details comes first, is always enabled and opens this player's page (plan 0068)", () => {
  for (const tab of ["active", "paused", "completed", "onboarding"] as const) {
    const entries = menu(tab, noLinks);
    assert.equal(labels(entries)[0], "View details", tab);
    assert.ok(!item(entries, "View details").disabled, tab);
  }
  const { calls, handlers } = recorder();
  item(playerMenuItems({ ...player, status: "active" }, handlers), "View details").onSelect();
  assert.deepEqual(calls, ["view c1"]);
  assert.equal(playerHref({ id: "a b/c" }), "/players/a%20b%2Fc", "the contact ID is encoded");
});

test("the player name links to the detail page in the same tab; a paused player keeps the pause-reason tooltip on any tab (plan 0068, issue #153)", () => {
  const name = (tab: ViewTab, target: Player) => renderToStaticMarkup(playerColumns(tab, recorder().handlers)[0].render(target) as never);
  const active = name("active", { ...player, status: "active" });
  assert.match(active, /^<a class="player-name-link" href="\/players\/c1">Ada Lovelace<\/a>$/);
  assert.doesNotMatch(active, /target=/, "same tab");
  assert.match(name("paused", { ...player, status: "active" }), /^<a /, "the row's status decides, not the tab");
  assert.match(name("all", { ...player, status: "paused", pauseReason: "Injured" }), /^<span class="ds-tooltip-wrap">/, "on All too");
  const paused = name("paused", { ...player, status: "paused", pauseReason: "Injured" });
  assert.match(paused, /^<span class="ds-tooltip-wrap">/, "the tooltip wraps the link");
  assert.match(paused, /<a class="player-name-link" href="\/players\/c1">Ada Lovelace<\/a>/);
});

const headers = (tab: ViewTab, visible?: Parameters<typeof playerColumns>[2]) => playerColumns(tab, recorder().handlers, visible).map(column => column.header);

test("each tab has its own default columns: Status on All and Onboarding, Partners on all but Onboarding, Manager on All, Active and Onboarding (issue #356); Window, Player ID and YouTube only in the picker (issue #153)", () => {
  const base = ["Player", "Age", "Passport", "Positions", "Level", "Manager", "Payment", "Issues", "Video", "Partners", "Actions"];
  assert.deepEqual(headers("active"), base, "active");
  for (const tab of ["completed", "paused"] as const) assert.deepEqual(headers(tab), base.filter(header => header !== "Manager"), tab);
  assert.deepEqual(headers("all"), ["Player", "Status", ...base.slice(1)], "All adds Status after the player");
  assert.deepEqual(headers("onboarding"), ["Player", "Status", ...base.slice(1).filter(header => header !== "Partners")], "Onboarding has Status and no Partners");
  for (const tab of ["all", "active", "completed", "paused", "onboarding"] as const) assert.equal(TAB_COLUMNS[tab].length, headers(tab).length, tab);
});

test("a chosen column list keeps the registry's order (the picker cannot reorder)", () => {
  assert.deepEqual(headers("onboarding", ["actions", "partners", "name", "playerId", "youtube"]), ["Player", "Player ID", "YouTube", "Partners", "Actions"]);
  assert.deepEqual(headers("active", []), []);
});

test("the Payment cell shows the plan and its state badge; no plan and no state show the dash (issue #153 payment state rules)", () => {
  const column = playerColumns("active", recorder().handlers).find(column => column.header === "Payment")!;
  const cell = (payment: Player["payment"]) => renderToStaticMarkup(React.createElement(React.Fragment, null, column.render({ ...player, payment })));
  // Issue #356: the state is a chip of the design system's tone set.
  assert.match(cell({ plan: "Custom", state: "Overdue" }), /<span>Custom<\/span><span class="ds-tone-chip ds-tone-chip--danger">Overdue<\/span>/);
  assert.match(cell({ plan: "Full (card)", state: "Paid in full" }), /Full \(card\).*ds-tone-chip--success">Paid in full/);
  assert.equal(cell({ plan: "Split" }), '<span class="players-payment"><span>Split</span></span>', "a failed lookup: GHL's plan, no state");
  assert.equal(cell(undefined), '<span class="muted">—</span>');
  assert.equal(cell({ plan: "" }), '<span class="muted">—</span>');
});

const saved: Player = { ...noLinks, id: "sub 1", name: "Mira Stone", window: "Double", passportRegion: "", passportCountry: [], positions: [], registration: { status: "awaiting_payment", submittedAt: "2026-03-03T00:00:00.000Z" } };

test("a saved registration on the Onboarding tab opens its Approvals page and its menu has View registration only", () => {
  assert.equal(playerHref(saved), "/approvals/sub%201");
  const { calls, handlers } = recorder(), entries = playerMenuItems(saved, handlers);
  assert.deepEqual(labels(entries), ["View registration"]);
  item(entries, "View registration").onSelect();
  assert.deepEqual(calls, ["view sub 1"]);
  const name = renderToStaticMarkup(playerColumns("onboarding", handlers)[0].render(saved) as never);
  assert.match(name, /^<a class="player-name-link" href="\/approvals\/sub%201">Mira Stone<\/a>$/);
});

test("the Status cell shows a registration's status (flow 1 and flow 2) and a contact's D1 status (issue #153)", () => {
  const status = playerColumns("all", recorder().handlers).find(column => column.header === "Status")!;
  // Issue #356: the tone set of the mockup (Onboarding blue, Completed neutral).
  const html = (target: Player) => renderToStaticMarkup(status.render(target) as never);
  assert.match(html(saved), /ds-tone-chip--neutral[^>]*>.*Awaiting payment/);
  assert.match(html({ ...saved, registration: { status: "pending_review", submittedAt: "" } }), /ds-tone-chip--warning[^>]*>.*Pending Approval/);
  assert.match(html({ ...saved, registration: { status: "changes_requested", submittedAt: "" } }), /ds-tone-chip--info[^>]*>.*Changes requested/);
  assert.match(html({ ...saved, registration: { status: "proof_uploaded", submittedAt: "" } }), /ds-tone-chip--warning/, "a flow 2 status");
  for (const [value, tone, label] of [["active", "success", "Active"], ["paused", "warning", "Paused"], ["onboarding", "info", "Onboarding"], ["completed", "neutral", "Completed"]] as const) {
    assert.match(html({ ...player, status: value }), new RegExp(`ds-tone-chip--${tone}[^>]*>.*${label}<`), value);
  }
  assert.equal(html(player), '<span class="muted">—</span>', "a row with no status shows the dash");
});

test("on All, each row's Actions menu has its own status's actions; a registration keeps View registration only (issue #153, AC 19)", () => {
  const actions = playerColumns("all", recorder().handlers).find(column => column.header === "Actions")!;
  const items = (target: Player) => {
    const element = actions.render(target) as React.ReactElement<{ items: ActionMenuEntry[] }>;
    return labels(element.props.items).slice(labels(element.props.items).indexOf("---") + 1);
  };
  assert.deepEqual(items({ ...player, status: "active" }), ["Mark complete", "Pause"]);
  assert.deepEqual(items({ ...player, status: "paused" }), ["Unpause"]);
  assert.deepEqual(items({ ...player, status: "completed" }), ["Renew"]);
  assert.deepEqual(items({ ...player, status: "onboarding" }), ["Activate"]);
  assert.deepEqual(labels((actions.render(saved) as React.ReactElement<{ items: ActionMenuEntry[] }>).props.items), ["View registration"]);
  assert.deepEqual(labels(playerMenuItems(player, recorder().handlers)), LINKS, "no status, no workflow items");
});
