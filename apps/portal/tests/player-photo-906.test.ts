import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { Avatar, ConfirmProvider } from "@fxp/design-system";
import { GET as photoGet } from "../src/app/api/player-photos/[account]/[file]/route";
import { DELETE as photoDelete, POST as photoPost } from "../src/app/api/player/photo/route";
import { PaidHomeView } from "../src/components/paid-home";
import { PlayerPhotoRow } from "../src/components/player-photo-row";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import { PLAYER_PHOTO_COPY, playerPhotoFile, playerPhotoPrefix, playerPhotoUrl } from "../src/lib/player-photo";
import { MAX_IMAGE_BYTES, PHOTO_MESSAGES, photoProblem } from "../src/lib/video-files";
import { clubCard } from "../src/server/player-card";
import { changePlayerPhotoRoute, contactPlayerPhoto, readPlayerPhoto } from "../src/server/player-photo";
import { ghlConfig } from "../src/server/ghl";
import { playerPageProfile } from "../src/server/player-detail";
import { adminStage } from "../src/server/player-stage";
import { runScheduledJobs } from "../src/server/scheduled-jobs";
import { identitySection } from "../src/server/shell-sections";
import { ORIGIN, cookieFor, fakeGhl, ghlFetch, importWorld, person, withBindings } from "./player-import-fixtures";

/*
 * Issue #906: the player portal shows the player's own photo, else the gold silhouette (card face) or initials (round avatars), never a drawn Lorelei face. The real route
 * handlers run with real sessions on a local D1 and R2; the pictures are a few bytes with the right signature.
 */
Object.assign(globalThis, { React });
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async () => { throw new Error("Network is off in tests."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

/** Real 8 x 8 pictures (ImageMagick): the route takes only a complete image. */
const picture = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));
const JPG = picture("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHz/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAWEAEBAQAAAAAAAAAAAAAAAAAAFGH/xAAVAQEBAAAAAAAAAAAAAAAAAAAEBf/EABcRAAMBAAAAAAAAAAAAAAAAAAADFFH/2gAMAwEAAhEDEQA/AINGgL0CMEWu0//Z");
const PROGRESSIVE = picture("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHz/wgARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAVAQEBAAAAAAAAAAAAAAAAAAADBP/aAAwDAQACEAMQAAABgF6f/8QAFRABAQAAAAAAAAAAAAAAAAAAABL/2gAIAQEAAQUCp//EABYRAAMAAAAAAAAAAAAAAAAAAAACE//aAAgBAwEBPwGzn//EABYRAAMAAAAAAAAAAAAAAAAAAAACE//aAAgBAgEBPwGCH//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEABj8Cf//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAT8hP//aAAwDAQACAAMAAAAQA//EABURAQEAAAAAAAAAAAAAAAAAAABh/9oACAEDAQE/ELP/xAAVEQEBAAAAAAAAAAAAAAAAAAAAYf/aAAgBAgEBPxCb/8QAFRABAQAAAAAAAAAAAAAAAAAAAHH/2gAIAQEAAT8Qp//Z");
const PNG = picture("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAIEAIAAAAb/fWfAAAAS0lEQVQYV5XQMQ3AMAxE0X9SoLhgAsYBk3IJGZdLulvy4Df+5aTTvbQoHGznXNMJmJZzbXyrtzDC4XlzrmkanMi5JtsQnnNNAJ1rf5Z2EAN0r4K6AAAAAElFTkSuQmCC");
const WEBP = picture("UklGRkIAAABXRUJQVlA4IDYAAAAwAgCdASoIAAgAA4BaJagCdGuA/gAFue1vMAD+6Q8cZTb+mRh8KDv//IM/VS/3Zp+37wQAAAA=");

