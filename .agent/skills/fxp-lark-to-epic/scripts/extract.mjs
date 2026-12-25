#!/usr/bin/env node
// Reads one Lark document and saves its numbered items and their pictures. Read-only on Lark.
//   node extract.mjs <lark link> --out <folder outside the repo>
// Exit codes: 0 all read, 1 failed, 2 the items were read but some pictures were not.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { imageName, imageType, itemsOf, parseLink } from "./lark.mjs";

const MEDIA_SCOPE = "docs:document.media:download";

/** The app's ID and secret: the environment, or the macOS Keychain items the Lark connector uses. They stay in memory. */
function credentials() {
  const read = (name, service) => {
    if (process.env[name]) return process.env[name];
    try { return execFileSync("security", ["find-generic-password", "-s", service, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
    catch { throw new Error(`No Lark app access: set ${name}, or add "${service}" to the macOS Keychain.`); }
  };
  return { app_id: read("LARK_APP_ID", "lark-mcp-app-id"), app_secret: read("LARK_APP_SECRET", "lark-mcp-app-secret") };
}

/** Lark's error in one line, without the app's ID (its messages carry it in a link). */
const reason = body => `${body?.code ?? "?"} ${String(body?.msg ?? "no message").split(/https?:/)[0].replace(/cli_\w+/g, "the app").slice(0, 200)}`;

export async function extract(link, out, { fetch: send = fetch, login = credentials, log = console.log } = {}) {
  const { kind, token, api } = parseLink(link);
  const json = async (path, init) => {
    const body = await (await send(api + path, init)).json();
    if (body.code !== 0) throw new Error(`Lark refused ${path.split("?")[0].replace(/[A-Za-z0-9]{20,}/g, "…")}: ${reason(body)}`);
    return body;
  };
  const { tenant_access_token: access } = await json("/auth/v3/tenant_access_token/internal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(login()) });
  const headers = { authorization: `Bearer ${access}` };

  let id = token;
  if (kind === "wiki") {
    const { node } = (await json(`/wiki/v2/spaces/get_node?token=${token}`, { headers })).data;
    if (node.obj_type !== "docx") throw new Error(`This wiki page is a ${node.obj_type}, not a document.`);
    id = node.obj_token;
  }
  const blocks = [];
  for (let next = ""; ;) {
    const { data } = await json(`/docx/v1/documents/${id}/blocks?page_size=500${next && `&page_token=${encodeURIComponent(next)}`}`, { headers });
    blocks.push(...data.items);
    if (!data.has_more) break;
    next = data.page_token;
  }
  const { title, before, items } = itemsOf(blocks);
  if (!items.length) throw new Error("The document has no numbered list, so there are no items to read.");

  mkdirSync(out, { recursive: true, mode: 0o700 });
  chmodSync(out, 0o700);
  const save = (name, data) => writeFileSync(join(out, name), data, { mode: 0o600, flag: "wx" });
  let refused;
  const download = async (images, index) => {
    for (const [at, image] of images.entries()) {
      const response = await send(`${api}/drive/v1/medias/${image.token}/download`, { headers });
      const bytes = Buffer.from(await response.arrayBuffer()), type = response.ok ? imageType(bytes) : undefined;
      image.file = imageName(index, at, type);
      if (type) save(image.file, bytes);
      else {
        let body; try { body = JSON.parse(bytes.toString("utf8")); } catch { /* not a Lark error */ }
        image.missing = body ? reason(body) : `HTTP ${response.status}, not a picture`;
        if (body?.code === 99991672) refused = true;
      }
      delete image.token;
    }
  };
  await download(before.images, 0);
  for (const item of items) await download(item.images, item.index);
  save("items.json", `${JSON.stringify({ link, title, before, items }, null, 2)}\n`);

  const pictures = [before, ...items].flatMap(part => part.images), missing = pictures.filter(image => image.missing);
  log(`${items.length} items, ${pictures.length - missing.length} of ${pictures.length} pictures saved in ${out}`);
  for (const part of items) if (part.unread.length) log(`Item ${part.index}: not read: ${part.unread.join(", ")}`);
  if (before.lines.length || before.images.length || before.unread.length) log("Some content stands outside the numbered list: see \"before\" in items.json");
  if (refused) log(`The Lark app may not download pictures. The owner has to add the "${MEDIA_SCOPE}" permission to it and publish the change.`);
  else for (const image of missing) log(`${image.file}: ${image.missing}`);
  return missing.length ? 2 : 0;
}

/** The folder must be empty and outside any Git checkout: screenshots can show real players. */
export function checkedOut(path) {
  const full = resolve(path);
  let there = full;
  while (!existsSync(there)) there = dirname(there);
  const real = realpathSync(there) + full.slice(there.length);
  for (let folder = real; ; folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) throw new Error("--out must be outside the repository: the pictures can show real people.");
    if (dirname(folder) === folder) break;
  }
  if (existsSync(real) && readdirSync(real).length) throw new Error(`--out must be empty or new: ${real}`);
  return real.endsWith(sep) ? real.slice(0, -1) : real;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [link, flag, out, ...rest] = process.argv.slice(2);
  try {
    if (!link || flag !== "--out" || !out || rest.length) throw new Error("Usage: node extract.mjs <lark link> --out <folder outside the repo>");
    process.exitCode = await extract(link, checkedOut(out));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
