// Issue #542: findLinks (strict rule, acceptance criteria 4 to 6), the host map, and LinkText's markup.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FullIconMap } from "../src/components/full-icon-map";
import { findLinks, LINK_SCAN_LIMIT, linkHost, LinkText } from "../src/components/link-text";

const hrefs = (text: string) => findLinks(text).map(link => link.href);

test("AC 4: links inside words are found in place; a bare link opens as https, a typed one as typed", () => {
  const text = "Half 1 youtu.be/a and half 2 https://youtu.be/b";
  const links = findLinks(text);
  assert.deepEqual(links.map(link => [link.text, link.href, link.host]), [["youtu.be/a", "https://youtu.be/a", "youtu.be"], ["https://youtu.be/b", "https://youtu.be/b", "youtu.be"]]);
  assert.deepEqual(links.map(link => text.slice(link.start, link.end)), ["youtu.be/a", "https://youtu.be/b"]);
});

test("AC 5: host labels and icons", () => {
  assert.deepEqual(linkHost("drive.google.com"), { label: "Google Drive", icon: "google-drive-logo" });
  assert.deepEqual(linkHost("youtube.com"), { label: "YouTube", icon: "youtube-logo" });
  assert.deepEqual(linkHost("m.youtube.com"), { label: "YouTube", icon: "youtube-logo" });
  assert.deepEqual(linkHost("veo.co"), { label: "Veo", icon: "link" });
  assert.deepEqual(linkHost("app.veo.co"), { label: "Veo", icon: "link" });
  assert.deepEqual(linkHost("wyscout.com"), { label: "Wyscout", icon: "link" });
  for (const host of ["transfermarkt.com", "transfermarkt.co.uk", "transfermarkt.de", "www.transfermarkt.es"]) assert.deepEqual(linkHost(host), { label: "Transfermarkt", icon: "link" }, host);
  assert.deepEqual(linkHost("vimeo.com"), { label: "vimeo.com", icon: "link" });
  assert.deepEqual(linkHost("www.vimeo.com"), { label: "vimeo.com", icon: "link" });
  assert.deepEqual(linkHost("notyoutube.com"), { label: "notyoutube.com", icon: "link" }, "a look-alike host is not YouTube");
});

test("AC 6: the strict finder", () => {
  assert.deepEqual(hrefs("http://a.com"), ["http://a.com"], "http stays http");
  assert.deepEqual(hrefs("https://a.com/x"), ["https://a.com/x"]);
  assert.deepEqual(hrefs("www.a.com"), ["https://www.a.com"]);
  assert.deepEqual(hrefs("youtu.be/x"), ["https://youtu.be/x"]);
  for (const text of ["javascript:alert(1)", "data:text/html,x", "mailto:a@example.test", "a@example.com", "v1.2", "file.mp4", "sent by email", "e.g. this", "JaVaScRiPt:alert(1)", "vbscript:x", "javascript:https://a.com", "data:https://a.com", "https://localhost/x"])
    assert.deepEqual(findLinks(text), [], text);
  assert.deepEqual(hrefs("See https://a.com/x. Then www.b.com, (youtu.be/c); and https://d.com/e)"), ["https://a.com/x", "https://www.b.com", "https://youtu.be/c", "https://d.com/e"], "trailing . , ) and ; are not part of a link");
  assert.deepEqual(hrefs("https://en.wikipedia.org/wiki/Foo_(bar)"), ["https://en.wikipedia.org/wiki/Foo_(bar)"], "a balanced ) stays");
  assert.deepEqual(hrefs("youtu.be/abc ; www.veo.co/x"), ["https://youtu.be/abc", "https://www.veo.co/x"]);
});

test("LinkText: each link replaced in place, words kept, new tab, noopener noreferrer, full URL as the tooltip", () => {
  const html = renderToStaticMarkup(createElement(LinkText, { text: "Half 1 youtu.be/a and half 2 https://youtu.be/b" }));
  assert.match(html, /^<span class="ds-link-text">Half 1 <a /);
  assert.match(html, /<\/a> and half 2 <a /);
  const anchors = [...html.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)];
  assert.equal(anchors.length, 2);
  assert.deepEqual(anchors.map(anchor => /href="([^"]*)"/.exec(anchor[1])?.[1]), ["https://youtu.be/a", "https://youtu.be/b"]);
  for (const [, attributes, inner] of anchors) {
    assert.match(attributes, /target="_blank"/);
    assert.match(attributes, /rel="noopener noreferrer"/);
    assert.equal(/title="([^"]*)"/.exec(attributes)?.[1], /href="([^"]*)"/.exec(attributes)?.[1]);
    assert.match(inner, /<span class="ds-link-text__label">YouTube<\/span>/);
    assert.equal(inner.match(/<svg/g)?.length, 2, "the host icon and the external-link icon");
  }
});

