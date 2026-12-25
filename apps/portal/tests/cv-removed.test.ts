import assert from "node:assert/strict";
import test from "node:test";
import { GET as detailRoute } from "../src/app/api/players/[id]/route";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { getOwnPlayerDetail, getPlayerDetail, getPlayerEditState } from "../src/server/player-detail";
import { anonymisePlayer } from "../src/server/privacy";
import { adminShortlistForm } from "../src/server/shortlist-form";
import { listAdminVideos } from "../src/server/videos";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Issue #727: what Player Detail sends about the CV of an anonymised player. Anonymise keeps the CV record's status and leaves GHL alone, so both would still offer the CV.
 * The real anonymise and server reads on a local D1 and R2; GHL is a read-only stub.
 */
const LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-removed-password-1", CONTEXT = Symbol.for("__cloudflare-context__");
const BEFORE = "2026-09-01T10:00:00.000Z", ANONYMISED = "2026-09-10T10:00:00.000Z", AFTER = "2026-09-20T10:00:00.000Z";
const CONTACT = "c-one", EMAIL = "sam@example.test", LINK = "https://files.example.test/sam-player-cv.pdf", FILE = `cvs/${CONTACT}/${"a".repeat(32)}.pdf`;
const CONFIG: Parameters<typeof getPlayerDetail>[0] = { token: "test-token", locationId: "loc", contactType: "customer", baseUrl: STUB };
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET };
const FIELDS = [{ id: "cvf", name: "Approved CV Link" }, { id: "club", name: "Current Club" }, { id: "intake", name: "Upload CV", fieldKey: "contact.intake_cv_upload", dataType: "FILE_UPLOAD" }];
const contact = { id: CONTACT, type: "customer", firstName: "Sam", lastName: "Player", contactName: "Sam Player", email: EMAIL, tags: [],
  customFields: [{ id: "cvf", value: LINK }, { id: "club", value: "FC One" }, { id: "intake", value: [{ url: "https://storage.googleapis.com/msgsndr/sam-precall.pdf", meta: { originalname: "sam-precall.pdf" } }] }] };
const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (!url.startsWith(STUB)) throw new Error(`Network is off in tests: ${url}`);
    return url.slice(STUB.length).startsWith("/locations/") ? Response.json({ customFields: FIELDS }) : Response.json({ contact });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

type Portal = { database: D1Database; files: R2Bucket };
async function withPortal(run: (portal: Portal) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, ...ENV }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  resetFieldCache();
  try { await account(database, "admin-a", "admin", "admin-a@example.test"); await run({ database, files }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}
const account = async (database: D1Database, id: string, role = "player", email = EMAIL) => {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)").bind(id, id, email, role, await hashPassword(PASSWORD)).run();
};
const link = (database: D1Database, id: string) => database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES (?, ?, 'test')").bind(id, CONTACT).run();
const register = (database: D1Database, accountId: string | null, at: string, flow = 1) =>
  database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id,flow_version) VALUES (?,?,?,?,?,?,'{}','[]',?,?,?)")
    .bind(`s-${accountId ?? "none"}-${at}`, at, at, at, EMAIL, CONTACT, flow === 2 ? "funds_received" : "approved", accountId, flow).run();
async function seedCv({ database, files }: Portal, status: string, name = "Sam Player", file: string | null = FILE) {
  if (file) await files.put(file, "%PDF-1.7 sample");
  await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,'old',?,'own',?,?,?,?,?)").bind(CONTACT, name, status, file, file && "cv.pdf", BEFORE, BEFORE).run();
}
async function anonymise({ database, files }: Portal, id = "old") {
  await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES (?, ?, 'open', ?)").bind(`req-${id}`, id, BEFORE).run();
  return anonymisePlayer({ database, files, now: () => Date.parse(ANONYMISED) }, `req-${id}`, { id: "admin-a" });
}
/** An anonymise done before issue #722: its event does not say which contacts were left alone. */
const before722 = (database: D1Database) => database.prepare("UPDATE deletion_request_events SET detail_json = json_remove(detail_json, '$.keptContacts') WHERE kind = 'anonymised'").run();
const read = async (database: D1Database) => (await getPlayerDetail(CONFIG, database, CONTACT))!;
/** What `main` sends of the CV: the record's status with no removed mark, and GHL's links in the page's data and the Edit form. */
const asBefore = (detail: Awaited<ReturnType<typeof read>>, message?: string) =>
  assert.deepEqual([detail.cvRemoved, detail.player.cvUrl, detail.player.assetText?.cv, detail.edit?.fields.find(field => field.key === "cf.cvf")?.value], [undefined, LINK, LINK, LINK], message);
const noLinks = (sent: unknown, message: string) => assert.doesNotMatch(JSON.stringify(sent), /sam-player-cv|sam-precall/, message);

