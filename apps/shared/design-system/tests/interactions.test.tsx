// Regression checks for the dashboard widgets. Run with `pnpm test` in this package (uses the local tsx).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { niceTicks, nextActive, LineChart, DonutChart, BarChart } from "../src/components/charts";
import { arrangeCards, KanbanBoard, moveCard, orderColumns, parseSavedOrder, type KanbanColumnData } from "../src/components/kanban";
import { canStartDrag, DRAG_CLICK_WINDOW, DRAG_DISTANCE, dropCard, dropLayout, endsDrag, liftCard, NOT_DRAGGED, opensCard, panScroll, pressOnScrollbar, startsPan, stepLayout } from "../src/components/ui/kanban";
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

test("the Kanban story's check names its note, because the board has a status live region too (plan 0076)", () => {
  const story = readFileSync(new URL("../src/stories/boards.stories.tsx", import.meta.url), "utf8");
  const board = renderToStaticMarkup(createElement(KanbanBoard, { label: "Board", columns }));
  assert.match(board, /role="status"/, "the board's live region");
  assert.match(story, /role="status" aria-label="Move log"/);
  assert.match(story, /getByRole\("status", \{ name: "Move log" \}\)/);
  assert.doesNotMatch(story, /getByRole\("status"\)/);
});

test("a board without onMove has no handles and no grab; a card takes a link and actions; the empty text can be replaced (plan 0076)", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { label: "Videos", emptyText: "Nothing here.", columns: [
    { id: "a", title: "Review", tone: 1, cards: [{ id: "x", title: "Sam", href: "/players/1", actions: createElement("button", { type: "button" }, "Pass") }] },
    { id: "b", title: "Done", tone: 2, cards: [] },
  ] }));
  assert.ok(html.includes('<a href="/players/1">Sam</a>'), "the title links");
  assert.match(html, /class="ds-task__actions" data-kanban-no-drag=""><button type="button">Pass<\/button>/);
  assert.ok(html.includes("Nothing here."));
  assert.ok(!html.includes("data-kanban-handle"));
  assert.ok(!html.includes("data-movable"));
  assert.ok(!html.includes('aria-label="Move'));
});

test("a board with onMove: every card has a keyboard handle, the empty column invites a drop, columns have no handle without onColumnsReorder", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { label: "Tasks", columns, onMove: () => undefined }));
  assert.match(html, /<button type="button" class="ds-kanban__handle ds-task__handle" aria-label="Move Alpha"[^>]*data-kanban-handle=""[^>]*aria-describedby="[^"]+-instructions"[^>]*aria-pressed="false"/);
  assert.equal((html.match(/data-movable="true"/g) ?? []).length, 3);
  assert.ok(html.includes("No tasks yet. Drop a card here."));
  assert.ok(!html.includes("Move Yet to start column"));
  assert.match(html, /Press Space or Enter to pick up/);
  assert.ok(!html.includes("ds-task__actions"));
});

test("onColumnsReorder gives every column a handle", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { label: "Tasks", columns, onColumnsReorder: () => undefined }));
  for (const title of ["Yet to start", "In progress", "Completed"]) assert.ok(html.includes(`aria-label="Move ${title} column"`), title);
  assert.ok(!html.includes('aria-label="Move Alpha"'), "cards stay put without onMove");
});

test("a card shows the reference's fields: code, estimate, priority, labels, assignee and due date", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { label: "Tasks", columns: [{ id: "a", title: "Building", eyebrow: "In flight", tone: 1, cards: [
    { id: "x", title: "Refresh tokens", code: "DS-31", estimate: "8 pts", priority: "high", labels: ["Design system"], people: [{ name: "Emma Wilson" }], due: "Aug 25" },
  ] }] }));
  for (const text of ["In flight", "DS-31", "8 pts", "Priority: </span>High", "Design system", "Assigned to Emma Wilson", "Due </span>Aug 25"]) assert.ok(html.includes(text), text);
  assert.ok(html.includes("fxp-status--danger"));
});

