import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkedOut, extract } from "./extract.mjs";
import { imageType, itemsOf, parseLink } from "./lark.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const run = (content, style) => ({ text_run: { content, text_element_style: style } });
const block = (block_id, block_type, name, elements, { body, children = [] } = {}) => ({ block_id, block_type, [name]: { elements, ...body }, children });
const ordered = (id, text, { sequence = "auto", children } = {}) => block(id, 13, "ordered", [run(text)], { body: { style: { sequence } }, children });
const image = (id, token) => ({ block_id: id, block_type: 27, image: { token } });
const page = (children, ...blocks) => [block("p", 1, "page", [run("Made-up notes")], { children }), ...blocks];
const temp = t => { const folder = mkdtempSync(join(tmpdir(), "lark-epic-")); t.after(() => rmSync(folder, { recursive: true, force: true })); return folder; };

test("links: Lark wiki and docx pages only", () => {
  assert.deepEqual(parseLink("https://team.jp.larksuite.com/wiki/Abc123?from=x"), { kind: "wiki", token: "Abc123", api: "https://open.larksuite.com/open-apis" });
  assert.equal(parseLink("https://team.feishu.cn/docx/Abc").api, "https://open.feishu.cn/open-apis");
  for (const bad of ["https://larksuite.com.example.test/wiki/Abc", "http://team.larksuite.com/wiki/Abc", "https://team.larksuite.com/sheets/Abc", "Abc"]) assert.throws(() => parseLink(bad));
});

test("a picture inside an item and one on the line below both belong to that item", () => {
  const { title, items } = itemsOf(page(["a", "b", "i2", "c"], ordered("a", "First", { sequence: "1", children: ["i1"] }), image("i1", "t1"), ordered("b", "Second"), image("i2", "t2"), ordered("c", "Third")));
  assert.equal(title, "Made-up notes");
  assert.deepEqual(items.map(item => [item.index, item.number, item.title, item.images.map(entry => entry.token)]), [[1, 1, "First", ["t1"]], [2, 2, "Second", ["t2"]], [3, 3, "Third", []]]);
});

test("sub-points stay under their item; a new list keeps its own numbers and a unique index", () => {
  const { items, before } = itemsOf(page(["x", "a", "h", "b"], block("x", 2, "text", [run("Intro")]), ordered("a", "First", { sequence: "1", children: ["s"] }), ordered("s", "Sub", { sequence: "1", children: ["d"] }),
    block("d", 12, "bullet", [run("Detail")]), block("h", 4, "heading2", [run("Player side")]), ordered("b", "Again", { sequence: "1" })));
  assert.deepEqual(items.map(item => [item.index, item.number, item.section]), [[1, 1, ""], [2, 1, "Player side"]]);
  assert.deepEqual(items[0].lines, ["- Sub", "  - Detail"]);
  assert.deepEqual(before.lines, ["Intro", "Player side"]);
});

test("links and struck-out words are kept; what cannot be read is named; a stray empty number is dropped", () => {
  const first = block("a", 13, "ordered", [run("Old", { strikethrough: true }), run(" see "), run("this", { link: { url: "https%3A%2F%2Fexample.test%2Fa" } })], { body: { style: { sequence: "1" } } });
  const { items } = itemsOf(page(["a", "f", "s", "e"], first, { block_id: "f", block_type: 23, file: { name: "plan.pdf" } }, { block_id: "s", block_type: 30, sheet: { token: "x" } }, ordered("e", "")));
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "~~Old~~ see this (https://example.test/a)");
  assert.deepEqual(items[0].unread, ["file: plan.pdf", "sheet"]);
});

test("numbered lines inside columns are items too", () => {
  const { items } = itemsOf(page(["g"], { block_id: "g", block_type: 24, children: ["c"] }, { block_id: "c", block_type: 25, children: ["a", "i"] }, ordered("a", "In a column", { sequence: "1" }), image("i", "t")));
  assert.deepEqual(items.map(item => [item.title, item.images.length]), [["In a column", 1]]);
});

/** A made-up Lark: two pages of blocks, and pictures that download or are refused. */
function lark(media) {
  const calls = [], all = page(["a", "i"], ordered("a", "Only item", { sequence: "1" }), image("i", "pic"));
  const send = async (url, init) => {
    calls.push(init);
    const { pathname, searchParams } = new URL(url), json = data => Response.json({ code: 0, ...data });
    if (pathname.endsWith("/internal")) return json({ tenant_access_token: "made-up-access" });
    if (pathname.endsWith("/get_node")) return json({ data: { node: { obj_type: "docx", obj_token: "doc" } } });
    if (pathname.endsWith("/blocks")) return json({ data: searchParams.has("page_token") ? { items: all.slice(2), has_more: false } : { items: all.slice(0, 2), has_more: true, page_token: "n" } });
    return media();
  };
  return { send, calls };
}
const login = () => ({ app_id: "cli_madeup", app_secret: "made-up-secret" });

test("extract: follows every page, saves the pictures owner-only, and keeps access out of the files and the log", async t => {
  const out = join(temp(t), "out"), lines = [], { send, calls } = lark(() => new Response(PNG));
  assert.equal(await extract("https://team.larksuite.com/wiki/Abc", out, { fetch: send, login, log: line => lines.push(line) }), 0);
  const saved = readFileSync(join(out, "items.json"), "utf8");
  assert.deepEqual(JSON.parse(saved).items[0].images, [{ file: "item-01-image-1.png" }]);
  assert.deepEqual(readFileSync(join(out, "item-01-image-1.png")), PNG);
  assert.equal(statSync(join(out, "item-01-image-1.png")).mode & 0o777, 0o600);
  assert.doesNotMatch(saved + lines.join(), /made-up-access|made-up-secret|cli_/);
  assert.ok(calls.slice(1).every(init => !init.method), "only the sign-in is a POST");
});

test("extract: a refused picture is recorded and named, never saved, and the exit code says so", async t => {
  const out = join(temp(t), "out"), lines = [];
  const { send } = lark(() => Response.json({ code: 99991672, msg: "Access denied for cli_madeup https://open.larksuite.com/app/cli_madeup" }, { status: 400 }));
  assert.equal(await extract("https://team.larksuite.com/docx/Abc", out, { fetch: send, login, log: line => lines.push(line) }), 2);
  const [entry] = JSON.parse(readFileSync(join(out, "items.json"), "utf8")).items[0].images;
  assert.match(entry.missing, /^99991672 Access denied/);
  assert.equal(existsSync(join(out, entry.file)), false);
  assert.match(lines.join("\n"), /docs:document\.media:download/);
  assert.doesNotMatch(lines.join() + entry.missing, /cli_/);
});

test("the output folder must be empty and outside a Git checkout", t => {
  const folder = temp(t);
  assert.ok(checkedOut(join(folder, "new", "deep")).endsWith("/new/deep"));
  writeFileSync(join(folder, "old.txt"), "x");
  assert.throws(() => checkedOut(folder), /empty or new/);
  mkdirSync(join(folder, "repo", ".git"), { recursive: true });
  assert.throws(() => checkedOut(join(folder, "repo", "docs", "x")), /outside the repository/);
});

test("only real pictures count as pictures", () => {
  assert.equal(imageType(PNG), "image/png");
  assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(imageType(Buffer.from("<html>")), undefined);
});
