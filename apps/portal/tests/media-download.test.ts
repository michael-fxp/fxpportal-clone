import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import * as React from "react";
import { act } from "react";
import type { DownloadResult } from "../src/lib/media-download";
import type { EditorVideo } from "../src/lib/video";

/*
 * Issue #759: Download all in the page. An editor's plain download link was refused by the server and the card said nothing: Chrome shows one text for a 401, a 403 and a 404. The button now asks the server
 * first, opens the ZIP in a hidden frame, and says under the heading row what went wrong. Real components in a DOM (happy-dom); the server is a stub. Fictional data only.
 */
const window = new Window({ url: "https://portal.test/video/editing" });
Object.assign(globalThis, {
  React, window, document: window.document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node, MutationObserver: window.MutationObserver, DOMRect: window.DOMRect, CustomEvent: window.CustomEvent,
  getComputedStyle: window.getComputedStyle.bind(window), ResizeObserver: window.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup } = await import("react-dom/server");
const { DownloadNotice, EditorMedia, VideoMedia } = await import("../src/components/video-card-modal");
const { DOWNLOAD_FAILED, SESSION_ENDED, SIGN_IN_REQUIRED, downloadMedia, openDownload, startedCookie } = await import("../src/lib/media-download");

const json = (body: unknown, status = 200) => Response.json(body, { status });
const asks = (answer: () => Response | Promise<Response>) => (async () => answer()) as unknown as typeof fetch;

test("the check comes first; the ZIP is opened only after it, and its own refusal is reported too", async () => {
  const opened: string[] = [], open = (outcome: true | string) => async (path: string) => { opened.push(path); return outcome; };
  assert.deepEqual(await downloadMedia("v 1", asks(() => json({ missing: ["Clip 2.mp4"] })), open(true)), { state: "started", missing: ["Clip 2.mp4"] });
  assert.deepEqual(opened.splice(0), ["/api/videos/v%201/media.zip?missing=1"]);

  const failed = (message: string, signIn = false): DownloadResult => ({ state: "failed", message, signIn });
  for (const [answer, result] of [
    [() => json({ error: SIGN_IN_REQUIRED }, 401), failed(SESSION_ENDED, true)],
    [() => json({ error: "Video not found." }, 404), failed("Video not found.")],
    [() => new Response("<html><body>Error 1102</body></html>", { status: 503 }), failed(DOWNLOAD_FAILED)],
    [() => Promise.reject(new TypeError("offline")), failed(DOWNLOAD_FAILED)],
  ] as const) assert.deepEqual(await downloadMedia("v1", asks(answer), open(true)), result);
  assert.deepEqual(opened, [], "a refused check downloads nothing");

  const ready = asks(() => json({ missing: [] }));
  assert.deepEqual(await downloadMedia("v1", ready, open(JSON.stringify({ error: SIGN_IN_REQUIRED }))), failed(SESSION_ENDED, true), "the session ended between the check and the ZIP");
  assert.deepEqual(await downloadMedia("v1", ready, open("")), failed(DOWNLOAD_FAILED), "the ZIP never started");
});

/** A page with one frame, enough for `openDownload`: the test plays the browser. */
function fakePage() {
  const frame = Object.assign(new EventTarget(), { hidden: false, src: "", removed: false, contentDocument: null as unknown, remove() { this.removed = true; } });
  const page = { cookie: "theme=dark", createElement: () => frame, body: { appendChild: () => undefined } };
  return { frame, page, open: () => openDownload("/api/videos/v1/media.zip?missing=0", page as unknown as Document) };
}

test("the hidden frame: the ticket's cookie means the browser has the ZIP, and the frame stays for the browser to take it; a loaded answer is the refusal", async () => {
  const { frame, page, open } = fakePage(), outcome = open(), ticket = new URL(frame.src, "https://portal.test").searchParams.get("ticket")!;
  assert.equal(frame.hidden, true);
  page.cookie = `theme=dark; ${startedCookie("another-tab")}`;
  await new Promise(resolve => setTimeout(resolve, 450));
  page.cookie += `; ${startedCookie(ticket)}`;
  assert.equal(await outcome, true);
  assert.equal(frame.removed, false, "removing it now could cancel the download");

  for (const [document, text] of [[{ contentType: "application/json", body: { textContent: "{\"error\":\"x\"}" } }, "{\"error\":\"x\"}"], [{ contentType: "text/html", body: { textContent: "error code: 1102" } }, ""], [null, ""]] as const) {
    const refused = fakePage(), answer = refused.open();
    refused.frame.contentDocument = document;
    refused.frame.dispatchEvent(new Event("load"));
    assert.equal(await answer, text);
    assert.equal(refused.frame.removed, true);
  }
});

const video = { id: "v1", photos: ["https://example.com/p.jpg"], photoNames: [""], clips: [], clipNames: [] } as unknown as EditorVideo;

test("the button, on the editor's and the admin's card: Preparing… and off while it waits, then the error under the heading row with Try again, and a sign-in link when the session has ended", async () => {
  const real = globalThis.fetch;
  for (const Media of [EditorMedia, VideoMedia]) {
    let answer: (response: Response) => void = () => undefined, asked = 0;
    globalThis.fetch = asks(() => { asked++; return new Promise<Response>(resolve => { answer = resolve; }); });
    const host = window.document.createElement("div");
    window.document.body.append(host);
    const root = createRoot(host as unknown as Element);
    await act(async () => root.render(React.createElement(Media, { video })));
    const button = () => [...host.querySelectorAll("button")].find(item => /Download all|Preparing|Try again/.test(item.textContent))!;
    const press = () => act(async () => { button().click(); });

    await press();
    assert.deepEqual([button().textContent, button().disabled, asked], ["Preparing…", true, 1]);
    await press();
    assert.equal(asked, 1, "a second press asks nothing");

    await act(async () => { answer(json({ error: "Video not found." }, 404)); });
    assert.deepEqual([button().textContent, button().disabled], ["Try again", false]);
    const alert = () => host.querySelector(".modal-section__body [role=alert]")!;
    assert.ok(alert().textContent.includes("Video not found.") && !alert().querySelector("a"), "a plain error, under the heading row");

    await press();
    assert.equal(alert(), null, "a new try clears the old error");
    await act(async () => { answer(json({ error: SIGN_IN_REQUIRED }, 401)); });
    assert.ok(alert().textContent.includes(SESSION_ENDED));
    assert.equal(alert().querySelector("a")?.getAttribute("href"), "/login");
    await act(async () => root.unmount());
    host.remove();
  }
  globalThis.fetch = real;
});

test("the notice names the files that are not in the ZIP, and says nothing when none is missing", () => {
  const notice = (missing: string[]) => renderToStaticMarkup(React.createElement(DownloadNotice, { download: { state: "started", missing } }));
  assert.ok(notice(["Training.mp4"]).includes("Not in the ZIP, because this file is no longer stored: Training.mp4."));
  assert.ok(notice(["Training.mp4", "Photo 2"]).includes("these files are no longer stored: Training.mp4, Photo 2."));
  assert.equal(notice([]), "");
});
