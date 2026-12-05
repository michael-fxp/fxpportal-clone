import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FixedPriceModal, PriceBookEditor, PriceRowModal } from "../src/components/price-book-editor";
import { blankFixedDraft, blankRowDraft, closerOptionDescription, filterPriceRows, fixedDraftOf, paginateItems, planCloserAssignments, rowDraftOf, saveFixedPriceFlow, savePriceRowFlow, switchCurrencyModeFlow } from "../src/lib/price-book-ui";
import type { PriceBookPoster } from "../src/lib/price-book-ui";
import { priceBookRoute, readPriceBook } from "../src/server/price-book";
import type { PriceBook } from "../src/server/price-book";
import { openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

const ORIGIN = "https://portal.test";
const ADMIN = { id: "lore", role: "admin", status: "active" };

const sampleBook: PriceBook = {
  lists: [
    { id: "pl-main", name: "Main" },
    { id: "pl-kaz", name: "Kaz" },
  ],
  rows: [
    { id: "pr-main-one", listId: "pl-main", listName: "Main", program: "one_window", fullMinor: 160000, firstMinor: 100000, secondMinor: 70000, archived: false },
    { id: "pr-main-two", listId: "pl-main", listName: "Main", program: "two_window", fullMinor: 250000, firstMinor: 160000, secondMinor: 100000, archived: false },
    { id: "pr-kaz-one", listId: "pl-kaz", listName: "Kaz", program: "one_window", fullMinor: 139900, firstMinor: 69900, secondMinor: 80000, archived: false },
    { id: "pr-kaz-old", listId: "pl-kaz", listName: "Kaz", program: "two_window", fullMinor: 199900, firstMinor: 109900, secondMinor: 99900, archived: true },
  ],
  closers: [
    { id: "u-declan", name: "Declan", email: "declan@example.test", listId: "pl-main" },
    { id: "u-kaz", name: "Kaz", email: "kaz@example.test", listId: "pl-kaz" },
    { id: "u-alex", name: "Alex", email: "alex@example.test", listId: null },
  ],
  currencies: [
    { currency: "GBP", mode: "live", updatedAt: "", updatedBy: null },
    { currency: "USD", mode: "fixed", updatedAt: "2026-11-19T10:00:00.000Z", updatedBy: "Lore" },
  ],
  fixed: [
    { rowId: "pr-main-one", currency: "USD", fullMinor: 180000, firstMinor: 110000, secondMinor: 80000, updatedAt: "2026-11-19T10:00:00.000Z", updatedBy: "Lore" },
  ],
};

test("PriceBookEditor renders visible DashboardHeader, numbered collapsible sections, chips, bordered tables, compact pagination and no fake checkboxes", () => {
  const html = renderToStaticMarkup(createElement(PriceBookEditor, { initial: sampleBook }));
  assert.match(html, /<header class="dash-header">[^]*<h1>Price Book<\/h1>[^]*EUR price lists, closers, and currency rules\.[^]*Collapse all<\/button>/);
  // Numbered collapsible sections 1 and 2, open by default.
  assert.match(html, /id="price-lists"[^>]*data-open="true"[^]*<span class="form-section__number" aria-hidden="true">1<\/span>[^]*>Price Lists<\/button>[^]*ds-tone-chip--success ds-tone-chip--mono">3 active<\/span>/);
  assert.match(html, /id="currency-pricing"[^>]*data-open="true"[^]*<span class="form-section__number" aria-hidden="true">2<\/span>[^]*>Currency &amp; Fixed Pricing<\/button>[^]*ds-tone-chip--neutral ds-tone-chip--mono">2 currencies<\/span>/);
  // Toolbar controls: search, program segmented filter, New row primary button, Add fixed price secondary button.
  assert.match(html, /placeholder="Search list or program"/);
  assert.match(html, /aria-label="Filter by program"[^>]*>[^]*>All<[^]*>One Window<[^]*>Two Window</);
  assert.match(html, /btn-primary[^>]*>[^]*New row<\/button>/);
  assert.match(html, /btn-secondary[^>]*>[^]*Add fixed price<\/button>/);
  // Table cells: closer sub-line, neutral One Window & gold Two Window chips, tabular EUR amounts, Active & Archived chips, Edit button, no fake selection checkboxes.
  assert.match(html, /Closers: Declan/);
  assert.match(html, /ds-tone-chip--neutral">One Window<\/span>/);
  assert.match(html, /ds-tone-chip--gold">Two Window<\/span>/);
  assert.match(html, /€1,600/);
  assert.match(html, /ds-tone-chip--success">Active<\/span>/);
  assert.match(html, /ds-tone-chip--neutral">Archived<\/span>/);
  assert.match(html, /aria-label="Edit Main One Window"/);
  assert.doesNotMatch(html, /type="checkbox"/, "no fake bulk selection checkboxes in the Price Lists table");
  assert.doesNotMatch(html, /Rename list/, "omitted when API has no rename endpoint");
  // Compact pagination footer.
  assert.match(html, /ds-table-footer--compact/);
  assert.match(html, /Showing 1–4 of 4 rows/);
  // Currency & fixed prices section.
  assert.match(html, /aria-label="GBP pricing"/);
  assert.match(html, /Default/);
  assert.match(html, /Lore, 19 Nov 2026/);
  assert.match(html, /USD 1,800/);
  assert.match(html, /2 currencies<\/span> · 1 fixed price configured \(1 in fixed mode\)\./);
});

test("PriceBookEditor with canManage=false hides all edit controls and disables currency toggles", () => {
  const html = renderToStaticMarkup(createElement(PriceBookEditor, { initial: sampleBook, canManage: false }));
  assert.doesNotMatch(html, /New row/);
  assert.doesNotMatch(html, /Add fixed price/);
  assert.doesNotMatch(html, /aria-label="Edit /);
  assert.match(html, /aria-label="GBP pricing"[^>]*><button[^>]*disabled=""/);
  // Empty fixed-price summary wording.
  const emptyFixed = renderToStaticMarkup(createElement(PriceBookEditor, { initial: { ...sampleBook, fixed: [], currencies: [{ currency: "GBP", mode: "live", updatedAt: "", updatedBy: null }] }, canManage: false }));
  assert.match(emptyFixed, /1 currency<\/span> · No fixed prices yet\. Required before switching to Fixed\./);
});

test("PriceRowModal renders 2-column grid, closers card grid with move indicators, and error notice below action buttons", () => {
  const html = renderToStaticMarkup(createElement(PriceRowModal, {
    open: true,
    draft: rowDraftOf(sampleBook.rows[0]),
    lists: sampleBook.lists,
    closers: sampleBook.closers,
    selectedClosers: ["u-declan", "u-kaz"],
    busy: false,
    error: "GBP uses fixed prices.",
    onDraftChange: () => undefined,
    onListNameChange: () => undefined,
    onToggleCloser: () => undefined,
    onSubmit: () => undefined,
    onClose: () => undefined,
  }));
  assert.match(html, /Edit row — Main/);
  assert.match(html, /class="price-book-modal__grid"/);
  assert.match(html, /<datalist id="price-list-names">/);
  assert.match(html, /fxp-checkbox-group fxp-checkbox-group--cols-3 fxp-checkbox-group--cards/);
  assert.match(html, /Assigned closers/);
  assert.match(html, /One list per closer/);
  assert.match(html, /On this list/);
  assert.match(html, /Moves from Kaz/);
  assert.match(html, /No list/);
  const footerAt = html.indexOf("Save row");
  const errorAt = html.indexOf("GBP uses fixed prices.");
  assert.ok(footerAt > 0 && errorAt > footerAt, "error notice sits below the modal action buttons");
});

test("FixedPriceModal renders 2-column grid, disables row/currency when editing, and places error notice below action buttons", () => {
  const html = renderToStaticMarkup(createElement(FixedPriceModal, {
    open: true,
    draft: fixedDraftOf(sampleBook.fixed[0]),
    rows: sampleBook.rows,
    busy: false,
    error: "Enter the full price in the currency.",
    onDraftChange: () => undefined,
    onSubmit: () => undefined,
    onClose: () => undefined,
  }));
  assert.match(html, /Edit fixed price/);
  assert.match(html, /EUR price: €1,600 in full, or €1,000 \+ €700/);
  const footerAt = html.indexOf("Save fixed price");
  const errorAt = html.indexOf("Enter the full price in the currency.");
  assert.ok(footerAt > 0 && errorAt > footerAt, "error notice sits below the modal action buttons");
});

test("search, program filter, pagination and closer-option metadata helpers behave cleanly", () => {
  assert.deepEqual(filterPriceRows(sampleBook.rows, sampleBook.closers, { query: "", program: "all" }).map(r => r.id), ["pr-main-one", "pr-main-two", "pr-kaz-one", "pr-kaz-old"]);
  assert.deepEqual(filterPriceRows(sampleBook.rows, sampleBook.closers, { query: "", program: "two_window" }).map(r => r.id), ["pr-main-two", "pr-kaz-old"]);
  assert.deepEqual(filterPriceRows(sampleBook.rows, sampleBook.closers, { query: "declan", program: "all" }).map(r => r.id), ["pr-main-one", "pr-main-two"]);
  assert.deepEqual(filterPriceRows(sampleBook.rows, sampleBook.closers, { query: "archived", program: "all" }).map(r => r.id), ["pr-kaz-old"]);
  const page2 = paginateItems(sampleBook.rows, 2, 2);
  assert.deepEqual({ page: page2.page, pages: page2.pages, total: page2.total, ids: page2.items.map(r => r.id) }, { page: 2, pages: 2, total: 4, ids: ["pr-kaz-one", "pr-kaz-old"] });
  assert.equal(paginateItems(sampleBook.rows, 99, 2).page, 2, "clamps overflow page");
  assert.equal(closerOptionDescription(sampleBook.closers[1], sampleBook.lists, "pl-main", false), "On Kaz");
  assert.equal(closerOptionDescription(sampleBook.closers[1], sampleBook.lists, "pl-main", true), "Moves from Kaz");
  assert.equal(closerOptionDescription(sampleBook.closers[0], sampleBook.lists, "pl-main", false), "Removed on save");
  assert.equal(closerOptionDescription(sampleBook.closers[2], sampleBook.lists, "pl-main", true), "Assigned on save");
  assert.deepEqual(planCloserAssignments(sampleBook.closers, "pl-main", ["u-kaz", "u-alex"]), [
    { accountId: "u-declan", listId: null },
    { accountId: "u-kaz", listId: "pl-main" },
    { accountId: "u-alex", listId: "pl-main" },
  ]);
});

test("modal flows end-to-end against /api/price-book: create, edit, closer move/unassign, fixed price and currency switch rule", async () => {
  const { proxy, database } = await openPortalDb();
  const quiet = async <T>(work: () => Promise<T>) => {
    const log = console.log, err = console.error;
    console.log = () => undefined; console.error = () => undefined;
    try { return await work(); } finally { console.log = log; console.error = err; }
  };
  try {
    await database.batch([
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('lore','Lore','lore@example.test','admin','active',1)"),
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-declan','Declan','declan@example.test','closer','active',1)"),
      database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-kaz','Kaz','kaz@example.test','closer','active',1)"),
      database.prepare("INSERT INTO price_list_closers(account_id, list_id, assigned_at) VALUES ('closer-kaz', 'pl-kaz', '2026-11-01')"),
    ]);
    const post: PriceBookPoster = async body => {
      const req = new Request(`${ORIGIN}/api/price-book`, {
        method: "POST",
        headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const res = await quiet(() => priceBookRoute(req, { database, now: () => Date.parse("2026-11-20T12:00:00Z") }, ADMIN));
      const data = await res.json() as { book?: PriceBook; error?: string };
      return res.ok && data.book ? { ok: true, book: data.book } : { ok: false, error: data.error ?? "Failed." };
    };

    // 1. Create a new row on a new list and move Kaz from Kaz -> Summer Promo in one modal save.
    const initial = await readPriceBook(database);
    const created = await savePriceRowFlow(post, {
      ...blankRowDraft(), listName: "Summer Promo", program: "one_window", full: "1450", first: "750", second: "750", status: "active",
    }, ["closer-kaz", "closer-declan"], true, new Set(initial.rows.map(r => r.id)));
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const promoList = created.book.lists.find(l => l.name === "Summer Promo");
    assert.ok(promoList, "new price list created");
    assert.equal(created.book.closers.find(c => c.id === "closer-kaz")?.listId, promoList.id, "Kaz moved from Kaz list");
    assert.equal(created.book.closers.find(c => c.id === "closer-declan")?.listId, promoList.id, "Declan assigned");

    // 2. Edit the row and unassign Declan while keeping Kaz.
    const promoRow = created.book.rows.find(r => r.listId === promoList.id)!;
    const edited = await savePriceRowFlow(post, {
      ...rowDraftOf(promoRow), full: "1500", status: "active",
    }, ["closer-kaz"], true);
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    assert.equal(edited.book.rows.find(r => r.id === promoRow.id)?.fullMinor, 150000);
    assert.equal(edited.book.closers.find(c => c.id === "closer-declan")?.listId, null, "Declan unassigned");
    assert.equal(edited.book.closers.find(c => c.id === "closer-kaz")?.listId, promoList.id, "Kaz stayed");

    // 3. Currency switch rule: switching GBP to fixed fails until every active row has a fixed GBP price.
    const blocked = await switchCurrencyModeFlow(post, "GBP", "fixed");
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.match(blocked.error, /Add a fixed GBP price to every active row first/);

    // 4. Add fixed GBP prices for every active row via FixedPriceModal flow, then edit one and switch GBP to fixed.
    for (const row of edited.book.rows.filter(r => !r.archived)) {
      const addedFixed = await saveFixedPriceFlow(post, { ...blankFixedDraft(), rowId: row.id, currency: "GBP", full: "1300", first: "700", second: "700" });
      assert.equal(addedFixed.ok, true);
    }
    const updatedFixed = await saveFixedPriceFlow(post, { rowId: promoRow.id, currency: "GBP", full: "1250", first: "650", second: "650", editing: true });
    assert.equal(updatedFixed.ok, true);
    if (updatedFixed.ok) assert.equal(updatedFixed.book.fixed.find(f => f.rowId === promoRow.id && f.currency === "GBP")?.fullMinor, 125000);

    const switched = await switchCurrencyModeFlow(post, "GBP", "fixed");
    assert.equal(switched.ok, true);
    if (switched.ok) assert.equal(switched.book.currencies.find(c => c.currency === "GBP")?.mode, "fixed");

    // 5. Partial failure: row saves, then assign fails -> returns saved book and savedRowId for retry.
    const beforePartial = await readPriceBook(database);
    let call = 0;
    const flakyPost: PriceBookPoster = async body => {
      call++;
      if (call === 2) return { ok: false, error: "Temporary closer error." };
      return post(body);
    };
    const partial = await savePriceRowFlow(flakyPost, {
      ...blankRowDraft(), listName: "Winter", program: "two_window", full: "2400", first: "1400", second: "1100", status: "archived",
    }, ["closer-declan"], true, new Set(beforePartial.rows.map(r => r.id)));
    assert.equal(partial.ok, false);
    if (!partial.ok) {
      assert.match(partial.error, /Row saved, but closer assignment failed: Temporary closer error\./);
      assert.ok(partial.book && partial.savedRowId, "returns latest book and newly created row id");
    }
  } finally {
    await proxy.dispose();
  }
});