test("LinkText: Drive, Veo and other hosts; a value with no link is the plain text; nothing unsafe becomes a link", () => {
  const html = renderToStaticMarkup(createElement(LinkText, { text: "drive.google.com/file/d/1 www.veo.co/m vimeo.com/9" }));
  assert.deepEqual([...html.matchAll(/ds-link-text__label">([^<]*)</g)].map(match => match[1]), ["Google Drive", "Veo", "vimeo.com"]);
  assert.equal(renderToStaticMarkup(createElement(LinkText, { text: "sent by email" })), "sent by email");
  assert.equal(renderToStaticMarkup(createElement(LinkText, { text: "javascript:alert(1)" })), "javascript:alert(1)");
  assert.doesNotMatch(renderToStaticMarkup(createElement(LinkText, { text: "data:text/html,x mailto:a@example.test" })), /<a /);
});

test("QA F1: a link right after : or / with no space is found; a scheme such as javascript: or data: still is not", () => {
  assert.deepEqual(hrefs("Video:https://youtu.be/y"), ["https://youtu.be/y"]);
  assert.deepEqual(hrefs("Link:www.transfermarkt.com/x"), ["https://www.transfermarkt.com/x"]);
  assert.deepEqual(hrefs("Half1/youtu.be/x"), ["https://youtu.be/x"]);
  assert.deepEqual(hrefs("Full:veo.co/m"), ["https://veo.co/m"]);
  for (const text of ["javascript:alert(1)", "data:text/html,x", "mailto:a@example.test", "a@b.com", "x_youtu.be/a", "C:\\youtu.be"]) assert.deepEqual(findLinks(text), [], text);
});

test("QA F4: only Transfermarkt's own domains get its name", () => {
  for (const host of ["transfermarkt.at", "transfermarkt.com.tr", "transfermarkt.ch", "www.transfermarkt.us"]) assert.equal(linkHost(host).label, "Transfermarkt", host);
  for (const host of ["transfermarkt.evil.com", "transfermarkt.com.evil.com", "nottransfermarkt.com", "transfermarkt.example"]) assert.notEqual(linkHost(host).label, "Transfermarkt", host);
  assert.equal(linkHost("transfermarkt.evil.com").label, "transfermarkt.evil.com");
});

test("QA F5: matching ignores case; more TLDs; www. takes any TLD of 2+ letters; bare domains stay strict", () => {
  assert.deepEqual(findLinks("WWW.YOUTUBE.COM/X").map(link => [link.href, link.host, linkHost(link.host).label]), [["https://WWW.YOUTUBE.COM/X", "youtube.com", "YouTube"]]);
  assert.deepEqual(hrefs("YouTu.be/a HTTPS://Vimeo.com/1"), ["https://YouTu.be/a", "HTTPS://Vimeo.com/1"]);
  for (const tld of ["at", "tr", "no", "gr", "ru", "ng", "gh", "xyz"]) assert.deepEqual(hrefs(`club.${tld}/p`), [`https://club.${tld}/p`], tld);
  assert.deepEqual(hrefs("transfermarkt.com.tr/x"), ["https://transfermarkt.com.tr/x"]);
  assert.deepEqual(hrefs("www.example.test www.club.football"), ["https://www.example.test", "https://www.club.football"]);
  assert.deepEqual(findLinks("example.test club.football www.example www.x.1"), [], "bare hosts need a known TLD; www. needs a host and a letter TLD");
});

test("QA F3: findLinks on 100 KB worst cases finishes in under 250 ms; text past the scan limit stays plain", () => {
  const big = 100_000;
  const cases = [")".repeat(big), "a".repeat(big), "a-".repeat(big / 2), "a.".repeat(big / 2), `https://a.com/${")".repeat(big)}`, `https://a.com/${"(".repeat(big)}`,
    "www.".repeat(big / 4), "https://".repeat(big / 8), ".".repeat(big), `${"x".repeat(big)}.com`, "youtu.be/a ".repeat(big / 11)];
  findLinks("warm up youtu.be/a");
  for (const text of cases) {
    let started = performance.now();
    findLinks(text);
    const found = performance.now() - started;
    // A catastrophic (super-linear) scan takes seconds on 100 KB; 250 ms still catches it without failing on a loaded machine (the full check runs many files at once).
    assert.ok(found < 250, `findLinks on ${JSON.stringify(text.slice(0, 20))}… took ${found.toFixed(1)} ms`);
    // Rendering adds two icons per link (up to ~450 here); the bound only catches a slow scan, not React's own cost on a busy machine. Under FullIconMap, as on the
    // staff and player pages that show LinkText (#660: without it, each icon outside the core set renders in its own Suspense boundary).
    started = performance.now();
    renderToStaticMarkup(createElement(FullIconMap, null, createElement(LinkText, { text })));
    const rendered = performance.now() - started;
    assert.ok(rendered < 500, `LinkText on ${JSON.stringify(text.slice(0, 20))}… took ${rendered.toFixed(1)} ms`);
  }
  const tail = `${"word ".repeat(LINK_SCAN_LIMIT / 5)}youtu.be/late`;
  assert.deepEqual(findLinks(tail), [], "a link past the limit is not read");
  assert.ok(renderToStaticMarkup(createElement(LinkText, { text: tail })).endsWith("youtu.be/late"), "and it renders as text");
  const edge = `${"x ".repeat((LINK_SCAN_LIMIT - 10) / 2)}https://a.com/long-path`;
  assert.deepEqual(findLinks(edge), [], "a link cut by the limit stays text instead of opening a shortened address");
});

test("QA G2: links joined by , or ; with no space are separate links; a , or ; inside one link stays", () => {
  assert.deepEqual(findLinks("https://a.com,https://b.com").map(link => [link.href, link.host]), [["https://a.com", "a.com"], ["https://b.com", "b.com"]]);
  assert.deepEqual(hrefs("https://a.com/x;www.b.com/y,https://c.com"), ["https://a.com/x", "https://www.b.com/y", "https://c.com"]);
  assert.deepEqual(hrefs("youtu.be/a,https://youtu.be/b"), ["https://youtu.be/a", "https://youtu.be/b"]);
  assert.deepEqual(hrefs("https://a.com/p?x=1,2;y=3"), ["https://a.com/p?x=1,2;y=3"]);
});