test("only a movable card gets the grab cursor, and its fields stay selectable", () => {
  const css = readFileSync(new URL("../src/styles/widgets.css", import.meta.url), "utf8");
  assert.ok(css.includes(".ds-task[data-movable]{cursor:grab;"));
  assert.ok(css.includes(".ds-task[data-movable] .ds-task__actions{cursor:auto;-webkit-user-select:text;user-select:text}"));
  const html = renderToStaticMarkup(createElement(KanbanBoard, { label: "Tasks", onMove: () => undefined, columns: [{ id: "a", title: "A", tone: 1, cards: [{ id: "x", title: "X", actions: "Note" }] }] }));
  assert.ok(html.includes('class="ds-task__actions" data-kanban-no-drag="">Note'), "pressing in the actions never starts a drag, so their text can be selected");
  assert.ok(!/\.ds-task\{cursor:grab/.test(css));
});

test("moveCard places a card at an index, in its own column or another", () => {
  const within = moveCard(columns, "b", "todo", 0);
  assert.deepEqual(within[0].cards.map(card => card.id), ["b", "a"]);
  const across = moveCard(columns, "a", "doing", 0);
  assert.deepEqual(across[1].cards.map(card => card.id), ["a", "c"]);
  assert.deepEqual(moveCard(columns, "a", "doing", 99)[1].cards.map(card => card.id), ["c", "a"], "an index past the end is the end");
  assert.equal(moveCard(columns, "a", "nowhere").flatMap(column => column.cards).length, 3, "an unknown column loses nothing");
});

test("orderColumns follows the ids and keeps unnamed columns after them in their own order", () => {
  assert.deepEqual(orderColumns(columns, ["done", "todo"]).map(column => column.id), ["done", "todo", "doing"]);
  assert.deepEqual(orderColumns(columns, ["gone"]).map(column => column.id), ["todo", "doing", "done"]);
});

test("stepLayout: arrows move a held card within and across columns, skip refused columns and stop at the edges", () => {
  const layout = columns.map(column => ({ id: column.id, items: column.cards.map(card => card.id) }));
  assert.deepEqual(stepLayout(layout, "item", "a", "ArrowDown")?.layout?.[0].items, ["b", "a"]);
  assert.equal(stepLayout(layout, "item", "a", "ArrowUp")?.outcome, "edge");
  assert.deepEqual(stepLayout(layout, "item", "b", "ArrowRight")?.layout?.map(column => column.items), [["a"], ["c", "b"], []]);
  assert.deepEqual(stepLayout(layout, "item", "a", "ArrowRight", (_id, to) => to !== "doing")?.layout?.map(column => column.items), [["b"], ["c"], ["a"]], "skips a column it may not go to");
  assert.deepEqual(stepLayout(layout, "item", "a", "ArrowRight", (_id, to) => to === "todo"), { outcome: "refused", refused: ["doing", "done"] });
  assert.equal(stepLayout(layout, "item", "a", "ArrowLeft")?.outcome, "edge");
  assert.deepEqual(stepLayout(layout, "column", "doing", "ArrowLeft")?.layout?.map(column => column.id), ["doing", "todo", "done"]);
  assert.equal(stepLayout(layout, "column", "done", "ArrowRight")?.outcome, "edge");
  assert.equal(stepLayout(layout, "item", "a", "Home"), null);
  assert.deepEqual(layout[0].items, ["a", "b"], "input is not mutated");
});

test("dropLayout: a card dropped on another of its column takes that card's index, as the sortable preview shows", () => {
  const layout = [{ id: "x", items: ["a", "b", "c"] }, { id: "y", items: ["d"] }];
  assert.deepEqual(dropLayout(layout, "a", "c")[0].items, ["b", "c", "a"], "down onto the last card");
  assert.deepEqual(dropLayout(layout, "c", "a")[0].items, ["c", "a", "b"], "up onto the first card");
  assert.deepEqual(dropLayout(layout, "a", null)[0].items, ["a", "b", "c"], "dropped on the column: where the preview put it");
  assert.deepEqual(dropLayout(layout, "a", "d").map(column => column.items), [["a", "b", "c"], ["d"]], "a card of another column changes nothing here");
  assert.deepEqual(layout[0].items, ["a", "b", "c"], "input is not mutated");
});

test("parseSavedOrder keeps only lists of ids, so a bad stored value never breaks the board", () => {
  assert.deepEqual(parseSavedOrder('{"columns":["b",1,"a"],"cards":{"review":"x","done":["v1",2],"list":[]}}'), { columns: ["b", "a"], cards: { done: ["v1"], list: [] } });
  for (const raw of [null, "", "nope", "[]", '{"cards":[1]}', "42"]) assert.deepEqual(parseSavedOrder(raw), { columns: [], cards: {} }, String(raw));
});

test("arrangeCards puts cards the viewer has not arranged first, then the arranged ones in their order", () => {
  const cards = [{ id: "old1" }, { id: "new" }, { id: "old2" }];
  assert.deepEqual(arrangeCards(cards, ["old2", "old1", "gone"]).map(card => card.id), ["new", "old2", "old1"]);
});

test("a drag never starts from a field, link or button inside a card, but does from a handle", () => {
  const element = (selector: string) => ({ closest: (query: string) => (query.split(",").some(part => part.trim() === selector) ? {} : null) });
  const saved = (globalThis as { Element?: unknown }).Element;
  Object.assign(globalThis, { Element: Object });
  try {
    assert.equal(canStartDrag(element("input") as unknown as Element), false);
    assert.equal(canStartDrag(element("a[href]") as unknown as Element), false);
    assert.equal(canStartDrag(element("button:not([data-kanban-handle]):not([data-kanban-open])") as unknown as Element), false);
    assert.equal(canStartDrag(element("nothing") as unknown as Element), true);
  } finally { Object.assign(globalThis, { Element: saved }); }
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

test("kanban cards are labelled, name their column, and the board has a live region", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { columns, label: "Targets board", onMove: () => undefined }));
  assert.match(html, /data-column-id="doing"/);
  assert.match(html, /aria-labelledby="task-a"/);
  assert.match(html, /aria-live="polite"/);
});

test("read-only kanban has no drag handles or move buttons", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { columns, label: "Read only" }));
  assert.doesNotMatch(html, /data-kanban-handle/);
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