const KNOWN_BY = {
  "a registration": ({ database }: Portal) => register(database, "old", BEFORE), "a new-flow registration": ({ database }: Portal) => register(database, "old", BEFORE, 2), "only a login link": ({ database }: Portal) => link(database, "old"),
};
const SHAPES = (["approved", "for_review", null] as const).flatMap(status => (Object.keys(KNOWN_BY) as (keyof typeof KNOWN_BY)[]).flatMap(linked => [false, true].map(old => ({ status, linked, old }))))
  // Before #722, with nothing but an old-flow registration, nothing proves the contact was the player's own: see the test below.
  .filter(shape => !(shape.old && shape.linked === "a registration" && !shape.status));
for (const { linked, status, old } of SHAPES) test(`anonymised ${old ? "before" : "since"} #722, known by ${linked}, ${status ?? "a CV in GHL only"}: the CV is removed, and no CV link is in the detail, its JSON or the Edit form`, async () => {
  await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old");
    await KNOWN_BY[linked](portal);
    if (status) await seedCv(portal, status);
    asBefore(await read(database), "before the anonymise");
    await anonymise(portal);
    if (old) await before722(database);
    const detail = await read(database);
    assert.equal(detail.cvRemoved, true);
    assert.equal(detail.nextAction.title, "Highlight video missing", "nobody is asked for the CV");
    noLinks(detail, "the page's data, GHL Details included");
    assert.equal(detail.player.club, "FC One", "the rest of the GHL profile is as before");
    noLinks(await getPlayerEditState(CONFIG, database, CONTACT), "the Edit form opened from the Players table");
    await carryOverPasswords(database);
    const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: "admin-a@example.test", password: PASSWORD }) }));
    const answer = await detailRoute(new Request(`${LOCAL}/api/players/${CONTACT}`, { headers: { cookie: login.headers.get("set-cookie")!.split(";")[0] } }), { params: Promise.resolve({ id: CONTACT }) });
    assert.equal(answer.status, 200);
    noLinks(await answer.json(), "the JSON endpoint");
    const shortlist = await adminShortlistForm(database, CONTACT, "old", detail.player, detail.cvRemoved);
    assert.equal(shortlist.edit.profile.cvUrl, "", "the Shortlist form on the same page");
    noLinks(shortlist, "all the Shortlist card gets");
  });
});

test("a player who registered again on the contact: staff and the player see what they saw before #727, while they fill in the form too", async () => {
  for (const [status, again] of [["form_sent", "new"], ["approved", "new"], ["approved", null]] as const) await withPortal(async portal => {
    const { database } = portal, message = `${status}, ${again ? "with" : "no"} account yet`;
    await account(database, "old"); await link(database, "old"); await register(database, "old", BEFORE); await seedCv(portal, status); await anonymise(portal);
    if (again) await account(database, again);
    await register(database, again, AFTER);
    const detail = await read(database);
    asBefore(detail, message);
    assert.equal(detail.cv?.status, status, message);
    if (!again) return;
    const own = await getOwnPlayerDetail(CONFIG, database, { id: again, email: EMAIL } as Parameters<typeof getOwnPlayerDetail>[2]);
    assert.ok(own.status === "ready", `${message}: ${own.status}`);
    assert.deepEqual([own.detail.cv?.status, own.detail.cvRemoved, own.detail.player.cvUrl], [status, undefined, LINK], message);
  });
});

test("not anonymised: a player named Deleted player with a draft, an open deletion request, and a contact the anonymise left alone all keep their CV", async () => {
  await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old"); await register(database, "old", BEFORE); await seedCv(portal, "form_sent", "Deleted player", null);
    asBefore(await read(database), "the name alone means nothing");
    await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('open', 'old', 'open', ?)").bind(BEFORE).run();
    asBefore(await read(database), "asked, not handled");
  });
  await withPortal(async portal => {
    const { database } = portal;
    // Issue #722: the contact is the guardian's (another login link), so anonymising the player keeps it.
    await account(database, "old"); await account(database, "guardian", "player", "guardian@example.test"); await link(database, "guardian");
    await register(database, "old", BEFORE); await seedCv(portal, "approved");
    assert.deepEqual((await anonymise(portal)).keptContacts, [CONTACT]);
    asBefore(await read(database), "kept contact");
  });
});

