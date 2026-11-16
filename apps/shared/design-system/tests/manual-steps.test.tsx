// Plan 0101: manual steps in a modal, and table rows that open something.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ManualSteps } from "../src/components/manual-steps";
import { RecordDataTable } from "../src/components/data-table";

test("ManualSteps numbers each step, lists the lines and shows a lazy image behind a button that opens it at full size (plan 0103)", () => {
  const html = renderToStaticMarkup(createElement(ManualSteps, { steps: [
    { title: "Open Users", lines: ["Go to Users.", "Click Invite user."], image: { src: "/manual/a.webp", alt: "The Users page", caption: "Users.", width: 1280, height: 800 } },
    { title: "Send", lines: ["Click Send."], facts: [{ label: "Subject", value: "Hello" }] },
  ] }));
  assert.match(html, /<h3 class="modal-section__title">1\. Open Users<\/h3>/);
  assert.match(html, /<h3 class="modal-section__title">2\. Send<\/h3>/);
  assert.match(html, /<ol class="ds-manual-step__lines"><li>Go to Users\.<\/li><li>Click Invite user\.<\/li><\/ol>/);
  assert.match(html, /<button type="button" class="ds-manual-step__zoom" aria-label="Open the image at full size: The Users page"><img src="\/manual\/a\.webp" alt="The Users page" width="1280" height="800" loading="lazy" decoding="async"\/><span class="ds-manual-step__zoom-icon" aria-hidden="true">/);
  assert.match(html, /<\/button><figcaption>Users\.<\/figcaption>/);
  assert.ok(!html.includes("target=\"_blank\""), "no new tab");
  assert.match(html, /<dl class="ds-manual-step__facts"><div><dt>Subject<\/dt><dd>Hello<\/dd><\/div><\/dl>/);
  assert.equal((html.match(/<img/g) ?? []).length, 1);
});

test("RecordDataTable rows join the Tab order with a name only when onRowClick is given", () => {
  const base = { label: "Manuals", rows: [{ id: "a", title: "A" }], rowKey: (row: { id: string }) => row.id, pageSize: 10, onPageSizeChange: () => {}, columns: [{ key: "t", header: "Feature", render: (row: { title: string }) => row.title }] };
  const plain = renderToStaticMarkup(createElement(RecordDataTable<{ id: string; title: string }>, base));
  assert.match(plain, /<tbody><tr><td>A<\/td><\/tr><\/tbody>/);
  const action = renderToStaticMarkup(createElement(RecordDataTable<{ id: string; title: string }>, { ...base, onRowClick: () => {}, rowLabel: row => `Open ${row.title}` }));
  assert.match(action, /<tr tabindex="0" class="ds-table-row--action" aria-label="Open A">/);
});