test("sidebar card pills (issue #698): everything that fits one row, else the first badge with +n and the full list in the title and the button name", async () => {
  const { SidebarUser, sidebarPills } = await import("../src/components/app-shell");
  assert.deepEqual(sidebarPills("Staff", ["Editor"]), { shown: ["Staff", "Editor"], more: 0 });
  assert.deepEqual(sidebarPills("Admin", ["Approver"]), { shown: ["Admin", "Approver"], more: 0 }, "one badge is never collapsed");
  assert.deepEqual(sidebarPills("Staff", ["Editor", "Admin"]), { shown: ["Staff", "Editor", "Admin"], more: 0 }, "three short pills fit");
  assert.deepEqual(sidebarPills("Staff", ["CV & Profiles", "Opportunities", "Admin"]), { shown: ["Staff", "CV & Profiles +2"], more: 2 });
  assert.deepEqual(sidebarPills("Staff", ["CV & Profiles", "Opportunities"]), { shown: ["Staff", "CV & Profiles +1"], more: 1 });
  assert.deepEqual(sidebarPills("Staff", []), { shown: ["Staff"], more: 0 });
  assert.deepEqual(sidebarPills("Staff", ["A", "B", "C"], 5), { shown: ["Staff", "A +2"], more: 2 }, "the row width is a parameter");

  const badges = ["CV & Profiles", "Opportunities", "Admin"];
  const crowded = renderToStaticMarkup(createElement(SidebarUser, { name: "Jordan Ellis", role: "Staff", badges, menu: [] }));
  assert.match(crowded, /aria-label="JE Jordan Ellis Staff CV &amp; Profiles Opportunities Admin, account menu"/);
  assert.match(crowded, /class="app-user__badges" title="Staff, CV &amp; Profiles, Opportunities, Admin"/);
  assert.match(crowded, />CV &amp; Profiles \+2</);
  assert.doesNotMatch(crowded, />Opportunities</, "the rest are only in the title");
  const roomy = renderToStaticMarkup(createElement(SidebarUser, { name: "Jordan Ellis", role: "Admin", badges: ["Approver"], menu: [] }));
  assert.doesNotMatch(roomy, /title=/, "a card that fits has no title");
  assert.match(roomy, />Admin<[\s\S]*>Approver</);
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
  assert.equal(links.length, 29, "the 25 links from the previous bar are kept, plus Form sections, Review and approvals, Storybook and Accordion");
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
  assert.equal([...html.matchAll(/data-toc-id="/g)].length, 29, "29 links are rendered");
});

test("wizard: progress, heading badge, disabled future stops, Back hidden on step 1 and the submit label on the last step", async () => {
  const { Wizard } = await import("../src/components/wizard-flow");
  const steps = [{ title: "One", description: "First." }, { title: "Two" }, { title: "Three" }];
  const props = { steps, completed: 0, onNavigate: () => undefined, onBack: () => undefined, onContinue: () => undefined, submitLabel: "Send it" };
  const first = renderToStaticMarkup(createElement(Wizard, { ...props, step: 0 }, createElement("p", null, "Fields")));
  const meter = first.match(/<div[^>]*role="progressbar"[^>]*>/)?.[0] ?? "";
  assert.match(meter, /aria-valuenow="1"/);
  assert.match(meter, /aria-valuetext="Step 1 of 3: One"/);
  assert.match(first, /data-step-badge="STEP 1"/);
  assert.match(first, /aria-current="step"/);
  assert.match(first, /<button class="btn btn-secondary" type="button" hidden="">Back<\/button>/, "no Back on the first step");
  assert.match(first, />Continue<\/button>/);
  const third = /<button[^>]*class="wizard-stop"[^>]*disabled=""/.test(first);
  assert.ok(third, "the stop after completed + 1 is disabled");
  const last = renderToStaticMarkup(createElement(Wizard, { ...props, step: 2, error: "Fix this", draftStatus: "Draft saved", busy: true }, null));
  assert.match(last, />Send it<\/button>/);
  assert.match(last, /role="alert">Fix this</);
  assert.match(last, /<button class="btn btn-primary" aria-disabled="true" aria-busy="true" type="submit"/, "off and busy, with the focus kept (issue #898)");
  assert.match(last, /role="status">Draft saved</);
});

test("repeatable rows: first row cannot be removed at the minimum, add stops at the maximum", async () => {
  const { RepeatableRows } = await import("../src/components/wizard-flow");
  const render = (count: number, extra = {}) => renderToStaticMarkup(createElement(RepeatableRows<{ name: string }>, {
    label: "Club", items: Array.from({ length: count }, () => ({ name: "" })), onChange: () => undefined, createItem: () => ({ name: "" }), max: 3,
    renderFields: (_item, index) => createElement("input", { name: "club" + index }), ...extra,
  }));
  const one = render(1);
  assert.match(one, /Club 1/);
  assert.doesNotMatch(one, /Remove club/);
  assert.match(one, />Add club<\/button>|Add club/);
  const two = render(2);
  assert.match(two, /aria-label="Remove club 1"/);
  assert.match(two, /aria-label="Remove club 2"/);
  const full = render(3);
  assert.match(full, /repeatable-add" disabled=""/);
  assert.match(full, /You can add up to 3 clubs\./);
  assert.match(render(1, { min: 0 }), /aria-label="Remove club 1"/, "min 0 lets the only row go");
});

test("dropzone file checks: images by default, documents by extension, size and count limits", async () => {
  const { checkFiles } = await import("../src/components/upload-dropzone");
  const file = (name: string, type: string, size = 100) => ({ name, type, size });
  assert.equal(checkFiles([file("a.png", "image/png")]), "");
  assert.equal(checkFiles([file("a.png", "image/jpeg")]), "Choose a valid JPG, PNG or WebP image.", "name and MIME must agree for images");
  assert.equal(checkFiles([file("a.gif", "image/gif")]), "Choose a valid JPG, PNG or WebP image.");
  assert.equal(checkFiles([file("a.png", "image/png", 0)]), "Choose a JPG, PNG or WebP image that is not empty.");
  assert.equal(checkFiles([file("a.png", "image/png", 11 * 1024 * 1024)]), "Choose a file up to 10 MB.");
  assert.equal(checkFiles([file("a.png", "image/png"), file("b.png", "image/png")]), "Choose one JPG, PNG or WebP image at a time.");
  assert.equal(checkFiles([file("a.png", "image/png"), file("b.png", "image/png"), file("c.png", "image/png"), file("d.png", "image/png")], { maxFiles: 3 }), "Choose up to 3 JPG, PNG or WebP images.");
  const docs = { accept: ".pdf,.doc,.docx", typeLabel: "PDF or Word file" };
  assert.equal(checkFiles([file("cv.PDF", "application/pdf")], docs), "");
  assert.equal(checkFiles([file("cv.docx", "")], docs), "", "extension alone is enough when the browser sends no type");
  assert.equal(checkFiles([file("cv.png", "image/png")], docs), "Choose a valid PDF or Word file.");
  assert.equal(checkFiles([file("scan.pdf", "application/pdf")], { accept: "image/jpeg,image/png,image/webp,.pdf", typeLabel: "file" }), "");
});

test("dropzone wording: images and photos by default, and a caller's prompt replaces it", async () => {
  const { UploadDropzone } = await import("../src/components/upload-dropzone");
  const render = (props: Partial<Parameters<typeof UploadDropzone>[0]> = {}) => renderToStaticMarkup(createElement(UploadDropzone, { label: "File", ...props }));
  assert.match(render(), /Drag your image here, or choose a file/);
  assert.match(render({ maxFiles: 3 }), /Drag your photos here, or choose files/);
  const pdf = render({ prompt: "Drag your PDF here, or choose a file" });
  assert.match(pdf, /Drag your PDF here, or choose a file/);
  assert.doesNotMatch(pdf, /Drag your image/);
});

test("dropzone singleFileName: a chosen PDF's name shows once with its size; without it a box keeps its markup, and an image keeps its preview", async () => {
  const { UploadDropzone } = await import("../src/components/upload-dropzone");
  const render = (file: File, props: Partial<Parameters<typeof UploadDropzone>[0]> = {}) => renderToStaticMarkup(createElement(UploadDropzone, { label: "File", accept: "application/pdf,image/png", value: [file], ...props }));
  const shown = (markup: string, name: string) => (markup.match(new RegExp(`>${name}<`, "g")) ?? []).length;
  const pdf = new File(["%PDF-1.7"], "good-cv.pdf", { type: "application/pdf" }), image = new File(["png"], "photo.png", { type: "image/png" });
  const once = render(pdf, { singleFileName: true });
  assert.equal(shown(once, "good-cv.pdf"), 1);
  assert.match(once, /<div class="file-name">good-cv\.pdf<\/div><div class="file-size">1 KB<\/div>/);
  assert.doesNotMatch(once, /upload-file-name/);
  assert.match(render(pdf), /<span class="upload-file-name">good-cv\.pdf<\/span>/, "the default stays");
  assert.equal(shown(render(pdf), "good-cv.pdf"), 2);
  assert.match(render(image, { singleFileName: true }), /<img [^>]*alt="File: photo\.png"/);
});

test("dropzone onReject: a refused file goes to the caller with its reason, and nothing changes the selection; an accepted one goes to onChange", async () => {
  const { UploadDropzone } = await import("../src/components/upload-dropzone");
  const refused: string[] = [], changed: File[][] = [];
  // No DOM here: the field is called inside a component so its hooks work, and its own change handler is taken from the tree it returned.
  let tree: unknown;
  const Probe = () => { tree = UploadDropzone({ label: "CV", accept: "application/pdf", typeLabel: "PDF file", value: [], onChange: files => { changed.push(files); }, onReject: message => { refused.push(message); } }); return tree as never; };
  const markup = renderToStaticMarkup(createElement(Probe));
  assert.match(markup, /<p id="[^"]*-error" class="field-error" role="alert" hidden=""><\/p>/, "the field's own message stays empty");
  const input = (tree as { props: { children: { type: string; props: { onChange: (event: unknown) => void } }[] } }).props.children.find(child => child.type === "input");
  const choose = (...files: { name: string; type: string; size: number }[]) => input?.props.onChange({ stopPropagation() {}, target: { files, value: "" } });
  const file = (name: string, type: string, size = 100) => ({ name, type, size });
  choose(file("a.png", "image/png"));
  choose(file("a.pdf", "application/pdf", 0));
  choose(file("a.pdf", "application/pdf", 11 * 1024 * 1024));
  assert.deepEqual(refused, ["Choose a valid PDF file.", "Choose a PDF file that is not empty.", "Choose a file up to 10 MB."], "the actual reason each time");
  assert.equal(changed.length, 0);
  const good = file("a.pdf", "application/pdf");
  choose(good);
  assert.deepEqual(changed, [[good]]);
  assert.equal(refused.length, 3);
});

test("phone validation is shared with the server entry and checks the national number", async () => {
  const { validatePhone, phoneCountries } = await import("../src/phone");
  assert.ok(phoneCountries.length > 200);
  assert.equal(validatePhone("us", "202 555 0147", true), "");
  assert.equal(validatePhone("ph", "917-123-4567", true), "");
  assert.equal(validatePhone("us", "", true), "Enter your WhatsApp number.");
  assert.equal(validatePhone("us", "", false), "");
  assert.match(validatePhone("us", "12345", true), /10-digit/);
  assert.match(validatePhone("us", "abc1234567", true), /digits only/);
  assert.equal(validatePhone("gb", "7911 123456", true), "");
  assert.match(validatePhone("gb", "12", true), /valid number/);
});

test("public layout: brand, main landmark, the theme switch at the top right, no forced light theme and the secure-connection note", async () => {
  const { PublicLayout } = await import("../src/components/public-layout");
  const { ThemeProvider } = await import("../src/components/theme");
  const html = renderToStaticMarkup(createElement(ThemeProvider, { initialPreference: "light" }, createElement(PublicLayout, null, createElement("p", null, "Content"))));
  // The name comes from the visible text (no aria-label), so it matches what sighted users read.
  assert.match(html, /<span>FUTXPERFORM <small>Player Onboarding<\/small><\/span>/, "brand in capitals, small line in Capital Case, with a space so the name reads as two words");
  assert.doesNotMatch(html, /FutXPerform|Player onboarding/);
  assert.match(html, /FUTXPERFORM team/);
  assert.match(html, /<main class="public-main" id="main"><p>Content<\/p><\/main>/);
  assert.match(html, /<\/a><button type="button" aria-pressed="false" data-state="off" class="theme-toggle" aria-label="Dark mode"/, "the switch follows the brand in the header");
  assert.doesNotMatch(html, /dataset\.theme/, "no script forces a theme");
  assert.match(html, /secure connection/);
  const dark = renderToStaticMarkup(createElement(ThemeProvider, { initialPreference: "dark" }, createElement(PublicLayout, null, null)));
  assert.match(dark, /aria-pressed="true"/);
  const bare = renderToStaticMarkup(createElement(PublicLayout, { themeToggle: false }, null));
  assert.doesNotMatch(bare, /theme-toggle/);
});

test("the sign-in layout has no theme switch: brand, photo, card, statement and footer in reading order, the card's title the one h1", async () => {
  const { AuthLayout, AuthCard } = await import("../src/components/auth");
  const { ThemeProvider } = await import("../src/components/theme");
  const media = { sources: [{ type: "image/avif" as const, srcSet: "/h-400.avif 400w, /h-798.avif 798w" }, { type: "image/webp" as const, srcSet: "/h-400.webp 400w, /h-798.webp 798w" }], src: "/h-798.webp", width: 798, height: 813, sizes: "(min-width: 1000px) 58vw, 100vw", alt: "Two football players" };
  const props = { brand: "FUTXPERFORM", brandHref: "/login", media, statement: { title: "Your pathway starts here.", description: "One place." }, features: [{ icon: "video-camera" as const, title: "Match Reels", description: "Edited for scouts" }], footer: "Footer", label: "Sign in" };
  const html = renderToStaticMarkup(createElement(ThemeProvider, { initialPreference: "system" }, createElement(AuthLayout, props, createElement(AuthCard, { title: "Sign in" }, createElement("p", null, "Form")))));
  assert.doesNotMatch(html, /theme-toggle/);
  const order = ["auth-shell__brand", "auth-shell__media", "auth-shell__main", "auth-statement", "auth-shell__footer"].map(name => html.indexOf(`class="${name}"`));
  assert.ok(order.every(index => index > -1) && [...order].sort((x, y) => x - y).join() === order.join(), "brand, photo, card, statement, footer");
  assert.equal(html.match(/<h1[ >]/g)?.length, 1, "one h1");
  assert.match(html, /<main class="auth-shell__main" aria-label="Sign in"><section class="auth-card" aria-labelledby="auth-title"><h1 id="auth-title" class="auth-card__title">Sign in<\/h1>/);
  assert.match(html, /<h2 class="auth-statement__title">Your pathway starts here\.<\/h2>/);
  assert.match(html, /<a class="auth-brand" href="\/login">/);
});

test("theme toggle needs a provider and carries a fixed name with a pressed state", async () => {
  const { ThemeToggle, ThemeProvider } = await import("../src/components/theme");
  assert.throws(() => renderToStaticMarkup(createElement(ThemeToggle)), /requires ThemeProvider/);
  const html = renderToStaticMarkup(createElement(ThemeProvider, { initialPreference: "light" }, createElement(ThemeToggle)));
  assert.match(html, /aria-pressed="false"[^>]*aria-label="Dark mode"/);
  assert.equal([...html.matchAll(/<svg/g)].length, 2, "sun and moon are both rendered; CSS shows the right one");
});

test("wizard without the progress header keeps the numbered stops and tells assistive tech the current step", async () => {
  const { Wizard } = await import("../src/components/wizard-flow");
  const steps = [{ title: "One" }, { title: "Two" }, { title: "Three" }];
  const html = renderToStaticMarkup(createElement(Wizard, { steps, step: 1, completed: 0, showProgressHeader: false, onNavigate: () => undefined, onBack: () => undefined, onContinue: () => undefined }, null));
  assert.doesNotMatch(html, /role="progressbar"/);
  assert.doesNotMatch(html, /class="wizard-meta"/);
  assert.doesNotMatch(html, /Application progress/);
  assert.match(html, /wizard-progress wizard-progress--stops/);
  assert.match(html, /class="sr-only">Step 2 of 3: Two</);
  assert.match(html, /<nav class="wizard-stops" aria-label="Application steps" aria-describedby="[^"]+-status"/);
  assert.match(html, /<button type="button" class="wizard-stop" aria-current="step"><b>2<\/b><span class="step-name">Two<\/span>/);
  assert.equal([...html.matchAll(/class="wizard-stop[" ]/g)].length, 3, "all three stops stay");
  assert.match(html, /<button[^>]*class="wizard-stop"[^>]*disabled=""[^>]*><b>3</, "later stops stay disabled");
});

test("dropdown options can carry an icon that shows left of the label in the list and in the trigger", async () => {
  const { Dropdown } = await import("../src/components/dropdown");
  const options = [{ value: "a", label: "Alpha", icon: createElement("i", { className: "glyph-a" }) }, { value: "b", label: "Beta" }];
  const selected = renderToStaticMarkup(createElement(Dropdown, { options, value: "a", id: "d" }));
  assert.match(selected, /class="fxp-dropdown fxp-dropdown--icons"/);
  assert.match(selected, /<button[^>]*id="d-trigger"[^>]*><span class="fxp-dropdown__icon" aria-hidden="true"><i class="glyph-a"><\/i><\/span><span id="d-summary" class="fxp-dropdown__summary">Alpha<\/span>/, "trigger shows the icon before the label");
  assert.match(selected, /<option value="a" selected="">Alpha<\/option>/, "the native option stays plain text");
  const empty = renderToStaticMarkup(createElement(Dropdown, { options, id: "d" }));
  assert.doesNotMatch(empty, /fxp-dropdown__icon/, "no selection, no icon in the trigger");
  const plain = renderToStaticMarkup(createElement(Dropdown, { options: ["x", "y"], value: "x" }));
  assert.doesNotMatch(plain, /fxp-dropdown--icons|fxp-dropdown__icon/, "dropdowns without icons are unchanged");
});

test("channel logos: brand marks get unique ids per instance, bank is the Phosphor icon, unknown keys render nothing", async () => {
  const { ChannelLogo } = await import("../src/components/channel-logo");
  const html = renderToStaticMarkup(createElement("div", null, createElement(ChannelLogo, { name: "zoho" }), createElement(ChannelLogo, { name: "zoho" })));
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
  assert.ok(ids.length >= 2 && new Set(ids).size === ids.length, "ids in repeated logos do not collide");
  assert.match(renderToStaticMarkup(createElement(ChannelLogo, { name: "bank" })), /channel-logo-bank"><svg/);
  assert.equal(renderToStaticMarkup(createElement(ChannelLogo, { name: "nope" })), "");
  assert.equal(renderToStaticMarkup(createElement(ChannelLogo, { name: "arrow-square-out" })), "");
});

test("payment channel field: logos in the dropdown, a provider button that opens https sites in a new tab and is disabled otherwise", async () => {
  const { PaymentChannelField } = await import("../src/components/payment-channel-field");
  const channels = [{ value: "wise", label: "Wise", icon: "wise", url: "https://wise.com/" }, { value: "bank", label: "Bank transfer", icon: "bank" }, { value: "odd", label: "Odd", url: "javascript:alert(1)" }];
  const render = (value: string, extra = {}) => renderToStaticMarkup(createElement(PaymentChannelField, { channels, value, onChange: () => undefined, required: true, ...extra }));
  const none = render("");
  assert.match(none, /<label for="payment-channel">Payment channel \*<\/label>/);
  assert.match(none, /<button class="btn btn-secondary btn-sm" type="button" aria-disabled="true">/, "nothing chosen: disabled but focusable");
  assert.doesNotMatch(none, /<a /);
  const wise = render("wise");
  assert.match(wise, /<a class="btn btn-secondary btn-sm" href="https:\/\/wise.com\/" target="_blank" rel="noopener noreferrer">/);
  assert.match(wise, /Open payment provider<span class="sr-only">: Wise, opens in a new tab<\/span>/);
  assert.match(wise, /channel-logo-wise/, "the chosen provider's logo is in the trigger");
  assert.match(render("bank"), /aria-disabled="true"/, "no known site: disabled");
  assert.match(render("odd"), /aria-disabled="true"/, "only https links are used");
  const failing = render("", { error: "Choose your payment channel." });
  assert.match(failing, /id="payment-channel-error" class="field-error" role="alert">Choose your payment channel\./);
  assert.match(failing, /aria-invalid="true"/);
});

test("payment link dialog: the optional URL field, the send and resend wording, and the inline error", async () => {
  const { PaymentLinkDialog } = await import("../src/components/modal");
  const render = (extra = {}) => renderToStaticMarkup(createElement(PaymentLinkDialog, { open: true, playerName: "Ada Lovelace", onSend: () => undefined, onClose: () => undefined, ...extra }));
  const first = render();
  assert.match(first, /Send payment link/); assert.match(first, /Ada Lovelace gets a one-time link by email/); assert.match(first, /24 hours/);
  assert.match(first, /Payment link \(optional\)/); assert.match(first, /type="url"/); assert.match(first, /placeholder="https:\/\/"/);
  assert.match(first, /Pay now button/);
  assert.match(first, /<button[^>]*type="submit"[^>]*>Send link<\/button>/);
  const again = render({ resend: true, initialUrl: "https://pay.example.test/x", error: "The email could not be sent." });
  assert.match(again, /Resend payment link/); assert.match(again, /The link sent before stops working/);
  assert.match(again, /value="https:\/\/pay.example.test\/x"/); assert.match(again, /The email could not be sent\./);
  assert.match(again, /Resend link<\/button>/);
});

test("confirmation panel shows the status, reference and next steps", async () => {
  const { ConfirmationPanel } = await import("../src/components/wizard-flow");
  const html = renderToStaticMarkup(createElement(ConfirmationPanel, { title: "Application received", reference: "FXP-1A2B3C4D", description: "Pending." }, createElement("p", null, "Next")));
  assert.match(html, /Pending review/);
  assert.match(html, /id="confirmation-title"[^>]*>Application received</);
  assert.match(html, /FXP-1A2B3C4D/);
  assert.match(html, /<p>Next<\/p>/);
});

test("card header: title first, actions only when given", async () => {
  const { CardHeader } = await import("../src/components/surfaces");
  const bare = renderToStaticMarkup(createElement(CardHeader, { title: "Payments" }));
  assert.match(bare, /<h2 class="section-title">Payments<\/h2>/);
  assert.doesNotMatch(bare, /ds-card-header__actions/);
  const withActions = renderToStaticMarkup(createElement(CardHeader, { title: "Payments" }, createElement("button", null, "Add")));
  assert.match(withActions, /<div class="ds-card-header__actions"><button>Add<\/button><\/div>/);
});

test("form section: a labelled region with heading, description and fields; the actions submit the form", async () => {
  const { FormSection, FormActions } = await import("../src/components/form-section");
  const html = renderToStaticMarkup(createElement(FormSection, { id: "contact", title: "Contact", description: "Who is applying." }, createElement("input", { name: "a" })));
  assert.match(html, /<section class="form-section" id="contact" aria-labelledby="contact-title">/);
  assert.match(html, /<h2 id="contact-title">Contact<\/h2><p>Who is applying\.<\/p>/);
  assert.match(html, /<div class="form-fields"><input name="a"\/><\/div>/);
  const bare = renderToStaticMarkup(createElement(FormSection, { title: "Plain" }, null));
  assert.match(bare, /aria-labelledby="form-section-[^"]+-title"/, "a generated id keeps the region named");
  assert.doesNotMatch(bare, /<p>/);
  const actions = renderToStaticMarkup(createElement(FormActions, { submitLabel: "Submit application", onSaveDraft: () => undefined }));
  assert.match(actions, /<button class="btn btn-clear btn-sm" type="button">Save draft<\/button><button class="btn btn-primary" type="submit">Submit application<\/button>/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(FormActions, {})), /Save draft/, "no Save draft without a handler");
  assert.match(renderToStaticMarkup(createElement(FormActions, {})), /^<div class="form-actions">/, "at the end by default");
  assert.match(renderToStaticMarkup(createElement(FormActions, { align: "start" })), /^<div class="form-actions form-actions--start">/, "align start moves the buttons to the start");
  const busy = renderToStaticMarkup(createElement(FormActions, { busy: true }));
  assert.match(busy, /class="btn btn-primary" aria-disabled="true" aria-busy="true" type="submit"/, "off and busy, with the focus kept (issue #898)");
});

test("CardNotices stacks its notices in one block", async () => {
  const { CardNotices } = await import("../src/components/surfaces");
  const html = renderToStaticMarkup(createElement(CardNotices, null, createElement("p", null, "One"), createElement("p", null, "Two")));
  assert.equal(html, '<div class="ds-card-notices"><p>One</p><p>Two</p></div>');
});

test("dropdown options: only the selected one shows the check mark, and it follows the value", async () => {
  // Dropdown renders its options only while open (state), so the open list is rendered through DropdownOptions, which Dropdown uses.
  const { DropdownOptions } = await import("../src/components/dropdown");
  const items = [{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }, { value: "c", label: "Gamma" }];
  const list = (current: string) => renderToStaticMarkup(createElement(DropdownOptions, { id: "d", items, current, index: -1, iconSlot: () => null, onChoose: () => undefined }));
  const rows = (html: string) => html.split('<div ').slice(1);
  const checked = (html: string) => rows(html).map(row => /<svg/.test(row) && /fxp-dropdown__check/.test(row));
  const first = list("a");
  assert.deepEqual(checked(first), [true, false, false]);
  assert.match(rows(first)[0], /aria-selected="true"[^>]*>.*<span class="fxp-dropdown__label">Alpha<\/span><svg[^>]*aria-hidden="true"/, "the check is after the label and hidden from assistive technology");
  assert.deepEqual(checked(list("c")), [false, false, true], "a changed value moves the check");
  assert.deepEqual(checked(list("")), [false, false, false], "no value, no check");
});

/* Plan 0089: a card with `onOpen` opens its own view. There is no DOM in these tests, so the rule that tells a click from a drag is the pure `opensCard`, and the markup is checked as rendered. */
const fakeTarget = (...matches: string[]) => ({ closest: (query: string) => (query.split(",").some(part => matches.includes(part.trim())) ? {} : null) }) as unknown as Element;
function withFakeElement(run: () => void) {
  const saved = (globalThis as { Element?: unknown }).Element;
  Object.assign(globalThis, { Element: Object });
  try { run(); } finally { Object.assign(globalThis, { Element: saved }); }
}

test("a click opens the card: on its empty area, on its title button, and from the keyboard (Enter and Space arrive as a click with no travel)", () => withFakeElement(() => {
  assert.equal(opensCard(fakeTarget("nothing"), 0, false), true, "the card's empty area");
  assert.equal(opensCard(fakeTarget("[data-kanban-open]"), 0, false), true, "the title button is not in the list of other controls");
  assert.equal(opensCard(fakeTarget("nothing"), DRAG_DISTANCE - 1, false), true, "a small wobble is still a click");
  assert.equal(opensCard(null, 0, false), true);
}));

test("a drag does not open the card: a press that travels as far as a drag, or a card that was lifted since the press", () => withFakeElement(() => {
  assert.equal(DRAG_DISTANCE, 6, "one rule for both: the sensor starts a drag at the same distance");
  assert.equal(opensCard(fakeTarget("nothing"), DRAG_DISTANCE, false), false);
  assert.equal(opensCard(fakeTarget("nothing"), 40, false), false);
  assert.equal(opensCard(fakeTarget("nothing"), 0, true), false, "the click that ends a drag is swallowed");
  assert.equal(opensCard(fakeTarget("[data-kanban-open]"), 0, true), false, "also when the drag started on the title");
}));

/* Plan 0089 fix round 1: the "was dragged" mark ends with the drag. These walk the card's events in order, as `TaskCard` does: pointerdown sets NOT_DRAGGED, a lift sets liftCard(), the drop stamps the time, a click asks endsDrag and then opensCard. */
const clickOpens = (mark: Parameters<typeof endsDrag>[0], detail: number, at: number) => opensCard(fakeTarget("[data-kanban-open]"), 0, endsDrag(mark, detail, at));

test("after a mouse drag whose click the drag engine swallowed, the first Enter, Space or screen-reader click on the name opens the card", () => withFakeElement(() => {
  let mark = NOT_DRAGGED;           // pointerdown on the card
  mark = liftCard();                // the drag starts
  assert.equal(clickOpens(mark, 1, 900), false, "while the card is held, a pointer click never opens");
  mark = dropCard(mark, 1000);      // dropped, refused or cancelled: the card is no longer lifted; no click reaches the card
  assert.equal(clickOpens(mark, 0, 1001), true, "a click with no pointer (detail 0) is never the drag's own, even right after the drop");
  assert.equal(clickOpens(mark, 0, 60_000), true, "and the mark is not left waiting for a click");
}));

test("after a move with the keyboard handle (no pointer event and no click at all), the first Enter on the name opens the card", () => withFakeElement(() => {
  let mark = liftCard();            // picked up with Space on the handle: lifted with no pointerdown before it
  mark = dropCard(mark, 2000);      // dropped with Space, or cancelled with Escape
  assert.equal(clickOpens(mark, 0, 2400), true);
  mark = dropCard(liftCard(), 3000);  // a second move in a row
  assert.equal(clickOpens(mark, 0, 3001), true);
}));

test("the pointer click a drag ends with is still swallowed when it gets through, and a later pointer click is a new one", () => withFakeElement(() => {
  const mark = dropCard(liftCard(), 1000);
  assert.equal(clickOpens(mark, 1, 1000), false, "the release over the same card, also after a press that went out past the threshold and back");
  assert.equal(clickOpens(mark, 1, 990), false, "the click's time is the release, which can be before the drop was noted");
  assert.equal(clickOpens(mark, 1, 1000 + DRAG_CLICK_WINDOW - 1), false);
  assert.equal(clickOpens(mark, 1, 1000 + DRAG_CLICK_WINDOW), true, "a pointer click with no press on the card (some assistive technology) is not held back for ever");
  assert.equal(clickOpens(NOT_DRAGGED, 1, 1001), true, "a mouse click after a drag opens at once: its pointerdown starts a new mark");
  assert.deepEqual(dropCard(NOT_DRAGGED, 5), NOT_DRAGGED, "no drag, nothing to stamp");
  assert.deepEqual(dropCard(mark, 5000), mark, "the drop time is stamped once");
}));

test("pressing the handle, a link or a field does not open the card; a drag may start on the title button", () => withFakeElement(() => {
  for (const control of ["button:not([data-kanban-open])", "a[href]", "input", "textarea", "[role='combobox']", "[data-kanban-no-drag]"]) assert.equal(opensCard(fakeTarget(control), 0, false), false, control);
  assert.equal(canStartDrag(fakeTarget("[data-kanban-open]")), true, "the title drags like the rest of the card");
  assert.equal(canStartDrag(fakeTarget("button:not([data-kanban-handle]):not([data-kanban-open])")), false, "any other button does not");
}));

test("a card with onOpen: its title is a button that says it opens a dialog, the handle stays, and onOpen wins over href", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { label: "Videos", onMove: () => undefined, columns: [{ id: "a", title: "Review", tone: 1, cards: [{ id: "x", title: "Sam", href: "/players/1", onOpen: () => undefined }] }] }));
  assert.match(html, /<h3 id="task-x"><button type="button" class="ds-task__open" data-kanban-open="" aria-haspopup="dialog">Sam<\/button><\/h3>/);
  assert.match(html, /<article class="ds-task"[^>]*data-opens=""/);
  assert.ok(!html.includes("<a href"), "the link moves into the view that opens");
  assert.equal(html.split("<button").length - 1, 2, "the handle and the title, nothing else");
  assert.ok(html.includes('aria-label="Move Sam"'));
});

