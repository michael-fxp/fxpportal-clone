// Plans 0079 and 0080: ReceiptSlip as markup and its styles as plain CSS (no browser here).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DetailColumns } from "../src/components/detail-columns";
import { ReceiptSlip, type ReceiptSlipProps } from "../src/components/receipt-slip";

const slip = (patch: Partial<ReceiptSlipProps> = {}) => renderToStaticMarkup(createElement(ReceiptSlip, { title: "Payment history", lines: [], ...patch }));
const line = { id: "1", date: "Oct 19, 2026", entry: "Payment" };

test("it is a real table with hidden headers, a named heading and stated roles, so screen readers and role queries keep working", () => {
  const html = slip({ lines: [line] });
  assert.match(html, /<h3 class="receipt-slip__title" id="([^"]+)">Payment history<\/h3><table[^>]*role="table"[^>]*aria-labelledby="\1"/);
  assert.match(html, /<thead class="sr-only" role="rowgroup"><tr role="row">/);
  for (const header of ["Date", "Entry", "Amount", "Status", "Action"]) assert.match(html, new RegExp(`<th role="columnheader" scope="col">${header}</th>`));
  assert.match(html, /<tr class="receipt-slip__line" role="row">/);
  assert.match(html, /role="cell"/);
});

test("issue #656: `titleHidden` keeps the title as the table's name for screen readers and leaves it off the screen, when a row around the slip already says it", () => {
  const html = slip({ lines: [line], titleHidden: true });
  assert.match(html, /<h3 class="receipt-slip__title sr-only" id="([^"]+)">Payment history<\/h3><table[^>]*aria-labelledby="\1"/);
  assert.doesNotMatch(slip({ lines: [line] }), /sr-only" id=/, "shown by default");
});

