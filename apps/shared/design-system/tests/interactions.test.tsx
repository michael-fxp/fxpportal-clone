// Regression checks for the dashboard widgets. Run with `pnpm test` in this package (uses the local tsx).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { niceTicks, nextActive, LineChart, DonutChart, BarChart } from "../src/components/charts";
import { KanbanBoard, moveCard, type KanbanColumnData } from "../src/components/kanban";
import { WorldMap, markerPosition } from "../src/components/world-map";
import { tabTarget } from "../src/components/navigation";
import { WORLD_LAND_PATH, WORLD_MAP_VIEWBOX } from "../src/data/world-map";

const columns: KanbanColumnData[] = [
  { id: "todo", title: "Yet to start", tone: 1, cards: [{ id: "a", title: "Alpha" }, { id: "b", title: "Beta" }] },
  { id: "doing", title: "In progress", tone: 2, cards: [{ id: "c", title: "Gamma" }] },
  { id: "done", title: "Completed", tone: 3, cards: [] },
];

test("moveCard moves a card to the end of its target and keeps every card", () => {
  const next = moveCard(columns, "a", "doing");
  assert.deepEqual(next.find(column => column.id === "todo")?.cards.map(card => card.id), ["b"]);
  assert.deepEqual(next.find(column => column.id === "doing")?.cards.map(card => card.id), ["c", "a"]);
  assert.equal(next.flatMap(column => column.cards).length, 3);
  assert.equal(columns[0].cards.length, 2, "input is not mutated");
});

test("moveCard with an unknown card leaves the board unchanged", () => {
  const next = moveCard(columns, "missing", "done");
  assert.deepEqual(next.map(column => column.cards.length), [2, 1, 0]);
});

test("nextActive steps, clamps, jumps and clears", () => {
  assert.equal(nextActive(null, "ArrowRight", 3), 0);
  assert.equal(nextActive(null, "ArrowLeft", 3), 2);
  assert.equal(nextActive(2, "ArrowRight", 3), 2);
  assert.equal(nextActive(0, "ArrowLeft", 3), 0);
  assert.equal(nextActive(1, "End", 3), 2);
  assert.equal(nextActive(1, "Home", 3), 0);
  assert.equal(nextActive(1, "Escape", 3), null);
  assert.equal(nextActive(1, "Enter", 3), undefined, "other keys are not handled");
  assert.equal(nextActive(null, "ArrowRight", 0), undefined, "empty charts ignore keys");
});

test("tabTarget wraps around for the tablist", () => {
  assert.equal(tabTarget(2, "ArrowRight", 3), 0);
  assert.equal(tabTarget(0, "ArrowLeft", 3), 2);
  assert.equal(tabTarget(1, "End", 3), 2);
});

test("niceTicks covers the maximum with 1, 2 or 5 steps", () => {
  for (const max of [1, 7, 36.9, 215, 6800, 16300]) {
    const ticks = niceTicks(max);
    assert.equal(ticks[0], 0);
    assert.ok(ticks[ticks.length - 1] >= max, `top tick covers ${max}`);
    const step = ticks[1] - ticks[0];
    const mantissa = Number((step / Math.pow(10, Math.floor(Math.log10(step)))).toFixed(6));
    assert.ok([1, 2, 5].includes(mantissa), `round step for ${max}: ${step}`);
  }
});

test("markerPosition places New York and Sydney on the equirectangular map", () => {
  const newYork = markerPosition(40.7, -74);
  assert.ok(Math.abs(newYork.left - 29.4) < 0.2, `longitude ${newYork.left}`);
  assert.ok(Math.abs(newYork.top - 27.3) < 0.2, `latitude ${newYork.top}`);
  const sydney = markerPosition(-33.9, 151.2);
  assert.ok(sydney.left > 90 && sydney.top > 65, "Sydney is bottom right");
});

test("kanban cards are draggable, labelled, and keep move buttons", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { columns, label: "Targets board", onMove: () => undefined }));
  assert.match(html, /draggable="true"/);
  assert.match(html, /data-column-id="doing"/);
  assert.match(html, /aria-label="Move Alpha to In progress"/);
  assert.match(html, /aria-live="polite"/);
});