test("a card without onOpen is unchanged: no button besides the handle, no open mark", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { label: "Tasks", columns, onMove: () => undefined }));
  assert.ok(!html.includes("data-kanban-open") && !html.includes("data-opens") && !html.includes("ds-task__open"));
  assert.equal(html.split("<button").length - 1, 3, "one handle per card");
  assert.ok(html.includes('<h3 id="task-a">Alpha</h3>'));
});

test("a card with noPeople has no person and no Unassigned line (plan 0091: a player's own card)", () => {
  const html = renderToStaticMarkup(createElement(KanbanBoard, { label: "Your video", columns: [{ id: "a", title: "Review", tone: 1, cards: [{ id: "x", title: "Mine", noPeople: true, onOpen: () => undefined }, { id: "y", title: "Theirs" }] }] }));
  assert.equal(html.split("Unassigned").length - 1, 1, "only the card without noPeople says Unassigned");
  assert.ok(!html.includes("ds-task__handle"), "read only: no handle");
});

// Plan 0089 follow-up: fixed height, column scroll, board pan.
/** A press target that sits inside the first of `inside` its `closest` is asked about, as the DOM would answer. */
const pressOn = (...inside: string[]) => ({ closest: (query: string) => (query.split(",").some(part => inside.includes(part.trim())) ? {} : null) });

