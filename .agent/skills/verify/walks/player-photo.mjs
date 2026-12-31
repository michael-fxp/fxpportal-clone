#!/usr/bin/env node
// The player's profile photo and the end of the Lorelei faces in the player portal (#906), on the local server: every fallback, add, change, remove, the refusals, a guardian, a completed
// player, who may open the photo, the pages for clubs, Anonymise and the staff screens.
//   mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3100
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/player-photo.mjs
// Local only (the players' contacts are `skipped-` ones, which the portal reads from D1 alone). By SQL it adds players, a guardian, staff, a closer and a partner (all made up, prefix verify906) and gives two seed players a closer; it puts a drawn
// CV photo and profile photo in the local file store. It removes its rows and files again. All pictures are drawn here, none shows a person.
import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { ADMIN_EMAIL, PORTAL, adminPassword, capture, evidenceDir, open, playwright, readState, settle, signIn, stateDir } from "../scripts/lib.mjs";

const out = evidenceDir("player-photo-906"), results = [], began = Date.now(), WRANGLER = join(PORTAL, "node_modules/.bin/wrangler"), STATE = join(PORTAL, ".wrangler/state/v3");
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(3)}s ${ok ? "PASS" : "FAIL"} ${name}${detail !== "" ? ` (${detail})` : ""}`); };
const wrangler = async args => { try { return (await promisify(execFile)(WRANGLER, args, { cwd: PORTAL, encoding: "utf8", maxBuffer: 1e8 })).stdout; } catch (error) { throw new Error(`wrangler ${args[0]} failed: ${String(error.stdout).slice(0, 400)}${String(error.stderr).slice(0, 400)}`); } };
const sql = async text => JSON.parse(await wrangler(["d1", "execute", "portal-db-local", "--local", "--json", "--command", text])).flatMap(part => part.results ?? []);
/** SELECTs while the pages work: read only and in this process (a second wrangler beside the server can make the server's own write fail). */
const read = (dir, text) => {
  const folder = join(STATE, dir), file = existsSync(folder) && readdirSync(folder).find(name => /^[0-9a-f]+\.sqlite$/.test(name));
  if (!file) return [];
  const database = new DatabaseSync(join(folder, file), { readOnly: true }); try { return database.prepare(text).all(); } finally { database.close(); }
};
/** The address of the photo on record, or null (a removal leaves `removed:<random>` in the column). */
const image = id => { const value = read("d1/miniflare-D1DatabaseObject", `SELECT image FROM account WHERE id = '${id}'`)[0]?.image ?? null; return value?.startsWith("/api/player-photos/") ? value : null; };
const files = id => read("r2/miniflare-R2BucketObject", `SELECT key FROM _mf_objects WHERE key LIKE 'player-photos/${id}/%'`).map(row => row.key);
/** Deletes this walk's files from the local store: SQL alone leaves them, and the next run would count them. */
const clearFiles = async () => { for (const { key } of read("r2/miniflare-R2BucketObject", `SELECT key FROM _mf_objects WHERE key LIKE '%verify906%' OR key LIKE 'player-photos/${PRELIVE}/%'`)) await wrangler(["r2", "object", "delete", `portal-files/${key}`, "--local"]); };
const fileOf = url => url?.replace("/api/", "") ?? "";

const AT = new Date(Date.now() - 900 * 3_600_000).toISOString(), CV_PHOTO = `${"c".repeat(32)}.png`, LIVE = "verify906-live", CONTACT = `skipped-${LIVE}`, GATED = "seed-sub-proof-uploaded", GATED_PHOTO = "seed-sub-card-requested", PRESET = `${"d".repeat(32)}.webp`, PRELIVE = "seed-pay-funds_received";
const CLEAN = `DELETE FROM deletion_request_events WHERE request_id LIKE 'verify906%'; DELETE FROM deletion_requests WHERE id LIKE 'verify906%'; DELETE FROM notifications WHERE account_id LIKE 'verify906%'; DELETE FROM partners WHERE id LIKE 'verify906%';
  DELETE FROM player_cvs WHERE contact_id LIKE '%verify906%'; DELETE FROM player_cv_answers WHERE contact_id LIKE '%verify906%'; DELETE FROM parent_links WHERE parent_account_id LIKE 'verify906%'; DELETE FROM player_account_contacts WHERE account_id LIKE 'verify906%'; DELETE FROM player_contacts WHERE contact_id LIKE '%verify906%';
  UPDATE onboarding_submissions SET submitted_by_user_id = (SELECT id FROM account WHERE email = '${ADMIN_EMAIL}') WHERE id IN ('${GATED}','${GATED_PHOTO}'); UPDATE account SET image = NULL WHERE id = '${PRELIVE}'; DELETE FROM user_hub_access WHERE user_id LIKE 'verify906%'; DELETE FROM session WHERE userId LIKE 'verify906%'; DELETE FROM credential WHERE userId LIKE 'verify906%';
  DELETE FROM plan_events WHERE submission_id LIKE 'verify906%'; DELETE FROM onboarding_submissions WHERE id LIKE 'verify906%'; DELETE FROM audit_events WHERE actor_user_id LIKE 'verify906%' OR affected_user_id LIKE 'verify906%'; DELETE FROM account WHERE id LIKE 'verify906%'`;
const account = (id, name, kind) => `INSERT INTO account(id, name, email, role, status, emailVerified, password_reset_required, must_change_password) VALUES ('${id}','${name}','${id}@example.test','${kind}','active',1,0,0);
  INSERT INTO credential(id, accountId, providerId, userId, password) SELECT '${id}','${id}','credential','${id}', password FROM credential WHERE userId = (SELECT id FROM account WHERE email = '${ADMIN_EMAIL}') AND providerId = 'credential'`;
const player = (id, name, status = "active") => `${account(id, name, "player")}; INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,migrated_live_at,ghl_status,list_json)
  VALUES ('skipped-${id}','${name.split(" ")[0]}','${name.split(" ")[1]}','${id}@example.test','${status}','import','${AT}','${AT}','${AT}','${status}','{"level":"Semi Pro"}'); INSERT INTO player_account_contacts(account_id,contact_id,created_by) VALUES ('${id}','skipped-${id}','verify906');
  INSERT INTO onboarding_submissions(id, status, files_json, answers_json, player_email, submitted_at, ghl_contact_id, player_account_id, flow_version) VALUES ('${id}','approved','[]','{"firstName":"${name.split(" ")[0]}","lastName":"${name.split(" ")[1]}"}','${id}@example.test','${AT}','skipped-${id}','${id}',1)`;
const answers = JSON.stringify({ name: "Jordan Hale", position: "ST", aboutMe: "", personal: { dob: "2005-03-01", pob: "", passport: "Brazil", currentClub: "", height: "", weight: "", foot: "" }, contact: { phone: "", email: "" }, stats: { season: "", appearances: "", goals: "", assists: "" },
  clubs: [{ name: "", country: "", years: "" }], languages: [{ name: "", level: null }], achievementTitle: "", achievements: [], references: [], photoFileId: CV_PHOTO });

/** Flat pictures with a big word on them, so a screenshot shows which one it is. */
async function draw() {
  const browser = await playwright().chromium.launch(), page = await browser.newPage();
  const one = async (word, colour, mime) => Buffer.from((await page.evaluate(([word, colour, mime]) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 600 }), pen = canvas.getContext("2d");
    pen.fillStyle = colour; pen.fillRect(0, 0, 600, 600); pen.fillStyle = "#fff"; pen.font = "bold 190px sans-serif"; pen.textAlign = "center"; pen.fillText(word, 300, 370); return canvas.toDataURL(mime).split(",")[1];
  }, [word, colour, mime])), "base64");
  const made = { jpg: await one("ONE", "#b3261e", "image/jpeg"), png: await one("TWO", "#1e5fb3", "image/png"), webp: await one("SIX", "#1e8a4a", "image/webp"), cv: await one("CV", "#7a3fb0", "image/png") };
  await browser.close(); return made;
}
const pictures = await draw(), cvFile = join(tmpdir(), "verify906-cv.png");
const upload = { jpg: { name: "one.jpg", mimeType: "image/jpeg", buffer: pictures.jpg }, png: { name: "two.png", mimeType: "image/png", buffer: pictures.png }, webp: { name: "six.webp", mimeType: "image/webp", buffer: pictures.webp },
  gif: { name: "moving.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") }, pdf: { name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") }, fake: { name: "fake.png", mimeType: "image/png", buffer: Buffer.from("this is not a picture") },
  cut: { name: "cut.jpg", mimeType: "image/jpeg", buffer: pictures.jpg.subarray(0, pictures.jpg.length - 40) },
  large: { name: "large.jpg", mimeType: "image/jpeg", buffer: Buffer.concat([pictures.jpg, Buffer.alloc(10 * 1024 * 1024)]) } };

writeFileSync(cvFile, pictures.cv);
const store = (key, file, type) => wrangler(["r2", "object", "put", `portal-files/${key}`, "--local", "--content-type", type, "--file", file]);
await clearFiles(); await store(`cvs/${CONTACT}/answers-photo-${CV_PHOTO}`, cvFile, "image/png"); writeFileSync(cvFile, pictures.webp); await store(`player-photos/verify906-done/${PRESET}`, cvFile, "image/webp"); rmSync(cvFile);
await sql(`${CLEAN}; ${player(LIVE, "Jordan Hale")}; ${player("verify906-other", "Kit Other")}; ${player("verify906-child", "Gil Child")}; ${player("verify906-done", "Dan Done", "completed")}; UPDATE account SET image = '/api/player-photos/verify906-done/${PRESET}' WHERE id = 'verify906-done'; ${player("verify906-anon", "Ana Nomis")};
  INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,added_by,created_at,updated_at,list_json) VALUES ('skipped-verify906-sibling','Sam','Hale','verify906-sibling@example.test','active','import','${AT}','${AT}','{}');
  INSERT INTO onboarding_submissions(id, status, files_json, answers_json, player_email, submitted_at, ghl_contact_id, player_account_id, flow_version) VALUES ('verify906-shared','approved','[]','{"firstName":"Sam","lastName":"Hale"}','${LIVE}@example.test','${AT.replace(/^\d{4}-\d\d-\d\d/, "2026-01-01")}','skipped-verify906-sibling','${LIVE}',1);
  ${account("verify906-guardian", "Gwen Guardian", "parent")}; INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('verify906-guardian','verify906-child');
  ${account("verify906-recruit", "Rae Recruit", "staff")}; ${account("verify906-editor", "Vic Editor", "staff")}; INSERT INTO user_hub_access(user_id, hub) VALUES ('verify906-recruit','recruitment'), ('verify906-editor','highlight_editors');
  ${account("verify906-closer", "Cole Closer", "closer")}; UPDATE onboarding_submissions SET submitted_by_user_id = 'verify906-closer' WHERE id = '${GATED}';
  ${account("verify906-pictured", "Pia Pictured", "closer")}; UPDATE account SET image = '/icon.png' WHERE id = 'verify906-pictured'; UPDATE onboarding_submissions SET submitted_by_user_id = 'verify906-pictured' WHERE id = '${GATED_PHOTO}';
  ${account("verify906-partner", "Pat Partner", "partner")}; INSERT INTO partners(id, name, account_id, created_at, created_by, updated_at, updated_by) VALUES ('verify906-partner','Verify Placement','verify906-partner','${AT}','x','${AT}','x');
  INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('${CONTACT}','${LIVE}','Jordan Hale','own','approved','cv/${CONTACT}/cv.pdf','cv.pdf','${AT}','${AT}');
  INSERT INTO player_cv_answers(contact_id,answers,submitted_answers,portal_flow,updated_at) VALUES ('${CONTACT}','${answers}','${answers}',1,'${AT}');
  INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('verify906-request','verify906-anon','open','${AT}')`);

const sessions = [], jars = {}, mail = who => who === "admin" ? ADMIN_EMAIL : who.startsWith("pay-") ? `${who}@example.test` : `verify906-${who}@example.test`;
/** A page signed in as this account (null: signed out). Each account signs in once, for the sign-in limit; its other pages share the cookies. */
const as = async (who, width = 390) => {
  const session = await open({ width }); sessions.push(session); session.page.setDefaultTimeout(20_000); session.log.as = who ?? "signed out";
  if (who) { jars[who] ??= signIn(session.context, session.base, { email: mail(who), password: adminPassword() }).then(() => session.context.cookies()); await session.context.addCookies(await jars[who]); }
  return session;
};
/** The step pages write their own address, which can cancel a load that starts at that moment: that one error is tried once more. */
const visit = async (session, path) => { await session.page.goto(path).catch(error => { if (!/ERR_ABORTED/.test(error.message)) throw error; return session.page.goto(path); }); await settle(session.page); };
const shot = (session, name, options) => capture(session, join(out, name), options);
const until = async check => { for (const end = Date.now() + 15_000; Date.now() < end;) { if (await Promise.resolve().then(check).catch(() => false)) return true; await new Promise(done => setTimeout(done, 150)); } return false; };
/** The drawn faces are inline SVG data addresses. True when one is on the page. */
const lorelei = session => session.page.evaluate(() => [...document.querySelectorAll("img")].some(img => img.src.startsWith("data:image/svg")) || /background[^;]*data:image\/svg/.test(document.querySelector("[class*=avatar]")?.getAttribute("style") ?? ""));
const noFace = async (session, paths) => { const found = []; for (const path of paths) { await visit(session, path); if (await lorelei(session)) found.push(path); } return found; };
/** True when this address is drawn on the page (loaded, not a broken image). */
const shows = (session, url, scope = "body") => session.page.locator(`${scope} img[src="${url}"]`).first().evaluate(img => img.complete && img.naturalWidth > 0).catch(() => false);
const status = (session, url) => session.context.request.get(url, { maxRedirects: 0 });
const row = session => session.page.locator(".fxp-item", { hasText: "Profile photo" }).first();
const notice = session => session.page.locator(".fxp-action-stack", { hasText: "Profile photo" }).first();
const pick = async (session, file) => { const chooser = session.page.waitForEvent("filechooser"); await row(session).getByRole("button", { name: /Add photo|Change/ }).click(); await (await chooser).setFiles(file); };
const says = (session, text) => until(async () => (await notice(session).innerText()).includes(text));
const PRIVATE = "private, no-cache";
const stage = async (name, work) => { try { await work(); } catch (error) { expect(`${name} ran to its end`, false, String(error.message).slice(0, 300)); } };

/** A live player: the initials, each refusal, add, change, who may open it, the club pages, remove. */
async function live() {
  const me = await as("live"), id = LIVE, greeting = ".ds-home-header .ds-avatar";
  await visit(me, "/player/home");
  expect("AC6 AC7 live Home shows JH beside the greeting, with a CV photo on file", (await me.page.locator(greeting).innerText()).trim() === "JH" && await me.page.locator(`${greeting} img`).count() === 0);
  await shot(me, "live-1-home-initials");
  await visit(me, "/player/profile"); const cvUrl = `/api/player/cv/photo/${CV_PHOTO}`;
  expect("AC24 the club card on Me shows the CV photo", await until(() => shows(me, cvUrl, ".ds-club-card")));
  for (const [name, file, text] of [["AC13 a GIF", upload.gif, "JPG"], ["AC13 a PDF", upload.pdf, "JPG"], ["AC14 over 10 MB", upload.large, "10 MB"], ["AC15 not an image", upload.fake, "content"], ["AC15 a cut-off JPEG", upload.cut, "content"]]) {
    await pick(me, file); const alert = notice(me).getByRole("alert").filter({ hasText: text }); await alert.first().waitFor(); const said = (await alert.first().innerText()).trim();
    const [box, button] = [await alert.first().boundingBox(), await row(me).getByRole("button").first().boundingBox()];
    expect(`${name} is refused under the button, nothing is saved`, said.includes(text) && said.length > 10 && box.y > button.y + button.height - 1 && image(id) === null && files(id).length === 0, said);
    if (name.startsWith("AC14") || name.startsWith("AC15")) { await alert.first().scrollIntoViewIfNeeded(); await shot(me, `live-2-refused-${name.slice(0, 4)}`); }
  }
  let before = null;
  for (const [step, file] of [["AC10 add a JPG", upload.jpg], ["AC10 AC16 change to a PNG", upload.png], ["AC10 AC16 change to a WebP", upload.webp]]) {
    const marker = await me.page.evaluate(() => (window.verify906 = Math.random())); await pick(me, file);
    const saved = await until(() => image(id) !== before && image(id)), now = image(id);
    expect(`${step}: Me shows it without a reload`, saved && await until(() => shows(me, now, ".fxp-item")) && await me.page.evaluate(() => window.verify906) === marker);
    expect(`${step}: storage holds this one file only`, files(id).length === 1 && files(id)[0] === fileOf(now), files(id).length);
    if (before) expect("AC16 the old address answers 404", (await status(me, before)).status() === 404);
    before = now; await row(me).scrollIntoViewIfNeeded(); await shot(me, `live-3-me-${file.name.split(".")[0]}`);
  }
  expect("AC24 the club card on Me still shows the CV photo only", await shows(me, cvUrl, ".ds-club-card") && await me.page.locator(`.ds-club-card img[src="${before}"]`).count() === 0);
  await visit(me, "/player/home"); expect("AC11 AC16 after a load Home shows the new photo", await until(() => shows(me, before, ".ds-home-header"))); await shot(me, "live-4-home-photo");
  const [admin, recruit, editor, other, closer, partner, out0, guest] = await Promise.all([as("admin", 1280), as("recruit", 1280), as("editor", 1280), as("other"), as("closer", 1280), as("partner", 1280), as(null), as(null, 1280)]);
  const codes = {}; for (const [who, session] of Object.entries({ self: me, admin, recruit, editor, other, closer, partner, signedOut: out0 })) { const answer = await status(session, before); codes[who] = `${answer.status()} ${answer.headers()["cache-control"]}`; }
  expect("AC21 the player and staff who open players get it", ["self", "admin", "recruit"].every(who => codes[who].startsWith("200")), JSON.stringify(codes));
  expect("AC22 signed-out, another player, a partner, a closer and staff without the hub do not", ["other", "partner", "signedOut", "closer", "editor"].every(who => /^40[13] /.test(codes[who])));
  expect("AC23 it is never publicly cacheable", ["self", "admin", "recruit"].every(who => codes[who] === `200 ${PRIVATE}`));
  await Promise.all([visit(admin, `/players/${CONTACT}`), visit(recruit, `/players/${CONTACT}`)]);
  expect("AC12 the staff header shows the photo", await until(() => shows(admin, before, ".ds-detail-header")));
  expect("AC12 hub staff keep their page without a header (the name and their cards)", await recruit.page.getByRole("heading", { name: "Jordan Hale", level: 1 }).isVisible() && await recruit.page.locator(".ds-detail-header").count() === 0); await shot(admin, "live-5-staff-photo");
  await visit(admin, "/players/skipped-verify906-sibling");
  expect("AC12 a sibling's page on a shared contact shows their own initials, not this player's photo", (await admin.page.locator(".ds-detail-header__avatar").innerText()).trim() === "SH" && !(await admin.page.content()).includes("player-photos")); await shot(admin, "live-5b-sibling-initials");
  await visit(guest, `/card/${CONTACT}`); const share = await guest.page.content();
  expect("AC24 the share page shows the CV photo, not the profile photo", !share.includes("player-photos") && share.includes(`/card/${CONTACT}/photo`) && await until(() => shows(guest, `/card/${CONTACT}/photo`))); await shot(guest, "live-6-share-page");
  const seen = [], look = async (session, paths) => { for (const path of paths) { await visit(session, path); if ((await session.page.content()).includes("player-photos")) seen.push(path); } };
  await Promise.all([look(partner, ["/partner", "/partner/players", "/partner/opportunities"]), look(admin, ["/opportunity-bank", "/opportunities"]), look(guest, [`/cv/${CONTACT}`])]);
  expect("AC24 partner pages, the Opportunity Bank and the CV never hold it", seen.length === 0, seen.join(", "));
  await visit(me, "/player/profile"); await row(me).getByRole("button", { name: "Remove profile photo" }).click();
  const dialog = me.page.getByRole("alertdialog").or(me.page.getByRole("dialog")).last(); await dialog.waitFor();
  expect("AC17 Remove asks first, nothing is deleted yet", image(id) === before && files(id).length === 1); await shot(me, "live-7-remove-asks");
  await dialog.getByRole("button", { name: "Cancel" }).click(); await dialog.waitFor({ state: "detached" }); expect("AC17 Cancel keeps the photo", image(id) === before && files(id).length === 1);
  await row(me).getByRole("button", { name: "Remove profile photo" }).click(); await dialog.getByRole("button", { name: "Remove photo" }).click();
  expect("AC18 confirmed: the file is gone from storage", await until(() => image(id) === null && files(id).length === 0));
  expect("AC18 Me shows the initials without a reload", await until(async () => (await row(me).locator(".ds-avatar").innerText()).trim() === "JH")); await row(me).scrollIntoViewIfNeeded(); await shot(me, "live-8-me-removed");
  await visit(me, "/player/home"); await visit(admin, `/players/${CONTACT}`);
  expect("AC18 AC12 Home and the staff header show the initials", (await me.page.locator(greeting).innerText()).trim() === "JH" && (await admin.page.locator(".ds-detail-header__avatar").innerText()).trim() === "JH"); await shot(admin, "live-9-staff-initials");
  expect("AC1 no drawn face on the live player's screens", !(await noFace(me, ["/player/home", "/player/profile", "/player/messages", "/player/market", "/player/opportunities", "/settings"])).length);
}
/** A paid player who is not live: the trading-card face. */
async function prelive() {
  const me = await as("pay-funds-received"), id = PRELIVE, art = ".ds-trading-card__art";
  const faces = async () => { const seen = {}; for (const path of ["/player/messages", "/settings"]) { await visit(me, path); seen[path] = await me.page.locator(art).first().evaluate(node => node.querySelector("img")?.getAttribute("src") ?? (node.querySelector("svg") ? "silhouette" : "none")).catch(() => "no face"); } return seen; };
  const first = await faces(); expect("AC4 Messages and Settings show the silhouette", Object.values(first).every(value => value === "silhouette"), JSON.stringify(first)); await shot(me, "prelive-1-settings-silhouette");
  await visit(me, "/player/profile"); await pick(me, upload.jpg); await until(() => image(id)); const url = image(id); await until(() => shows(me, url, ".fxp-item")); await shot(me, "prelive-2-me");
  const then = await faces(); expect("AC11 after a load the trading-card face shows the photo", !!url && Object.values(then).every(value => value === url) && await until(() => shows(me, url, art)), JSON.stringify(then)); await shot(me, "prelive-3-settings-photo");
  await visit(me, "/player/home?step=cv"); await shot(me, "prelive-4-step");
  expect("AC1 no drawn face before the profile is live", !(await noFace(me, ["/player/home", "/player/home?step=cv", "/player/profile", "/player/messages", "/settings"])).length);
  await visit(me, "/player/profile"); await row(me).getByRole("button", { name: "Remove profile photo" }).click(); await me.page.getByRole("button", { name: "Remove photo" }).click();
  await until(() => image(id) === null); const last = await faces(); expect("AC18 removed: the face shows the silhouette again", Object.values(last).every(value => value === "silhouette") && files(id).length === 0, JSON.stringify(last));
}
/** A guardian in the child's frame. */
async function guardian() {
  const adult = await as("guardian"), id = "verify906-child"; await visit(adult, "/player/home"); await shot(adult, "guardian-1-home");
  expect("AC2 no drawn face in the guardian's frame", !(await noFace(adult, ["/player/home", "/player/profile", "/player/messages", "/settings"])).length);
  await visit(adult, "/player/profile"); await pick(adult, upload.jpg); await until(() => image(id)); const first = image(id); expect("AC19 a guardian adds the child's photo", !!first && await until(() => shows(adult, first, ".fxp-item"))); await shot(adult, "guardian-2-me");
  await pick(adult, upload.png); await until(() => image(id) !== first); const second = image(id); expect("AC19 a guardian changes it", second && second !== first && files(id).length === 1 && await until(() => shows(adult, second, ".fxp-item")));
  expect("AC21 the guardian gets the photo", (await status(adult, second)).status() === 200);
  await row(adult).getByRole("button", { name: "Remove profile photo" }).click(); await adult.page.getByRole("button", { name: "Remove photo" }).click(); expect("AC19 a guardian removes it", await until(() => image(id) === null && files(id).length === 0));
}
/** A completed player whose photo is there from before. And Anonymise. */
async function closed() {
  const done = await as("done"), anon = await as("anon"), admin = await as("admin", 1280);
  await visit(anon, "/player/profile"); await pick(anon, upload.webp); await until(() => image("verify906-anon"));
  const url = image("verify906-done"), gone = image("verify906-anon");
  await visit(done, "/player/profile"); await row(done).scrollIntoViewIfNeeded();
  expect("AC20 completed: Me shows the photo and no button", await until(() => shows(done, url, ".fxp-item")) && await row(done).getByRole("button").count() === 0, (await row(done).innerText()).replaceAll("\n", " ")); await shot(done, "completed-1-me");
  const send = (method, body) => done.page.evaluate(async ([method, body]) => { const answer = await fetch("/api/player/photo", { method, ...(body ? { headers: { "content-type": "image/png" }, body: new Uint8Array(body) } : {}) }); return `${answer.status} ${(await answer.json()).error}`; }, [method, body]);
  const refused = [await send("POST", [...pictures.png]), await send("DELETE")]; expect("AC20 completed: add, change and remove are refused, the photo stays", refused.every(answer => answer.startsWith("409")) && image("verify906-done") === url && files("verify906-done").length === 1, refused.join(" / "));
  await visit(done, "/player/home"); expect("AC20 completed: Home still shows it", await until(() => shows(done, url, ".ds-home-header"))); await shot(done, "completed-2-home");
  await visit(admin, "/privacy-requests"); const had = files("verify906-anon").length; await admin.page.locator("tr", { hasText: "verify906-anon@example.test" }).getByRole("button", { name: "Anonymise player" }).click();
  await admin.page.getByRole("alertdialog").or(admin.page.getByRole("dialog")).last().getByRole("button", { name: "Anonymise player" }).click();
  expect("AC25 Anonymise removes the file from storage", had === 1 && await until(() => files("verify906-anon").length === 0 && image("verify906-anon") === null) && (await status(admin, gone)).status() === 404); await shot(admin, "anonymise");
}
/** Last, and alone: the 15-minute cron also runs the payment jobs. The Completed player's account is disabled, so its file, which is minutes old, is swept; every other photo stays. */
async function sweep() {
  const run = async () => { const answer = await fetch(`http://localhost:${readState().port}/api/payment-flow/cron`, { method: "POST", headers: { "x-fxp-cron": readFileSync(join(stateDir(), "cron.secret"), "utf8") } }); return { ...await answer.json(), status: answer.status }; };
  const had = files("verify906-done").length, first = await run(), kept = files("verify906-done").length;
  await sql("UPDATE account SET status = 'disabled' WHERE id = 'verify906-done'");
  const second = await run();
  expect("AC25 the cron keeps an open account's new photo, and deletes a disabled account's", had === 1 && first.status === 200 && kept === 1 && second.photosSwept === 1 && files("verify906-done").length === 0 && image("verify906-done") === null, JSON.stringify([first.photosSwept, second.photosSwept]));
}
/** The contacts card, before the funds are confirmed, and the staff faces that stay. */
async function closerAndStaff() {
  const [me, second, admin] = await Promise.all([as("pay-proof-uploaded"), as("pay-card-requested"), as("admin", 1280)]), show = async session => { const card = () => session.page.locator(".ds-contacts-card"); await visit(session, "/player/home"); const avatar = card().locator(".ds-avatar").first(); if (!await avatar.isVisible().catch(() => false)) await card().getByRole("button").or(card().locator("summary")).first().click(); await avatar.waitFor(); await card().evaluate(node => node.scrollIntoView({ block: "center" })); return avatar; };
  const plain = await show(me); expect("AC8 a closer without a photo shows initials", (await plain.innerText()).trim() === "CC" && await plain.locator("img").count() === 0 && !await lorelei(me)); await shot(me, "closer-1-initials");
  await second.page.context().route("**/icon.png", route => route.fulfill({ contentType: "image/png", body: pictures.png }));
  await show(second); expect("AC9 a closer with a photo shows it", await until(() => shows(second, "/icon.png", ".ds-contacts-card"))); await shot(second, "closer-2-photo");
  await visit(admin, "/users"); const drawn = await admin.page.evaluate(() => [...document.querySelectorAll("img")].filter(img => img.src.startsWith("data:image/svg")).length);
  expect("AC26 the staff sidebar chip and the Users list keep their drawn faces", drawn >= 2, drawn); await shot(admin, "staff-users");
}
try {
  // Two at a time: the dev server compiles each page once and shares this computer.
  await Promise.all([stage("live", live), (async () => { await stage("prelive", prelive); await stage("guardian", guardian); await stage("closer and staff", closerAndStaff); await stage("completed and anonymised", closed); })()]);
  await stage("sweep", sweep);
} finally {
  await Promise.all(sessions.map(session => session.close())); await clearFiles(); await sql(CLEAN);
}
const failed = results.filter(ok => !ok).length; console.log(`${failed ? "FAIL" : "PASS"} ${results.length - failed} of ${results.length} checks. Evidence: ${out}`); process.exit(failed ? 1 : 0);
