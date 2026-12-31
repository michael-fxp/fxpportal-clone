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
import { changePlayerPhotoRoute, readPlayerPhoto } from "../src/server/player-photo";
import { identitySection } from "../src/server/shell-sections";
import { ORIGIN, cookieFor, importWorld, withBindings } from "./player-import-fixtures";

/*
 * Issue #906: the player portal shows the player's own photo, else the gold silhouette (card face) or initials (round avatars), never a drawn Lorelei face. The real route
 * handlers run with real sessions on a local D1 and R2; the pictures are a few bytes with the right signature.
 */
Object.assign(globalThis, { React });
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = (async () => { throw new Error("Network is off in tests."); }) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 1]);
const WEBP = new Uint8Array([...new TextEncoder().encode("RIFF"), 4, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")]);

/** Jo and Kit are players. Pat is Jo's guardian; Ola has both; Nil has nobody. Rae and Cam are staff with a hub that opens a player's page, Vic has the editors' hub. */
async function world() {
  const made = await importWorld(), { database, files } = made;
  for (const [id, role] of [["jo", "player"], ["kit", "player"], ["pat", "parent"], ["ola", "parent"], ["nil", "parent"], ["rae", "staff"], ["cam", "staff"], ["vic", "staff"], ["clo", "closer"], ["par", "partner"]]) {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,0,0)").bind(id, id === "jo" ? "Jordan Hale" : id, `${id}@example.test`, role).run();
  }
  for (const [parent, child] of [["pat", "jo"], ["ola", "jo"], ["ola", "kit"]]) await database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES (?, ?)").bind(parent, child).run();
  for (const [id, hub] of [["rae", "recruitment"], ["cam", "creatives"], ["vic", "highlight_editors"]]) await database.prepare("INSERT INTO user_hub_access(user_id,hub) VALUES (?,?)").bind(id, hub).run();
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
  return { ...made, send, open, stored, image };
}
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
  const readers = sources("src").filter(path => /readPlayerPhoto|playerPhotoUrl|playerPhotoFile/.test(readFileSync(path, "utf8"))).map(path => path.replaceAll("\\", "/")).sort();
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
    assert.deepEqual([await s.image(), await s.stored(), (await s.open("jo", last)).status], [null, [], 404]);
  } finally { await s.proxy.dispose(); }
});

test("another type, a file over 10 MB, an empty file and a file that is not an image are refused with the reason, and the current photo stays", async () => {
  const s = await world();
  try {
    const { photo } = (await s.send("jo", "POST", JPG)).body, files = await s.stored(), text = new TextEncoder().encode("this is not a picture");
    const refused: [Uint8Array, Record<string, string>, string][] = [
      [text, { "content-type": "application/pdf" }, PHOTO_MESSAGES.type], [text, { "content-type": "image/gif" }, PHOTO_MESSAGES.type], [JPG, { "content-type": "video/mp4" }, PHOTO_MESSAGES.type],
      [text, { "content-type": "image/png" }, PHOTO_MESSAGES.content], [PNG, { "content-type": "image/jpeg" }, PHOTO_MESSAGES.content],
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
    assert.deepEqual([await s.image(), await s.stored()], [null, []]);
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

test("a file that cannot be deleted, or a photo changed meanwhile, leaves the current photo and no stray file", async () => {
  const s = await world();
  try {
    const { photo } = (await s.send("jo", "POST", JPG)).body as { photo: string }, before = await s.stored();
    const user = { id: "jo", name: "Jordan Hale", role: "player", status: "active", mustChangePassword: false, actorId: "jo" } as never;
    const request = (method: string) => new Request(`${ORIGIN}/api/player/photo`, { method, headers: { host: "portal.test", origin: ORIGIN, ...(method === "POST" ? { "content-type": "image/png", "content-length": String(PNG.byteLength) } : {}) }, body: method === "POST" ? PNG : undefined });
    const failing = { put: s.files.put.bind(s.files), delete: async (key: string) => { if (before.includes(key)) throw new Error("R2 is down"); await s.files.delete(key); } } as unknown as R2Bucket;
    for (const [method, error] of [["POST", PLAYER_PHOTO_COPY.saveFailed], ["DELETE", PLAYER_PHOTO_COPY.removeFailed]]) {
      const response = await changePlayerPhotoRoute(request(method), { database: s.database, files: failing }, user);
      assert.deepEqual([response.status, await response.json()], [503, { error }]);
      assert.deepEqual([await s.image(), await s.stored()], [photo, before], method);
    }
    assert.equal((await changePlayerPhotoRoute(request("POST"), { database: s.database, files: undefined }, user)).status, 503);
    // Another tab saves while this upload is being stored: the other one stays, this one leaves no file.
    let other = "";
    const racing = { delete: s.files.delete.bind(s.files), put: async (...args: Parameters<R2Bucket["put"]>) => { other = (await s.send("jo", "POST", WEBP, { "content-type": "image/webp" })).body.photo!; return s.files.put(...args); } } as unknown as R2Bucket;
    const lost = await changePlayerPhotoRoute(request("POST"), { database: s.database, files: racing }, user);
    assert.deepEqual([lost.status, await lost.json()], [409, { error: PLAYER_PHOTO_COPY.changed }]);
    assert.deepEqual([await s.image(), await s.stored()], [other, [playerPhotoPrefix("jo") + playerPhotoFile("jo", other)]]);
  } finally { await s.proxy.dispose(); }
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
    await s.database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_at, created_by) VALUES ('jo', 'c-jo', '2026-12-31', 'test')").run();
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