test("a pan starts from empty board space with the main button of a mouse or a pen, and never from touch", () => {
  const space = pressOn();
  assert.equal(startsPan({ pointerType: "mouse", button: 0, target: space as unknown as EventTarget }), true);
  assert.equal(startsPan({ pointerType: "pen", button: 0, target: space as unknown as EventTarget }), true);
  assert.equal(startsPan({ pointerType: "touch", button: 0, target: space as unknown as EventTarget }), false, "touch keeps the browser's own scroll");
  assert.equal(startsPan({ pointerType: "", button: 0, target: space as unknown as EventTarget }), false);
  for (const button of [1, 2, 3]) assert.equal(startsPan({ pointerType: "mouse", button, target: space as unknown as EventTarget }), false, `button ${button}`);
  assert.equal(startsPan({ pointerType: "mouse", button: 0, target: null }), true, "a press with no element is on the board itself");
});

test("a pan never starts from a card, a handle, a button, a link, a form control or a scrollbar", () => {
  for (const selector of ["[data-card-id]", "[data-kanban-handle]", "button", "a[href]", "input", "textarea", "select", "label", "[role='button']", "[role='combobox']", "[contenteditable='true']", "[data-kanban-no-drag]"])
    assert.equal(startsPan({ pointerType: "mouse", button: 0, target: pressOn(selector) as unknown as EventTarget }), false, selector);
  // The card's own open button is a button inside a card: the card drags or opens, the board does not pan.
  assert.equal(startsPan({ pointerType: "mouse", button: 0, target: pressOn("button", "[data-card-id]") as unknown as EventTarget }), false);
  assert.equal(startsPan({ pointerType: "mouse", button: 0, target: pressOn() as unknown as EventTarget, onScrollbar: true }), false);
  assert.equal(startsPan({ pointerType: "mouse", button: 0, target: pressOn("section", "h2") as unknown as EventTarget }), true, "a column's background and head text pan");
});

