// Pure parts of the Lark extractor: link parsing and the block walk. No network, no Keychain.

const HOSTS = { "larksuite.com": "https://open.larksuite.com/open-apis", "feishu.cn": "https://open.feishu.cn/open-apis" };

/** A wiki or docx link to `{ kind, token, api }`. Any other host or path is refused, so app access never goes to a look-alike address. */
export function parseLink(link) {
  let url;
  try { url = new URL(link); } catch { throw new Error("Give a full Lark link, for example https://<team>.larksuite.com/wiki/<token>."); }
  const root = Object.keys(HOSTS).find(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
  const match = /^\/(wiki|docx)\/([A-Za-z0-9]+)\/?$/.exec(url.pathname);
  if (url.protocol !== "https:" || !root || !match) throw new Error("Only https larksuite.com or feishu.cn links to a /wiki/ or /docx/ page work.");
  return { kind: match[1], token: match[2], api: HOSTS[root] };
}

const TYPE = { 12: "bullet", 13: "ordered", 14: "code", 15: "quote", 17: "todo", 18: "bitable", 19: "callout", 22: "divider", 23: "file", 24: "grid", 25: "grid_column", 26: "iframe", 27: "image", 30: "sheet", 31: "table", 32: "table_cell", 33: "view", 34: "quote_container", 43: "board" };
const isHeading = block => block.block_type >= 3 && block.block_type <= 11;
/** Layout only: what is inside counts as if it stood on the page itself. */
const TRANSPARENT = new Set([19, 24, 25, 34]);
/** No text of their own, and nothing lost when they are skipped. */
const SILENT = new Set([1, 2, 22, 32, 33]);

/** The text of one block. Links keep their address and struck-out text keeps its marks, because both change what an item asks for. */
export function textOf(block) {
  const body = Object.values(block).find(value => Array.isArray(value?.elements));
  return (body?.elements ?? []).map(element => {
    if (element.text_run) {
      const { content = "", text_element_style: style = {} } = element.text_run;
      const text = style.strikethrough && content.trim() ? `~~${content}~~` : content;
      if (!style.link?.url) return text;
      let href = style.link.url;
      try { href = decodeURIComponent(href); } catch { /* keep it as Lark sent it */ }
      return href === content ? text : `${text} (${href})`;
    }
    if (element.mention_doc) return `${element.mention_doc.title ?? "Lark doc"} (${element.mention_doc.url ?? "no link"})`;
    if (element.mention_user) return "@person";
    if (element.equation) return element.equation.content ?? "";
    return "";
  }).join("").trim();
}

/**
 * The document's blocks to `{ title, before, items }`. An item is a numbered line on the page itself. Everything under it, and everything after it up to the next numbered line or
 * heading, belongs to it: people paste a screenshot either inside the item or on the line below. `before` holds what stands outside every item, so nothing disappears silently.
 */
export function itemsOf(blocks) {
  const byId = new Map(blocks.map(block => [block.block_id, block]));
  const page = blocks.find(block => block.block_type === 1);
  if (!page) throw new Error("Lark sent no page block.");
  const children = block => (block.children ?? []).map(id => byId.get(id)).filter(Boolean);
  const flat = list => list.flatMap(block => TRANSPARENT.has(block.block_type) ? [...(textOf(block) ? [{ ...block, block_type: 2, children: [] }] : []), ...flat(children(block))] : [block]);
  const blank = () => ({ lines: [], images: [], unread: [] });

  const collect = (block, into, depth) => {
    const type = block.block_type, text = textOf(block);
    if (type === 27) { if (block.image?.token) into.images.push({ token: block.image.token }); else into.unread.push("image"); }
    else if (type === 23) into.unread.push(`file: ${block.file?.name ?? "no name"}`);
    else if (text) into.lines.push("  ".repeat(depth) + (type === 12 || type === 13 ? "- " : type === 17 ? `- [${block.todo?.style?.done ? "x" : " "}] ` : "") + text);
    else if (!SILENT.has(type) && !(type in { 12: 1, 13: 1, 14: 1, 15: 1, 17: 1, 19: 1, 24: 1, 25: 1, 31: 1, 34: 1 }) && !isHeading(block)) into.unread.push(TYPE[type] ?? `block type ${type}`);
    const deeper = text && (type === 12 || type === 13 || type === 17) ? depth + 1 : depth;
    for (const child of children(block)) collect(child, into, deeper);
  };

  const before = blank(), items = [];
  let current, section = "", number = 0;
  for (const block of flat(children(page))) {
    if (isHeading(block)) { section = textOf(block); current = undefined; if (section) before.lines.push(section); for (const child of children(block)) collect(child, before, 0); continue; }
    if (block.block_type !== 13) { collect(block, current ?? before, 0); continue; }
    const sequence = Number.parseInt(block.ordered?.style?.sequence, 10);
    number = Number.isNaN(sequence) ? number + 1 : sequence;
    current = { index: items.length + 1, number, section, title: textOf(block), ...blank() };
    items.push(current);
    for (const child of children(block)) collect(child, current, 0);
  }
  return {
    title: textOf(page), before,
    // An empty numbered line with nothing in it is a stray Enter, not an item.
    items: items.filter(item => item.title || item.lines.length || item.images.length || item.unread.length).map((item, at) => ({ ...item, index: at + 1 })),
  };
}

export const imageName = (index, at, type) => `item-${String(index).padStart(2, "0")}-image-${at + 1}.${{ "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" }[type] ?? "png"}`;

/** The image type from the first bytes. Undefined for anything else, such as an error page saved as a picture. */
export function imageType(bytes) {
  const hex = Buffer.from(bytes.subarray(0, 12)).toString("hex");
  if (hex.startsWith("89504e47")) return "image/png";
  if (hex.startsWith("ffd8ff")) return "image/jpeg";
  if (hex.startsWith("47494638")) return "image/gif";
  if (hex.startsWith("52494646") && hex.slice(16, 24) === "57454250") return "image/webp";
  return undefined;
}