/** Jo and Kit are players, each with a player page of their own (a portal-only contact on their registration; no login link, as for every player onboarded in the portal). Pat is Jo's guardian; Ola has both; Nil has nobody. Rae and Cam are staff with a hub that opens a player's page, Vic has the editors' hub. */
async function world() {
  const made = await importWorld(), { database, files } = made;
  for (const [id, role] of [["jo", "player"], ["kit", "player"], ["pat", "parent"], ["ola", "parent"], ["nil", "parent"], ["rae", "staff"], ["cam", "staff"], ["vic", "staff"], ["clo", "closer"], ["par", "partner"]]) {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,0,0)").bind(id, id === "jo" ? "Jordan Hale" : id, `${id}@example.test`, role).run();
  }
  for (const [parent, child] of [["pat", "jo"], ["ola", "jo"], ["ola", "kit"]]) await database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?, ?)").bind(parent, child).run();
  for (const [id, hub] of [["rae", "recruitment"], ["cam", "creatives"], ["vic", "highlight_editors"]]) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,?)").bind(id, hub).run();
  for (const id of ["jo", "kit"]) await register(database, `sub-${id}`, id, `skipped-${id}`);
  const send = async (who: string | null, method: "POST" | "DELETE", body?: Uint8Array, headers: Record<string, string> = {}) => {
    const cookie = who ? await cookieFor(database, who) : "";
    const request = new Request(`${ORIGIN}/api/player/photo`, { method, headers: { host: "portal.test", origin: ORIGIN, cookie, ...(body ? { "content-type": "image/jpeg", "content-length": String(body.byteLength) } : {}), ...headers }, body: body as BodyInit | undefined });
    const response = await withBindings(database, files, () => (method === "POST" ? photoPost : photoDelete)(request));
    return { status: response.status, body: await response.json() as { photo?: string | null; error?: string } };
  };
  const open = async (who: string | null, url: string, headers: Record<string, string> = {}) => {
    const cookie = who ? await cookieFor(database, who) : "", [account, file] = url.split("/").slice(-2);
    return withBindings(database, files, () => photoGet(new Request(`${ORIGIN}${url}`, { headers: { host: "portal.test", cookie, ...headers } }), { params: Promise.resolve({ account, file }) }));
  };
  const stored = async (id = "jo") => (await files.list({ prefix: playerPhotoPrefix(id) })).objects.map(object => object.key);
  const image = async (id = "jo") => (await database.prepare("SELECT image FROM account WHERE id = ?").bind(id).first<{ image: string | null }>())!.image;
  /** The photo the pages show. */
  const photo = (id = "jo") => readPlayerPhoto(database, id);
  return { ...made, send, open, stored, image, photo };
}
/** An approved registration of this account on this contact. */
const register = (database: D1Database, id: string, account: string, contact: string, at = "2026-12-01T00:00:00Z") =>
  database.prepare(`INSERT INTO onboarding_submissions(id, status, files_json, answers_json, player_email, submitted_at, ghl_contact_id, player_account_id, flow_version) VALUES (?1, 'approved', '[]', '{"firstName":"Test","lastName":"Player"}', ?2, ?5, ?4, ?3, 2)`)
    .bind(id, `${account}@example.test`, account, contact, at).run();
const contactRow = (database: D1Database, contact: string, email: string, status = "active") =>
  database.prepare("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at) VALUES (?1,'Test','Player',?2,?3,'import','2026-12-01','2026-12-01')").bind(contact, email, status).run();
const USER = { id: "jo", name: "Jordan Hale", role: "player", status: "active", mustChangePassword: false, actorId: "jo" } as never;
const direct = (method: "POST" | "DELETE", body: BodyInit = PNG as BodyInit) => new Request(`${ORIGIN}/api/player/photo`, { method, headers: { host: "portal.test", origin: ORIGIN, ...(method === "POST" ? { "content-type": "image/png", "content-length": String(PNG.byteLength) } : {}) }, ...(method === "POST" ? { body, duplex: "half" } : {}) } as RequestInit);
const reply = async (response: Response) => [response.status, await response.json()];
/** The database, with `before` run ahead of every write to `account.image` (a throw there is a failed write; the work can also be another request). */
const watched = (database: D1Database, before: () => Promise<void>, after: () => Promise<void> = async () => undefined) => new Proxy(database, { get(target, key) {
  if (key !== "prepare") { const value = Reflect.get(target, key) as unknown; return typeof value === "function" ? value.bind(target) : value; }
  return (sql: string) => {
    const statement = target.prepare(sql);
    if (!/^UPDATE account SET image/.test(sql)) return statement;
    return { bind: (...values: unknown[]) => ({ run: async () => { await before(); const result = await statement.bind(...values).run(); await after(); return result; } }) };
  };
} }) as D1Database;
/** `bytes` with the numbers in `set` written over it, from the given offsets. */
const patched = (bytes: Uint8Array, set: Record<number, number[]>) => { const copy = bytes.slice(); for (const [at, values] of Object.entries(set)) copy.set(values, Number(at)); return copy; };
/** A WebP file of these chunks, with a RIFF size that is right. */
const webp = (...chunks: [string, number[]][]) => {
  const u32le = (value: number) => [value & 255, (value >> 8) & 255, (value >> 16) & 255, value >>> 24], text = (value: string) => [...value].map(letter => letter.charCodeAt(0));
  const body = [...text("WEBP"), ...chunks.flatMap(([id, data]) => [...text(id), ...u32le(data.length), ...data, ...(data.length % 2 ? [0] : [])])];
  return new Uint8Array([...text("RIFF"), ...u32le(body.length), ...body]);
};
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? sources(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []));