test("pressOnScrollbar: a press outside the scroller's client box is on its scrollbar or border", () => {
  const box = { left: 10, top: 20, width: 300, height: 200 };
  assert.equal(pressOnScrollbar({ x: 10, y: 20 }, box), false);
  assert.equal(pressOnScrollbar({ x: 309, y: 219 }, box), false);
  assert.equal(pressOnScrollbar({ x: 150, y: 220 }, box), true, "the sideways scrollbar under the board");
  assert.equal(pressOnScrollbar({ x: 310, y: 100 }, box), true, "a column's own scrollbar");
  assert.equal(pressOnScrollbar({ x: 9, y: 100 }, box), true);
  assert.equal(pressOnScrollbar({ x: 150, y: 19 }, box), true);
});

test("panScroll follows the pointer one to one: dragging left scrolls right", () => {
  assert.equal(panScroll(100, 400, 400), 100);
  assert.equal(panScroll(100, 400, 340), 160);
  assert.equal(panScroll(100, 400, 450), 50);
});

test("KanbanBoard: fill and pannable are opt-in classes, and only a filled board marks its card lists as scrollers", () => {
  const plain = renderToStaticMarkup(createElement(KanbanBoard, { label: "Board", columns }));
  assert.ok(plain.startsWith('<div class="ds-kanban"><div class="ds-kanban__board" role="region" aria-label="Board" tabindex="0">'), "a board without the props is unchanged");
  assert.ok(!plain.includes("data-kanban-scroll") && !plain.includes("ds-kanban--"));
  const fill = renderToStaticMarkup(createElement(KanbanBoard, { label: "Board", columns, fill: true }));
  assert.ok(fill.startsWith('<div class="ds-kanban ds-kanban--fill"><div class="ds-kanban__board" role="region" aria-label="Board" tabindex="0">'));
  assert.equal(fill.split('<ul class="ds-kanban__cards" data-kanban-scroll="">').length - 1, columns.length, "every column's list scrolls");
  assert.match(fill, /<header class="ds-kanban__head">.*?<\/header><ul class="ds-kanban__cards" data-kanban-scroll="">/, "the head is outside the list that scrolls");
  const pannable = renderToStaticMarkup(createElement(KanbanBoard, { label: "Board", columns, pannable: true }));
  assert.ok(pannable.startsWith('<div class="ds-kanban ds-kanban--pannable">') && !pannable.includes("data-kanban-scroll"));
  const both = renderToStaticMarkup(createElement(KanbanBoard, { label: "Board", columns, fill: true, pannable: true, toolbar: createElement("p", null, "Tools") }));
  assert.ok(both.startsWith('<div class="ds-kanban ds-kanban--fill ds-kanban--pannable"><p>Tools</p><div class="ds-kanban__board"'));
});