test("a credit shows a plus and a debit a minus as text, a void amount is struck through with no sign, and a plain amount has no sign", () => {
  const html = (amountTone?: "credit" | "debit" | "void", amount = "USD 500") => slip({ lines: [{ ...line, amount, amountTone }] });
  assert.match(html("credit"), /receipt-slip__value--credit">\+ USD 500</);
  assert.match(html("debit"), /receipt-slip__value--debit">− USD 500</);
  assert.match(html("void"), /<s class="receipt-slip__value receipt-slip__value--void">USD 500<\/s>/);
  assert.match(html("void"), /receipt-slip__name--void/);
  assert.match(html(undefined, "USD 1,200 to USD 1,000"), /class="receipt-slip__value">USD 1,200 to USD 1,000</);
});

test("a line with no amount has no value, a note and a hint are their own lines, and an action marks the row", () => {
  const plain = slip({ lines: [line] });
  assert.doesNotMatch(plain, /receipt-slip__value/);
  assert.doesNotMatch(plain, /receipt-slip__note/);
  const full = slip({ lines: [{ ...line, note: "Bank transfer", hint: "Add it", status: "Provisional", action: createElement("button", null, "Verify") }] });
  assert.match(full, /Payment<\/span><span class="receipt-slip__note">Bank transfer<\/span><span class="receipt-slip__note">Add it<\/span>/);
  assert.match(full, /receipt-slip__line--action/);
  assert.match(full, /<button>Verify<\/button>/);
});

test("the empty text and the closing figure with its row header", () => {
  assert.match(slip({ emptyText: "No payments recorded yet." }), /No payments recorded yet\./);
  assert.doesNotMatch(slip(), /<tfoot/);
  const html = slip({ total: { label: "Remaining balance", value: "USD 700", note: "USD 500 once reported payments are verified" } });
  assert.match(html, /<tfoot role="rowgroup"><tr class="receipt-slip__total" role="row"><th role="rowheader" scope="row">Remaining balance<\/th><td role="cell" colSpan="4"/i);
  assert.match(html, /<strong>USD 700<\/strong><span class="receipt-slip__note">USD 500 once reported payments are verified/);
});

test("it is a plain Card, with no seal and no paper wrappers", () => {
  const html = slip({ lines: [line] });
  assert.match(html, /^<section class="form-card receipt-slip"><h3 class="receipt-slip__title"/);
  assert.doesNotMatch(html, /seal|__sheet|__paper/);
});

test("the styles use theme tokens only, go flat inside another card, and fit a narrow slip, with none of the paper look", () => {
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles/review.css"), "utf8");
  const part = css.slice(css.indexOf("/* ReceiptSlip"), css.indexOf("/* DetailColumns"));
  for (const token of ["--success", "--error", "--muted", "--ink", "--line"]) assert.ok(part.includes(`var(${token})`), token);
  assert.match(part, /\.form-card \.receipt-slip\.form-card\{padding:0;border:0;border-radius:0;background:transparent;box-shadow:none\}/);
  assert.match(part, /@container \(max-width:479px\)/);
  assert.match(part, /border-top:var\(--ds-rule\)/);
  assert.doesNotMatch(part, /mask|drop-shadow|--receipt-|max-width:620px|__seal|__sheet|__paper/);
  assert.deepEqual([...part.matchAll(/#[0-9a-fA-F]{3,8}\b/g)], [], "no fixed colours");
});

test("details are a statement: a row header and a value on each line, with their own hidden headers and a total spanning the one value column", () => {
  const html = slip({ details: [{ label: "Program", value: "Single Window" }, { label: "Total program price", value: "USD 1,200", figure: true }], total: { label: "Remaining balance", value: "USD 700" } });
  for (const header of ["Item", "Value"]) assert.match(html, new RegExp(`<th role="columnheader" scope="col">${header}</th>`));
  assert.doesNotMatch(html, /columnheader" scope="col">(Date|Entry|Amount|Status|Action)</);
  assert.match(html, /<tr class="receipt-slip__detail" role="row"><th role="rowheader" scope="row">Program<\/th><td role="cell">Single Window<\/td><\/tr>/);
  assert.match(html, /<th role="rowheader" scope="row">Total program price<\/th><td class="fxp-figure" role="cell">USD 1,200<\/td>/);
  assert.match(html, /scope="row">Remaining balance<\/th><td role="cell" colSpan="1"/i);
  assert.doesNotMatch(html, /receipt-slip__empty/);
  assert.doesNotMatch(slip({ details: [{ label: "Program", value: "VSL" }] }), /<tfoot/);
});

test("the slip's dates, amounts and closing figure are in the monospace token", () => {
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles/review.css"), "utf8");
  for (const rule of [/\.receipt-slip__date\{[^}]*font-family:var\(--font-mono\)/, /\.receipt-slip__value\{[^}]*font-family:var\(--font-mono\)/, /\.receipt-slip__total strong\{[^}]*font-family:var\(--font-mono\)/]) assert.match(css, rule);
});

test("DetailColumns puts the details first and the aside second, and stacks by the room it has with one space around it", () => {
  const both = renderToStaticMarkup(createElement(DetailColumns, { aside: "receipt" }, "details"));
  assert.ok(both.indexOf("detail-columns__main") < both.indexOf("detail-columns__aside"));
  assert.match(both, /detail-columns__main">details<\/div><div class="detail-columns__aside">receipt</);
  assert.doesNotMatch(renderToStaticMarkup(createElement(DetailColumns, null, "details")), /detail-columns__aside/, "no empty column");
  const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/styles/review.css"), "utf8");
  assert.match(css, /\.detail-columns\{[^}]*repeat\(auto-fit,minmax\(min\(100%,420px\),1fr\)\)[^}]*margin-block:24px\}/);
  assert.match(css, /\.receipt-slip\{[^}]*margin:24px 0;/, "the same margin above and below a receipt");
  assert.match(css, /\.detail-columns__main>\.receipt-slip,\.detail-columns__aside>\.receipt-slip\{margin-block:0\}/, "a receipt opening either column lines up with the other column's top");
  assert.match(css, /\.detail-columns \.form-card>\.ds-card-header\{align-items:flex-start\}/, "headings level with each other");
  assert.match(css, /\.detail-columns \.review-section dl\{grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,200px\),1fr\)\)\}/, "one column of answers in the pay page's narrower section");
  assert.match(css, /\.page-title:has\(\+\.detail-columns\)\{margin-bottom:0\}/, "the same space above the columns after a page title");
});