test("no Lorelei in the player portal: the player's drawn face is gone, and only the staff screens draw one from a seed", () => {
  const files = [...sources("src"), ...sources("../shared/design-system/src")].map(path => ({ path: path.replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));
  assert.ok(files.length > 500, `${files.length} files`);
  assert.deepEqual(files.filter(file => /playerAvatarArt|\bart=\{?["']player["']|\bart:\s*["']player["']/.test(file.text)).map(file => file.path), []);
  assert.deepEqual(files.filter(file => /<Avatar\b[^>]*\bseed=/.test(file.text) && !file.path.startsWith("../")).map(file => file.path), ["src/components/users-page.tsx"], "a seed draws Lorelei");
  assert.deepEqual(files.filter(file => /\bavatarArt\(/.test(file.text)).map(file => file.path.split("/").pop()).sort(), ["app-shell.tsx", "avatar-art.ts", "avatar.tsx"], "the staff sidebar chip and the avatar");
});

test("the profile photo is read only by the player's own pages, the staff player page, the export and its own route: never by a page for clubs or partners", () => {
  const readers = sources("src").filter(path => /readPlayerPhoto|contactPlayerPhoto|playerPhotoUrl|playerPhotoFile/.test(readFileSync(path, "utf8"))).map(path => path.replaceAll("\\", "/")).sort();
  assert.deepEqual(readers, ["src/app/(app)/player/home/page.tsx", "src/app/(app)/player/profile/page.tsx", "src/app/(app)/players/[id]/page.tsx", "src/lib/player-photo.ts", "src/server/player-photo.ts", "src/server/privacy.ts", "src/server/shell-sections.ts"]);
});

test("a JPG, PNG or WebP is saved; a second one replaces it and its file; removing deletes the file; both are safe to repeat", async () => {
  const s = await world();
  try {
    let last = "";
    for (const [type, bytes, ext] of [["image/jpeg", JPG, "jpg"], ["image/png", PNG, "png"], ["image/webp", WEBP, "webp"]] as const) {
      const saved = await s.send("jo", "POST", bytes, { "content-type": type });
      assert.equal(saved.status, 200); assert.notEqual(saved.body.photo, last);
      last = saved.body.photo!;
      const file = playerPhotoFile("jo", last)!;
      assert.match(file, new RegExp(`^[0-9a-f]{32}\\.${ext}$`));
      assert.equal(await s.image(), last); assert.deepEqual(await s.stored(), [`${playerPhotoPrefix("jo")}${file}`], "one file, the new one");
      const shown = await s.open("jo", last);
      assert.deepEqual([shown.status, shown.headers.get("content-type")], [200, type]); assert.deepEqual(new Uint8Array(await shown.arrayBuffer()), bytes);
    }
    assert.deepEqual((await withBindings(s.database, s.files, () => identitySection(async () => ({ id: "jo", role: "player" }) as never))).photo, last, "the card face reads the same address");
    for (let time = 0; time < 2; time++) assert.deepEqual(await s.send("jo", "DELETE"), { status: 200, body: { photo: null } });
    assert.deepEqual([await s.photo(), await s.stored(), (await s.open("jo", last)).status], [null, [], 404]);
  } finally { await s.proxy.dispose(); }
});

test("another type, a file over 10 MB, an empty file and a file that is not an image are refused with the reason, and the current photo stays", async () => {
  const s = await world();
  try {
    const { photo } = (await s.send("jo", "POST", JPG)).body, files = await s.stored(), text = new TextEncoder().encode("this is not a picture");
    const refused: [Uint8Array, Record<string, string>, string][] = [
      [text, { "content-type": "application/pdf" }, PHOTO_MESSAGES.type], [text, { "content-type": "image/gif" }, PHOTO_MESSAGES.type], [JPG, { "content-type": "video/mp4" }, PHOTO_MESSAGES.type],
      [text, { "content-type": "image/png" }, PHOTO_MESSAGES.content], [PNG, { "content-type": "image/jpeg" }, PHOTO_MESSAGES.content],
      // Risk review 7: the right first bytes are not enough. Every one of these is a cut-off picture.
      [JPG.slice(0, 4), {}, PHOTO_MESSAGES.content], ...[JPG, PNG, WEBP].map((bytes, index): [Uint8Array, Record<string, string>, string] => [bytes.slice(0, -3), { "content-type": ["image/jpeg", "image/png", "image/webp"][index] }, PHOTO_MESSAGES.content]),
      [JPG, { "content-length": String(MAX_IMAGE_BYTES + 1) }, PHOTO_MESSAGES.tooLarge], [new Uint8Array(0), { "content-length": "0" }, PHOTO_MESSAGES.empty],
    ];
    for (const [bytes, headers, error] of refused) assert.deepEqual(await s.send("jo", "POST", bytes, headers), { status: 400, body: { error } });
    const large = new Uint8Array(MAX_IMAGE_BYTES + 1); large.set(JPG);
    assert.deepEqual(await s.send("jo", "POST", large, { "content-length": "100" }), { status: 400, body: { error: PHOTO_MESSAGES.tooLarge } }, "a wrong length does not get a large file in");
    assert.deepEqual([await s.image(), await s.stored()], [photo, files]);
    // The browser refuses the same before it sends anything.
    assert.deepEqual([photoProblem({ type: "image/webp", size: MAX_IMAGE_BYTES }), photoProblem({ type: "image/heic", size: 5 }), photoProblem({ type: "image/png", size: MAX_IMAGE_BYTES + 1 }), photoProblem({ type: "image/png", size: 0 })], ["", PHOTO_MESSAGES.type, PHOTO_MESSAGES.tooLarge, PHOTO_MESSAGES.empty]);
  } finally { await s.proxy.dispose(); }
});

test("a guardian changes and removes the photo of the child on screen only; nobody else can write one", async () => {
  const s = await world();
  try {
    assert.equal((await s.send("pat", "POST", JPG, { "x-fxp-child": "jo" })).status, 200);
    assert.equal((await s.send("pat", "POST", PNG, { "content-type": "image/png", "x-fxp-child": "jo" })).status, 200);
    assert.deepEqual([(await s.stored()).length, await s.image("pat"), await s.image("kit")], [1, null, null], "the child's photo, one file");
    assert.equal((await s.send("ola", "DELETE", undefined, { "x-fxp-child": "jo" })).status, 403, "two children and none picked");
    assert.equal((await s.send("pat", "DELETE", undefined, { "x-fxp-child": "kit" })).status, 409, "the page showed another child");
    assert.equal((await s.send(null, "DELETE")).status, 401);
    for (const who of ["nil", "admin-1", "rae", "clo"]) assert.equal((await s.send(who, "POST", JPG)).status, 403, who);
    assert.equal((await s.send("jo", "DELETE", undefined, { origin: "https://evil.test" })).status, 403);
    assert.equal((await s.stored()).length, 1);
    assert.equal((await s.send("pat", "DELETE", undefined, { "x-fxp-child": "jo" })).status, 200);
    assert.deepEqual([await s.photo(), await s.stored()], [null, []]);
  } finally { await s.proxy.dispose(); }
});

test("the photo's address answers the player, their guardians and staff who can open the player; everyone else is refused; it is never publicly cached", async () => {
  const s = await world();
  try {
    const { photo } = (await s.send("jo", "POST", JPG)).body as { photo: string };
    for (const who of ["jo", "pat", "ola", "admin-1", "rae", "cam"]) {
      const response = await s.open(who, photo);
      assert.deepEqual([response.status, response.headers.get("cache-control"), response.headers.get("x-content-type-options")], [200, "private, no-cache", "nosniff"], who);
    }
    for (const [who, status] of [[null, 401], ["par", 401], ["kit", 403], ["nil", 403], ["clo", 403], ["vic", 403], ["staff-1", 403]] as const) {
      const response = await s.open(who, photo);
      assert.equal(response.status, status, String(who)); assert.match(response.headers.get("content-type")!, /json/);
    }
    // An unchanged photo is not sent twice, but the access check still runs first.
    const etag = (await s.open("jo", photo)).headers.get("etag")!;
    assert.equal((await s.open("jo", photo, { "if-none-match": etag })).status, 304);
    assert.equal((await s.open("kit", photo, { "if-none-match": etag })).status, 403);
    // Staff unlink the guardian, or the account must still change its password: refused at the next request.
    await s.database.prepare("DELETE FROM parent_links WHERE parent_account_id = 'pat'").run();
    assert.equal((await s.open("pat", photo)).status, 403);
    // A replaced photo's address, and this file under another account's address, are nothing.
    await s.send("jo", "POST", PNG, { "content-type": "image/png" });
    const old = await s.open("jo", photo);
    assert.deepEqual([old.status, old.headers.get("cache-control")], [404, "private, no-store"]);
    assert.equal((await s.open("admin-1", photo.replace("/jo/", "/kit/"))).status, 404);
  } finally { await s.proxy.dispose(); }
});

test("a complete picture passes: baseline and progressive JPEG, with bytes after the end too; PNG; WebP", async () => {
  const s = await world();
  try {
    for (const [bytes, type] of [[JPG, "image/jpeg"], [PROGRESSIVE, "image/jpeg"], [new Uint8Array([...JPG, 0, 0, 1, 2]), "image/jpeg"], [PNG, "image/png"], [WEBP, "image/webp"]] as const) assert.equal((await s.send("jo", "POST", bytes, { "content-type": type })).status, 200, type);
  } finally { await s.proxy.dispose(); }
});

test("second risk review, structure: a picture with no size, a wrong start code or a cut-off end is refused, and the current photo and its file stay", async () => {
  const s = await world();
  try {
    const { photo } = (await s.send("jo", "POST", JPG)).body, files = await s.stored();
    const sof = JPG.findIndex((byte, at) => byte === 0xff && JPG[at + 1] === 0xc0), frame = [...WEBP.slice(20)], canvas = [0, 0, 0, 0, 7, 0, 0, 7, 0, 0];
    const refused: [string, string, Uint8Array][] = [
      ["webp", "one VP8 chunk of a single byte", webp(["VP8 ", [0]])], ["webp", "VP8 without its start code", patched(WEBP, { 23: [0, 0, 0] })],
      ["webp", "VP8 of no width", patched(WEBP, { 26: [0, 0] })], ["webp", "VP8 of no height", patched(WEBP, { 28: [0, 0] })], ["webp", "VP8 cut off, with a repaired RIFF size", webp(["VP8 ", frame.slice(0, 10)])],
      ["webp", "VP8L without its signature", webp(["VP8L", [0, 7, 192, 1, 0, 0]])], ["webp", "VP8L of a single byte", webp(["VP8L", [0x2f]])],
      ["webp", "VP8X with no picture", webp(["VP8X", canvas])], ["webp", "VP8X without its canvas size", webp(["VP8X", [0]], ["VP8 ", frame])], ["webp", "an animation with an empty frame", webp(["VP8X", canvas], ["ANMF", [0]])], ["webp", "a frame in a frame", webp(["VP8X", canvas], ["ANMF", [...Array<number>(16).fill(0), ...webp(["ANMF", [...Array<number>(16).fill(0), ...WEBP.slice(12)]]).slice(12)]])],
      ["webp", "cut off", WEBP.slice(0, -4)],
      ["png", "no width", patched(PNG, { 16: [0, 0, 0, 0] })], ["png", "no height", patched(PNG, { 20: [0, 0, 0, 0] })], ["png", "cut off", PNG.slice(0, -12)],
      ["jpeg", "no height", patched(JPG, { [sof + 5]: [0, 0] })], ["jpeg", "no width", patched(JPG, { [sof + 7]: [0, 0] })], ["jpeg", "a lossless frame (SOF3)", patched(JPG, { [sof + 1]: [0xc3] })], ["jpeg", "cut off", JPG.slice(0, -2)],
    ];
    for (const [type, label, bytes] of refused) {
      const { status, body } = await s.send("jo", "POST", bytes, { "content-type": `image/${type}` });
      assert.deepEqual([status, body, await s.image(), await s.stored()], [400, { error: PHOTO_MESSAGES.content }, photo, files], `${type}: ${label}`);
    }
    for (const [label, bytes] of [["VP8X with a VP8 picture", webp(["VP8X", canvas], ["VP8 ", frame])], ["an animation", webp(["VP8X", canvas], ["ANMF", [...Array<number>(16).fill(0), ...WEBP.slice(12)]])]] as const) assert.equal((await s.send("jo", "POST", bytes, { "content-type": "image/webp" })).status, 200, label);
  } finally { await s.proxy.dispose(); }
});

test("risk review 2: a failed database write keeps the old photo working and drops the new file; Remove deletes nothing", async () => {
  const s = await world();
  try {
    const { photo } = (await s.send("jo", "POST", JPG)).body as { photo: string }, before = await s.stored(), down = watched(s.database, async () => { throw new Error("D1 is down"); });
    for (const [method, error] of [["POST", PLAYER_PHOTO_COPY.saveFailed], ["DELETE", PLAYER_PHOTO_COPY.removeFailed]] as const) {
      const response = await quietly(() => changePlayerPhotoRoute(direct(method), { database: down, files: s.files }, USER));
      assert.deepEqual([await s.photo(), await s.stored(), (await s.open("jo", photo)).status], [photo, before, 200], method);
      assert.deepEqual(await reply(response), [503, { error }]);
    }
    // The write went through and only its answer was lost: the new photo is the photo, and its file stays.
    const lost = await quietly(() => changePlayerPhotoRoute(direct("POST"), { database: watched(s.database, async () => undefined, async () => { throw new Error("The answer was lost"); }), files: s.files }, USER));
    const now = (await s.photo())!;
    assert.deepEqual(await reply(lost), [200, { photo: now }]); assert.notEqual(now, photo);
    assert.deepEqual([await s.stored(), (await s.open("jo", now)).status], [[playerPhotoPrefix("jo") + playerPhotoFile("jo", now)], 200]);
    assert.equal((await changePlayerPhotoRoute(direct("POST"), { database: s.database, files: undefined }, USER)).status, 503);
  } finally { await s.proxy.dispose(); }
});

test("a file that cannot be deleted: a change still shows the new photo, a removal says so, and the next change or removal deletes what is left", async () => {
  const s = await world();
  try {
    const first = (await s.send("jo", "POST", JPG)).body.photo!;
    const failing = { put: s.files.put.bind(s.files), list: s.files.list.bind(s.files), delete: async () => { throw new Error("R2 is down"); } } as unknown as R2Bucket;
    assert.equal((await quietly(() => changePlayerPhotoRoute(direct("POST"), { database: s.database, files: failing }, USER))).status, 200);
    assert.deepEqual([(await s.open("jo", (await s.photo())!)).status, (await s.stored()).length, (await s.open("jo", first)).status, (await s.open("admin-1", first)).status], [200, 2, 404, 404], "the old file is still there, but its address is nothing");
    assert.deepEqual(await reply(await quietly(() => changePlayerPhotoRoute(direct("DELETE"), { database: s.database, files: failing }, USER))), [503, { error: PLAYER_PHOTO_COPY.fileLeft }]);
    assert.deepEqual([await s.photo(), (await s.stored()).length], [null, 2], "hidden, never an address of a deleted file");
    assert.equal((await s.send("jo", "DELETE")).status, 200); assert.deepEqual(await s.stored(), []);
  } finally { await s.proxy.dispose(); }
});

test("risk review 4: an address cleared or overwritten outside the portal (the Better Auth dashboard) leaves no file behind after the next change or removal", async () => {
  const s = await world();
  try {
    for (const image of [null, "https://example.test/face.jpg"]) for (const method of ["POST", "DELETE"] as const) {
      await s.send("jo", "POST", JPG); await s.database.prepare("UPDATE account SET image = ? WHERE id = 'jo'").bind(image).run();
      assert.equal(await s.photo(), null);
      assert.equal((await s.send("jo", method, method === "POST" ? PNG : undefined, method === "POST" ? { "content-type": "image/png" } : {})).status, 200);
      assert.deepEqual((await s.stored()).map(key => playerPhotoUrl("jo", key.split("/").pop()!)), [await s.photo()].filter(Boolean), `${image} ${method}`);
    }
  } finally { await s.proxy.dispose(); }
});

test("two requests at once: one wins, the other is told, and the photo on record always has its file", async () => {
  const s = await world();
  try {
    const sound = async (label: string) => { const photo = await s.photo(); assert.deepEqual(await s.stored(), photo ? [playerPhotoPrefix("jo") + playerPhotoFile("jo", photo)] : [], label); };
    /** `meanwhile` runs after the upload's file is stored and before its address is written. */
    const race = async (label: string, meanwhile: () => Promise<unknown>) => {
      const answer = await reply(await changePlayerPhotoRoute(direct("POST"), { database: watched(s.database, async () => { await meanwhile(); }), files: s.files }, USER));
      assert.deepEqual(answer, [409, { error: PLAYER_PHOTO_COPY.changed }], label); await sound(label);
    };
    const add = () => s.send("jo", "POST", WEBP, { "content-type": "image/webp" }), remove = () => s.send("jo", "DELETE");
    await race("first photo: another one", add);
    await race("another one", add);
    await race("a removal", remove);
    await race("no photo: another one, then its removal", async () => { await add(); await remove(); });
    await race("no photo: a removal", remove);
  } finally { await s.proxy.dispose(); }
});

test("second risk review, cleanup: an address that comes back to an older value cannot make another change delete the file on record", async () => {
  const s = await world();
  try {
    const upload = (database: D1Database, files: R2Bucket) => changePlayerPhotoRoute(direct("POST"), { database, files }, USER);
    // A stores its file and waits. B lists that file and writes B's address. Before B's cleanup, the dashboard clears the address and A writes: the address is NULL again, as A read it.
    const b = watched(s.database, async () => undefined, async () => { await s.database.prepare("UPDATE account SET image = NULL WHERE id = 'jo'").run(); aWrites(); await aDone; });
    let aWrites = () => undefined as void, aDone: Promise<void> = Promise.resolve();
    const turn = new Promise<void>(resolve => { aWrites = resolve; });
    let bStatus = 0, finished = () => undefined as void;
    aDone = new Promise<void>(resolve => { finished = resolve; });
    let running: Promise<void> | undefined;
    const a = watched(s.database, async () => { running = upload(b, s.files).then(response => { bStatus = response.status; }); await turn; }, async () => { finished(); });
    const [status, body] = await reply(await upload(a, s.files)) as [number, { photo: string }];
    await running;
    assert.deepEqual([status, bStatus, await s.photo()], [200, 200, body.photo]);
    assert.equal((await s.open("jo", body.photo)).status, 200, "the photo on record has its file");
  } finally { await s.proxy.dispose(); }
});

/** The 15-minute cron, `minutes` from now. */
const cron = (database: D1Database, files: R2Bucket, minutes: number) => quietly(() => runScheduledJobs({ database, files, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => Date.now() + minutes * 60_000 })) as Promise<{ photosSwept?: number }>;

test("second risk review, sweep: the cron deletes a file nothing points to after an hour, and keeps a younger one and the photo on record", async () => {
  const s = await world();
  try {
    await s.send("jo", "POST", JPG); await s.send("kit", "POST", JPG);
    // The change went through, but the old file could not be deleted.
    const failing = { put: s.files.put.bind(s.files), list: s.files.list.bind(s.files), delete: async () => { throw new Error("R2 is down"); } } as unknown as R2Bucket;
    assert.equal((await quietly(() => changePlayerPhotoRoute(direct("POST"), { database: s.database, files: failing }, USER))).status, 200);
    await s.files.put(`${playerPhotoPrefix("gone")}${"a".repeat(32)}.jpg`, JPG); await s.files.put("submissions/sub-jo/receipt.jpg", JPG);
    const kit = await s.stored("kit"), now = playerPhotoPrefix("jo") + playerPhotoFile("jo", await s.photo());
    assert.deepEqual([(await cron(s.database, s.files, 59)).photosSwept, (await s.stored()).length, (await s.stored("gone")).length], [0, 2, 1], "younger than an hour: an upload may still be on its way");
    const lines: string[] = [], log = console.error; console.error = line => { lines.push(String(line)); };
    try { assert.equal((await runScheduledJobs({ database: s.database, files: failing, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: "UTC", now: () => Date.now() + 61 * 60_000 }) as { photosSwept?: number }).photosSwept, undefined); } finally { console.error = log; }
    assert.ok(lines.includes('{"event":"player_photo_sweep_failed"}'), "a failed sweep is logged with no id, and the other jobs' counts are still answered"); assert.doesNotMatch(lines.join(), /player-photos|jo@|"jo"/);
    assert.deepEqual([(await cron(s.database, s.files, 61)).photosSwept, await s.stored(), await s.stored("gone"), await s.stored("kit")], [2, [now], [], kit]);
    assert.deepEqual([(await cron(s.database, s.files, 61)).photosSwept, (await s.open("jo", (await s.photo())!)).status, !!(await s.files.head("submissions/sub-jo/receipt.jpg"))], [0, 200, true], "a second run deletes nothing");
  } finally { await s.proxy.dispose(); }
});

test("second risk review, sweep: every file of a disabled account goes, however new, and its address with it", async () => {
  const s = await world();
  try {
    await s.send("jo", "POST", JPG); const kit = await s.stored("kit");
    await s.database.prepare("UPDATE account SET status = 'disabled' WHERE id = 'jo'").run();
    assert.deepEqual([(await cron(s.database, s.files, 0)).photosSwept, await s.stored(), await s.photo(), await s.stored("kit")], [1, [], null, kit], "no address of a deleted file, should the account open again");
  } finally { await s.proxy.dispose(); }
});

test("risk review 3: a player completed while the upload or the removal is on its way is refused, as a completed player is", async () => {
  const s = await world();
  try {
    await contactRow(s.database, "skipped-jo", "jo@example.test");
    const { photo } = (await s.send("jo", "POST", JPG)).body, before = await s.stored();
    const set = (status: string) => s.database.prepare("UPDATE player_contacts SET status = ? WHERE contact_id = 'skipped-jo'").bind(status).run();
    // The body arrives only after an admin marked the player Completed.
    const late = new ReadableStream({ async pull(controller) { await set("completed"); controller.enqueue(PNG); controller.close(); } }, { highWaterMark: 0 });
    const refused = [[409, "completed"], photo, before];
    const check = async (response: Response) => { const [status, body] = await reply(response) as [number, { readOnly?: string }]; assert.deepEqual([[status, body.readOnly], await s.photo(), await s.stored()], refused); };
    await check(await changePlayerPhotoRoute(direct("POST", late), { database: s.database, files: s.files }, USER));
    await set("active"); await check(await changePlayerPhotoRoute(direct("DELETE"), { database: watched(s.database, async () => { await set("completed"); }), files: s.files }, USER));
    await set("active"); assert.equal((await s.send("jo", "DELETE")).status, 200, "active again");
  } finally { await s.proxy.dispose(); }
});

test("risk review 5: staff get the photo only of a player whose page they can open", async () => {
  const s = await world();
  try {
    const { photo } = (await s.send("jo", "POST", JPG)).body as { photo: string }, codes = async () => [(await s.open("rae", photo)).status, (await s.open("admin-1", photo)).status];
    assert.deepEqual(await codes(), [200, 200]);
    await s.database.prepare("UPDATE onboarding_submissions SET status = 'pending_review', flow_version = 1 WHERE id = 'sub-jo'").run();
    assert.deepEqual(await quietly(codes), [403, 403], "the contact has no page: not found for staff");
    await s.database.prepare("DELETE FROM onboarding_submissions WHERE id = 'sub-jo'").run();
    assert.deepEqual(await quietly(codes), [403, 403], "no contact and no registration");
    assert.deepEqual([(await s.open("jo", photo)).status, (await s.open("pat", photo)).status], [200, 200]);
  } finally { await s.proxy.dispose(); }
});

test("risk review 6: the staff header's photo is the contact's own player, never the newest registration's on a shared contact", async () => {
  const s = await world(), { database } = s;
  try {
    const { photo } = (await s.send("jo", "POST", JPG)).body;
    assert.equal(await contactPlayerPhoto(database, "skipped-jo", "jo@example.test"), photo, "a player with no login link: the contact is theirs");
    // The sibling was imported (own email, no login), then Jo's newest registration was matched to the sibling's contact by the guardian.
    await contactRow(database, "skipped-sibling", "sibling@example.test"); await register(database, "sub-jo-2", "jo", "skipped-sibling", "2026-12-20T00:00:00Z");
    assert.equal((await adminStage(database, "skipped-sibling"))?.accountId, "jo", "the stage card's fallback");
    assert.equal(await contactPlayerPhoto(database, "skipped-sibling", "jo@example.test"), null, "initials");
    // The sibling gets a login: still not Jo's photo, then their own.
    await database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('kit', 'skipped-sibling', 'test')").run();
    assert.equal(await contactPlayerPhoto(database, "skipped-sibling", "jo@example.test"), null);
    const own = (await s.send("kit", "POST", JPG)).body.photo;
    assert.deepEqual([await contactPlayerPhoto(database, "skipped-sibling", "jo@example.test"), await contactPlayerPhoto(database, "nobody", "jo@example.test")], [own, null]);
    const page = readFileSync("src/app/(app)/players/[id]/page.tsx", "utf8");
    assert.match(page, /const photo = await contactPlayerPhoto\(await db\(\), contactId, detail\.player\.email\);/); assert.doesNotMatch(page, /readPlayerPhoto/);
  } finally { await s.proxy.dispose(); }
});

test("second risk review, ownership: a contact with no copy in D1 is the player's only by login link or by the email its page shows, never because their registration is the only one", async () => {
  const s = await world(), { database } = s, contact = "SiblingContact000001", ghl = fakeGhl([person(contact, "Sam", "Hale", { email: "sam@example.test" })]), off = globalThis.fetch;
  globalThis.fetch = ghlFetch(ghl);
  try {
    // Jo's old registration was matched to Sam's GHL contact by the guardian's phone. Sam has no login and no registration, and the contact is not in D1.
    await database.prepare("DELETE FROM onboarding_submissions").run(); await register(database, "sub-old", "jo", contact);
    const { photo } = (await s.send("jo", "POST", JPG)).body as { photo: string };
    const page = async () => {
      const shown = (await withBindings(database, s.files, async () => playerPageProfile(await ghlConfig(), database, contact)))!.player.email;
      return [await contactPlayerPhoto(database, contact, shown), (await s.open("admin-1", photo)).status, (await s.open("rae", photo)).status];
    };
    assert.deepEqual(await page(), [null, 403, 403], "Sam's page: initials, and no photo of Jo through it");
    ghl.contacts[0].email = ""; assert.deepEqual(await page(), [null, 403, 403], "no email proves nothing");
    ghl.contacts[0].email = " JO@example.test"; assert.deepEqual(await page(), [photo, 200, 200], "the page shows Jo's own email");
    // The login link decides over the email: Sam's, then Jo's.
    await database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('kit', ?, 'test')").bind(contact).run();
    assert.deepEqual(await page(), [null, 403, 403]);
    ghl.contacts[0].email = "sam@example.test"; await database.prepare("UPDATE player_account_contacts SET account_id = 'jo'").run();
    assert.deepEqual(await page(), [photo, 200, 200]);
  } finally { globalThis.fetch = off; await s.proxy.dispose(); }
});

test("only this account's own photo address counts: any other text in account.image shows the fallback", async () => {
  const file = `${"a".repeat(32)}.jpg`;
  assert.equal(playerPhotoFile("jo", playerPhotoUrl("jo", file)), file);
  for (const image of [null, undefined, "", file, playerPhotoUrl("kit", file), `https://example.test${playerPhotoUrl("jo", file)}`, "/api/player-photos/jo/../kit/x.jpg", `/api/player-photos/jo/x/${file}`]) assert.equal(playerPhotoFile("jo", image), null, String(image));
  const s = await world();
  try {
    await s.database.prepare("UPDATE account SET image = 'https://example.test/face.jpg' WHERE id = 'jo'").run();
    assert.equal(await readPlayerPhoto(s.database, "jo"), null);
    assert.equal((await s.send("jo", "POST", JPG)).status, 200, "and a real photo can replace it");
    assert.equal(await quietly(() => readPlayerPhoto({ prepare: () => { throw new Error("D1 is down"); } } as unknown as D1Database, "jo")), null);
  } finally { await s.proxy.dispose(); }
});

test("clubs never see it: the player's own club card and the public one keep the CV photo rules", async () => {
  const s = await world(), cvPhoto = `${"c".repeat(32)}.jpg`;
  try {
    await s.database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES ('jo', 'c-jo', '2026-12-31', 'test')").run(); await s.database.prepare("DELETE FROM onboarding_submissions").run();
    await s.send("jo", "POST", JPG);
    const card = (audience: "player" | "public") => clubCard(s.database, { contactId: "c-jo", audience, accountId: audience === "player" ? "jo" : undefined });
    assert.deepEqual([(await card("player")).photoUrl, (await card("public")).photoUrl], [null, null], "no CV photo: the silhouette, not the profile photo");
    await s.database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, updated_at) VALUES ('c-jo', ?, 1, '2026-12-31')").bind(JSON.stringify({ ...emptyCvAnswers(), photoFileId: cvPhoto })).run();
    assert.deepEqual([(await card("player")).photoUrl, (await card("public")).photoUrl], [`/api/player/cv/photo/${cvPhoto}`, "/card/c-jo/photo"]);
  } finally { await s.proxy.dispose(); }
});

test("the live Home shows the initials beside the greeting without a photo; Me's row has Add, or Change and Remove, and none of them when read only", () => {
  const home = { greeting: "Good morning", name: "JORDAN", status: null, unpaidLine: null, oneThing: null, window: null, opportunities: null, result: null } as never;
  assert.match(renderToStaticMarkup(createElement(PaidHomeView, { home, header: { avatar: createElement(Avatar, { name: "Jordan Hale", decorative: true }) } })), /aria-hidden="true">JH<\/span><div class="ds-home-header__text">/);
  const row = (props: { photo: string | null; locked?: string }) => renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as never }, createElement(ConfirmProvider, null, createElement(PlayerPhotoRow, { name: "Jordan Hale", ...props }))));
  const labels = (html: string) => [...html.matchAll(/<button[^>]*>(?:<svg.*?<\/svg>)?([^<]+)</g)].map(match => match[1].trim());
  assert.deepEqual(labels(row({ photo: null })), ["Add photo"]); assert.match(row({ photo: null }), />JH</);
  assert.deepEqual(labels(row({ photo: "/p.jpg" })), ["Change", "Remove"]);
  const locked = row({ photo: "/p.jpg", locked: "Your membership is completed." });
  assert.deepEqual(labels(locked), []); assert.doesNotMatch(locked, /<input/); assert.match(locked, /Your membership is completed\./);
});