test("styles: a filled board has a fixed height with columns that scroll, the shell hands it the height, and panning turns snap off", () => {
  const widgets = readFileSync(new URL("../src/styles/widgets.css", import.meta.url), "utf8"), app = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  assert.ok(widgets.includes(".ds-kanban--fill>.ds-kanban__board{flex:1 1 0;min-height:0;grid-template-rows:minmax(0,1fr);overflow-y:hidden}"));
  assert.ok(widgets.includes(".ds-kanban--fill .ds-kanban__column{grid-template-rows:auto minmax(0,1fr);min-height:0}"));
  assert.match(widgets, /\.ds-kanban--fill \.ds-kanban__cards\{[^}]*overflow-y:auto;overscroll-behavior-y:contain;[^}]*scrollbar-width:thin/);
  assert.ok(widgets.includes(".ds-kanban--pannable .ds-kanban__board{cursor:grab}"));
  assert.ok(widgets.includes(".ds-kanban--pannable .ds-kanban__board[data-panning]{scroll-snap-type:none;-webkit-user-select:none;user-select:none}"));
  assert.ok(widgets.includes("@media(hover:hover) and (pointer:fine){.ds-kanban--pannable .ds-kanban__board{scroll-snap-type:none}}"), "with a mouse the board stays where the pan left it");
  assert.ok(app.includes(".app-shell:not(.app-shell--contained):has(.ds-kanban--fill){height:100svh;height:100dvh;min-height:0}"), "the viewport height, with no header height written down");
  assert.ok(app.includes(".app-shell:has(.ds-kanban--fill) .app-content>:has(>.ds-kanban--fill){display:flex;flex-direction:column;flex:1 1 0;min-height:0}"));
});