test("read-only kanban has no drag handles or move buttons", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { columns, label: "Read only" }));
  assert.doesNotMatch(html, /draggable=/);
  assert.doesNotMatch(html, /Move Alpha/);
});

test("line chart exposes a labelled keyboard group, a table toggle and a legend for two series", () => {
  const html = renderToStaticMarkup(createElement(LineChart, {
    title: "Revenue", categories: ["Jan", "Feb"], series: [{ label: "Current", values: [1, 2], tone: 1 }, { label: "Previous", values: [2, 1], tone: "muted" }],
  }));
  assert.match(html, /role="group"[^>]*aria-label="Revenue\./);
  assert.match(html, /Show as table/);
  assert.match(html, /aria-label="Legend"/);
  assert.match(html, /tabindex="0"/);
});

test("single-series bar chart has no legend and keeps its table alternative", () => {
  const html = renderToStaticMarkup(createElement(BarChart, { title: "Tasks", categories: ["Jan"], series: [{ label: "Tasks", values: [3], tone: 1 }] }));
  assert.doesNotMatch(html, /aria-label="Legend"/);
  assert.match(html, /Show as table/);
});

test("donut describes every segment and its share in the image label", () => {
  const html = renderToStaticMarkup(createElement(DonutChart, {
    title: "Status", segments: [{ label: "Done", value: 3, tone: 3 }, { label: "Open", value: 1, tone: 2 }],
  }));
  assert.match(html, /role="img" aria-label="Status\. Done 3, 75\.0%; Open 1, 25\.0%\."/);
});

test("world map buttons carry their location and value; land outline is generated", () => {
  const html = renderToStaticMarkup(createElement(WorldMap, {
    title: "Revenue by location", markers: [{ id: "nyc", label: "New York", latitude: 40.7, longitude: -74, value: 72 }],
  }));
  assert.match(html, /aria-label="New York: 72"/);
  assert.match(html, /<button[^>]*class="ds-map__marker"/);
  assert.ok(WORLD_LAND_PATH.length > 10000, "land outline is generated");
  assert.equal(WORLD_MAP_VIEWBOX, "0 0 360 180");
});

test("sidebar account button name keeps its visible text (initials, name, role)", async () => {
  const { SidebarUser } = await import("../src/components/app-shell");
  const html = renderToStaticMarkup(createElement(SidebarUser, { name: "Jordan Ellis", role: "Developer", menu: [] }));
  assert.match(html, /aria-label="JE Jordan Ellis Developer, account menu"/);
  assert.match(html, /<\/span> <span class="app-user__text/, "separator text node keeps the visible words apart");
});

test("chart states: loading, empty and error replace the plot and hide the table toggle", () => {
  const base = { title: "Revenue", categories: ["Jan"], series: [{ label: "Current", values: [1], tone: 1 as const }, { label: "Previous", values: [2], tone: "muted" as const }] };
  const loading = renderToStaticMarkup(createElement(LineChart, { ...base, state: { kind: "loading" } }));
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /Loading revenue/);
  assert.doesNotMatch(loading, /Show as table/);
  const empty = renderToStaticMarkup(createElement(LineChart, { ...base, state: { kind: "empty", message: "Nothing this week." } }));
  assert.match(empty, /No data for this period/);
  assert.match(empty, /Nothing this week\./);
  const error = renderToStaticMarkup(createElement(BarChart, { title: "Tasks", categories: ["Jan"], series: [{ label: "Tasks", values: [3], tone: 1 }], state: { kind: "error", onRetry: () => undefined } }));
  assert.match(error, /role="alert"/);
  assert.match(error, /Tasks could not load/);
  assert.match(error, /Try again/);
  assert.doesNotMatch(error, /class="ds-chart__plot"/);
});

test("alerts have success, info and error tones with the right roles", async () => {
  const { Alert } = await import("../src/components/feedback");
  const success = renderToStaticMarkup(createElement(Alert, { tone: "success", children: "Saved" }));
  assert.match(success, /fxp-alert--success/);
  assert.match(success, /role="status"/);
  const error = renderToStaticMarkup(createElement(Alert, { tone: "error", children: "Failed" }));
  assert.match(error, /role="alert"/);
  assert.match(renderToStaticMarkup(createElement(Alert, { children: "Note" })), /role="status"/);
});

test("rail lists and delivery say what to do when they are empty", async () => {
  const { NotificationList, ActivityList, ContactList } = await import("../src/components/people");
  const { DeliveryList } = await import("../src/components/widgets");
  assert.match(renderToStaticMarkup(createElement(NotificationList, { items: [] })), /No notifications\./);
  assert.match(renderToStaticMarkup(createElement(ActivityList, { items: [], empty: "Nothing yet." })), /Nothing yet\./);
  assert.match(renderToStaticMarkup(createElement(ContactList, { items: [] })), /No contacts yet\./);
  assert.match(renderToStaticMarkup(createElement(DeliveryList, { items: [], label: "Empty deliveries" })), /No deliveries yet\./);
});

test("landmarks take their names from props, and repeated cards keep unique ids", async () => {
  const { Breadcrumbs } = await import("../src/components/navbar");
  const { RightRail } = await import("../src/components/people");
  const { PromoCard } = await import("../src/components/widgets");
  assert.match(renderToStaticMarkup(createElement(Breadcrumbs, { label: "Settings path", items: [{ label: "Settings" }] })), /aria-label="Settings path"/);
  assert.match(renderToStaticMarkup(createElement(RightRail, { label: "Layout rail", children: null })), /aria-label="Layout rail"/);
  // Two cards in one tree: each heading id must differ.
  const both = renderToStaticMarkup(createElement(Fragment, null, createElement(PromoCard, { title: "A", text: "a" }), createElement(PromoCard, { title: "B", text: "b" })));
  const ids = [...both.matchAll(/aria-labelledby="([^"]+)"/g)].map(match => match[1]);
  assert.equal(ids.length, 2, "both cards are labelled");
  assert.notEqual(ids[0], ids[1], "each card has its own heading id");
});

test("contents: every link has a target, and the active section picks the last one reached", async () => {
  const { brochureToc, tocIds, pickActiveId } = await import("../preview/brochure-toc");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const root = path.resolve(import.meta.dirname, "../preview");
  const sources = ["main.tsx", "brochure-kit.tsx", "brochure-dashboard.tsx", "brochure-dashboard-lists.tsx"].map(file => fs.readFileSync(path.join(root, file), "utf8")).join("\n");
  const links = brochureToc.flatMap(group => group.links);
  assert.equal(links.length, 25, "all 25 links from the previous bar are kept");
  assert.equal(new Set(tocIds).size, tocIds.length, "no duplicate targets");
  for (const id of tocIds) assert.ok(sources.includes(`id="${id}"`), `target #${id} exists in the brochure`);
  // Active tracking: the last target whose top has reached the band; the first before any target; the last at the bottom.
  const targets = [{ id: "a", top: -400 }, { id: "b", top: 60 }, { id: "c", top: 500 }];
  assert.equal(pickActiveId(targets, 120, false), "b");
  assert.equal(pickActiveId(targets, 120, true), "c", "bottom of the page selects the last section");
  assert.equal(pickActiveId([{ id: "a", top: 900 }, { id: "b", top: 1200 }], 120, false), "a", "before the first section reached, the first is current");
  assert.equal(pickActiveId([], 120, false), undefined);
});

test("contents render as a labelled navigation with a compact toggle", async () => {
  const { BrochureToc } = await import("../preview/brochure-toc");
  const { ThemeProvider } = await import("../src/components/theme");
  const html = renderToStaticMarkup(createElement(ThemeProvider, null, createElement(BrochureToc)));
  assert.match(html, /aria-label="Brochure contents"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-controls="brochure-toc-body"/);
  assert.equal([...html.matchAll(/data-toc-id="/g)].length, 25, "25 links are rendered");
});