test("anonymised before #722 on a contact nothing proves was the player's own (a sibling's, matched by guardian details): the page is as before #727", async () => {
  const other = async ({ database }: Portal) => { await account(database, "sibling", "player", "sibling@example.test"); await link(database, "sibling"); };
  const shapes: Record<string, (portal: Portal) => Promise<unknown>> = {
    "a live player's login owns it, and their only CV is in GHL": other,
    "a live player's login owns it, and the newer registration is new-flow": async portal => { await other(portal); await portal.database.prepare("UPDATE onboarding_submissions SET flow_version = 2, status = 'funds_received'").run(); },
    "an imported player with no login": async () => undefined,
    // The import takes the account of the contact's newest registration, which can be the guardian match itself.
    "an imported player with no login, whose CV staff attached": async portal => {
      await seedCv(portal, "approved");
      await portal.database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,created_at) VALUES (?,'admin-a','not_started','approved',?)").bind(CONTACT, BEFORE).run();
    },
  };
  for (const [name, owner] of Object.entries(shapes)) await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old"); await register(database, "old", BEFORE); await owner(portal);
    await anonymise(portal); await before722(database);
    asBefore(await read(database), name);
  });
});

/*
 * Issue #749: the "Open CV" link of the admin's video card (`cvUrl`; "" is "No CV") follows the same rule as Player Detail.
 */
const REVIEW_FILE = `/api/cv-review/${CONTACT}/file`;
const addVideo = (database: D1Database) =>
  database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, on_screen_label, clip_note, cv_url, created_at, updated_at) VALUES ('v-one', ?, 'Sam Player', 'admin_review', 'Sam', '', ?, ?, ?)").bind(CONTACT, LINK, BEFORE, BEFORE).run();
const cardCv = async (database: D1Database) => {
  const cards = await listAdminVideos(database);
  assert.equal(cards.length, 1, "the card is on the board");
  return cards[0].cvUrl;
};

for (const { linked, old } of SHAPES.filter(shape => shape.status === "approved")) test(`video card, anonymised ${old ? "before" : "since"} #722, known by ${linked}: no CV link, until a file is attached again`, async () => {
  await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old"); await KNOWN_BY[linked](portal); await seedCv(portal, "approved"); await addVideo(database);
    assert.equal(await cardCv(database), REVIEW_FILE, "before the anonymise");
    await anonymise(portal);
    if (old) await before722(database);
    assert.equal((await read(database)).cvRemoved, true, "Player Detail");
    assert.equal(await cardCv(database), "", "the video card");
    await database.prepare("UPDATE player_cvs SET file_key = ? WHERE contact_id = ?").bind(FILE, CONTACT).run();
    assert.equal(await cardCv(database), REVIEW_FILE, "a file attached after the anonymise is a real file");
  });
});

test("video card, not anonymised: the name Deleted player, a missing file, an open request, a contact left alone and a player who registered again keep the CV link", async () => {
  const keeps = async (database: D1Database, message: string) => {
    assert.equal((await read(database)).cvRemoved, undefined, `Player Detail: ${message}`);
    assert.equal(await cardCv(database), REVIEW_FILE, message);
  };
  await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old"); await register(database, "old", BEFORE); await seedCv(portal, "approved", "Deleted player", null); await addVideo(database);
    await keeps(database, "the name alone means nothing, also with no file");
    await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('open', 'old', 'open', ?)").bind(BEFORE).run();
    await keeps(database, "asked, not handled");
  });
  await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old"); await account(database, "guardian", "player", "guardian@example.test"); await link(database, "guardian");
    await register(database, "old", BEFORE); await seedCv(portal, "approved", "Sam Player", null); await addVideo(database);
    assert.deepEqual((await anonymise(portal)).keptContacts, [CONTACT]);
    await keeps(database, "kept contact");
  });
  for (const matched of [true, false]) await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old"); await link(database, "old"); await register(database, "old", BEFORE); await seedCv(portal, "approved"); await addVideo(database); await anonymise(portal);
    await register(database, null, AFTER);
    // A registration not matched to the contact yet is found by the contact's email, which the next GHL sync writes back to the copy.
    if (!matched) await database.batch([
      database.prepare("UPDATE onboarding_submissions SET ghl_contact_id = NULL, status = 'awaiting_payment' WHERE submitted_at = ?").bind(AFTER),
      database.prepare("INSERT INTO player_contacts(contact_id, email, status, added_by, created_at, updated_at) VALUES (?1, 'Sam@example.test', 'active', 'test', ?2, ?2)").bind(CONTACT, AFTER),
    ]);
    await keeps(database, `registered again, ${matched ? "matched to the contact" : "known by email"}`);
  });
});

// A footage submission in flight during the anonymise can add its card afterwards, with GHL's CV link copied on it. The board must not offer that link either.
for (const status of ["approved", "for_review", null] as const) test(`video card added after the anonymise, ${status ?? "a CV in GHL only"}: the copied GHL link is not offered`, async () => {
  await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old"); await link(database, "old"); if (status) await seedCv(portal, status); await anonymise(portal); await addVideo(database);
    assert.equal(await cardCv(database), "");
  });
});

test("video card of a player who was not anonymised, with no approved CV in the portal: GHL's link stays", async () => {
  await withPortal(async portal => {
    const { database } = portal;
    await account(database, "old"); await link(database, "old"); await addVideo(database);
    assert.equal(await cardCv(database), LINK);
  });
});