test("Navbar: breadcrumbs only, no page title; the current page is the last crumb; the Dashboard keeps its one crumb", async () => {
  const { Navbar } = await import("../src/components/navbar");
  const players = renderToStaticMarkup(createElement(Navbar, { breadcrumbs: [{ label: "Dashboard", href: "/" }, { label: "Players", href: "/players" }, { label: "James T." }] }));
  assert.ok(!players.includes("navbar__title"), "no bold page title before the breadcrumbs");
  assert.match(players, /^<div class="navbar"><div class="navbar__start"><nav class="navbar__crumbs" aria-label="Breadcrumb"><ol><li><a href="\/">Dashboard<\/a><\/li><li><a href="\/players">Players<\/a><\/li><li><span aria-current="page">James T\.<\/span><\/li><\/ol><\/nav><\/div>/);
  assert.equal(renderToStaticMarkup(createElement(Navbar, { breadcrumbs: [{ label: "Dashboard" }] })),
    '<div class="navbar"><div class="navbar__start"><nav class="navbar__crumbs" aria-label="Breadcrumb"><ol><li><span aria-current="page">Dashboard</span></li></ol></nav></div><div class="navbar__end"></div></div>', "the Dashboard shows its single crumb");
  const dashboard = readFileSync(new URL("../src/styles/staff-dashboard.css", import.meta.url), "utf8"), app = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  assert.ok(!dashboard.includes(".navbar__title") && !app.includes(".navbar__title"), "no title styles are left");
  assert.ok(app.includes(".navbar__crumbs{min-width:0}"), "the trail may shrink inside the bar");
  assert.ok(app.includes(".navbar__crumbs li:not(:last-child){flex-shrink:1000000;min-width:3em}"), "earlier crumbs shrink first");
  assert.ok(app.includes(".navbar__crumbs a{min-width:0;overflow:hidden;text-overflow:ellipsis}"), "earlier crumbs end in an ellipsis");
  assert.ok(!app.includes(".navbar__crumbs li:not(:last-child){display:none}"), "phones keep the whole trail");
});
