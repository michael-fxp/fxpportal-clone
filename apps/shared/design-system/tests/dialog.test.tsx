// Server render of the shadcn Dialog behind Modal. Run with `pnpm test` in this package.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Modal } from "../src/components/modal";

test("an open Modal renders in place on the server (it portals only once a client opens it); a closed one renders nothing", () => {
  const open = renderToStaticMarkup(createElement(Modal, { open: true, title: "Archive player", onClose: () => undefined }));
  assert.match(open, /role="dialog"[^>]*class="modal modal--md"/);
  assert.match(open, /<h2[^>]*class="modal__title"[^>]*>Archive player<\/h2>/);
  assert.equal(renderToStaticMarkup(createElement(Modal, { open: false, title: "Archive player", onClose: () => undefined })), "");
});
