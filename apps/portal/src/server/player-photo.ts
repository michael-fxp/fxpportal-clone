import { Context, Effect } from "effect";
import { can } from "@/lib/permissions";
import { PLAYER_PHOTO_COPY, playerPhotoFile, playerPhotoPrefix, playerPhotoUrl } from "@/lib/player-photo";
import { isCompleteImage } from "@/lib/image-structure";
import { PHOTO_MESSAGES } from "@/lib/video-files";
import type { FootageType } from "@/lib/video-files";
import { CvError } from "./cv";
import { cvPhotoNotFound, newPhotoId, photoUploadType, readPhotoUpload, serveCvPhoto } from "./cv-answers";
import { ConflictError, ForbiddenError, UnauthorizedError, UpstreamError, ValidationError, runEffectRoute } from "./effect-http";
import { ghlConfig } from "./ghl";
import { ownContactSql } from "./contact-ownership";
import { readOnlyAccountSql, readOnlyRefusal } from "./migrated-access";
import { withinRateLimit } from "./onboarding";
import { playerPageProfile } from "./player-detail";
import type { PortalResolution, PortalUser } from "./portal-context";
import { requireSameOrigin } from "./security";

/*
 * Issue #906: the player's profile photo. One file per account in the private bucket (`player-photos/<account>/<random>.<ext>`), its address in `account.image`. Logs carry
 * an event name only. A change or a removal, in this order:
 *   1. read `account.image`, 2. list the folder, 3. (a change) store the new file, 4. write `account.image` only if it still holds what step 1 read, 5. delete what step 2 listed.
 * So `account.image` never names a deleted file: every write puts in a value that was never there before (a removal too, `removed:<random>`), so an upload whose file is in the list read an
 * older value and its own step 4 fails. The list also has the files nothing points to any more, such as after `account.image` was cleared in the Better Auth dashboard. Anonymise empties the folder.
 */
type Deps = { database: D1Database; files: R2Bucket | undefined };
const NO_STORE = { "cache-control": "no-store" };
const UPLOADS_PER_HOUR = 60;

/** The address of an account's profile photo, or null (none, or a failed read: the fallback shows). */
export async function readPlayerPhoto(database: D1Database, accountId: string): Promise<string | null> {
  try { const image = await storedImage(database, accountId); return playerPhotoFile(accountId, image) && image; } catch { console.error(JSON.stringify({ event: "player_photo_read_failed" })); return null; }
}
const storedImage = async (database: D1Database, accountId: string) =>
  (await database.prepare("SELECT image FROM account WHERE id = ? AND role = 'player'").bind(accountId).first<{ image: string | null }>())?.image ?? null;

export class PlayerPhotos extends Context.Service<PlayerPhotos, {
  /** Stores a new photo in place of the current one and answers its address. */
  readonly replace: (accountId: string, type: FootageType, bytes: Uint8Array) => Effect.Effect<string, ConflictError | UpstreamError>;
  /** Deletes the current photo and any file left in the folder. With none, nothing happens. */
  readonly remove: (accountId: string) => Effect.Effect<void, ConflictError | UpstreamError>;
}>()("PlayerPhotos") {}

export function playerPhotos({ database, files }: Deps) {
  const storage = (message: string) => new UpstreamError({ service: "player photo storage", status: 503, message });
  const bucket = files ? Effect.succeed(files) : Effect.fail(storage(PHOTO_MESSAGES.unavailable));
  const logged = (event: string) => Effect.sync(() => console.error(JSON.stringify({ event })));
  const read = (accountId: string, message: string) => Effect.tryPromise({ try: () => storedImage(database, accountId), catch: () => storage(message) });
  const list = (store: R2Bucket, accountId: string, message: string) => Effect.tryPromise({ try: async () => {
    const keys: string[] = [];
    for (let cursor: string | undefined, more = true; more;) {
      const page = await store.list({ prefix: playerPhotoPrefix(accountId), cursor });
      keys.push(...page.objects.map(object => object.key)); more = page.truncated; cursor = page.truncated ? page.cursor : undefined;
    }
    return keys;
  }, catch: () => storage(message) });
  /** R2 takes 1000 keys at a time. A failed delete is tried twice more. */
  const drop = (store: R2Bucket, keys: readonly string[]) => Effect.tryPromise({
    try: async () => { for (let at = 0; at < keys.length; at += 1000) await store.delete(keys.slice(at, at + 1000)); }, catch: () => storage(PLAYER_PHOTO_COPY.fileLeft),
  }).pipe(Effect.retry({ times: 2 }));
  /**
   * Step 4. `false`: not written, because the photo changed meanwhile, or the account is closed (anonymised) or read only (completed) by now. A write that failed is looked up:
   * its answer alone may be lost. `unknown`: that could not be read either.
   */
  const write = (accountId: string, from: string | null, next: string): Effect.Effect<boolean | "failed" | "unknown"> => Effect.tryPromise(() => database.prepare(`UPDATE account SET image = ?1, updatedAt = ?2
      WHERE id = ?3 AND role = 'player' AND status <> 'disabled' AND image IS ?4 AND (${readOnlyAccountSql("?3")}) IS NULL`).bind(next, new Date().toISOString(), accountId, from).run()).pipe(
    Effect.map(result => result.meta.changes === 1),
    Effect.catch(() => Effect.tryPromise(() => storedImage(database, accountId)).pipe(Effect.map(now => now === next || ("failed" as const)), Effect.catch(() => Effect.succeed("unknown" as const)))),
  );
  const refused = (written: false | "failed" | "unknown", message: string) => written === false ? new ConflictError({ message: PLAYER_PHOTO_COPY.changed }) : storage(message);
  return PlayerPhotos.of({
    replace: (accountId, type, bytes) => Effect.gen(function* () {
      const message = PLAYER_PHOTO_COPY.saveFailed, store = yield* bucket, before = yield* read(accountId, message), old = yield* list(store, accountId, message);
      const file = newPhotoId(type), next = playerPhotoUrl(accountId, file), key = playerPhotoPrefix(accountId) + file;
      yield* Effect.tryPromise({ try: () => store.put(key, bytes, { httpMetadata: { contentType: type.mime } }), catch: () => storage(message) });
      const written = yield* write(accountId, before, next);
      if (written !== true) {
        // Nothing points to the new file, unless that is unknown: then it stays, and the next change deletes it if it is not the photo.
        if (written !== "unknown") yield* drop(store, [key]).pipe(Effect.catch(() => logged("player_photo_cleanup_failed")));
        return yield* Effect.fail(refused(written, message));
      }
      // The new photo is saved: an old file that stays is deleted by the next change or removal.
      yield* drop(store, old).pipe(Effect.catch(() => logged("player_photo_cleanup_failed")));
      return next;
    }),
    remove: accountId => Effect.gen(function* () {
      const message = PLAYER_PHOTO_COPY.removeFailed, store = yield* bucket, before = yield* read(accountId, message), old = yield* list(store, accountId, message);
      if (!old.length && !playerPhotoFile(accountId, before)) return;
      const written = yield* write(accountId, before, `removed:${crypto.randomUUID()}`);
      if (written !== true) return yield* Effect.fail(refused(written, message));
      yield* drop(store, old);
    }),
  });
}

const sameOrigin = (request: Request) => { try { requireSameOrigin(request); return true; } catch { return false; } };
/** A refused file is a 400 with its reason; anything else is a defect. */
const checked = <T>(check: () => T | Promise<T>) => Effect.tryPromise({ try: async () => check(), catch: error => error }).pipe(
  Effect.catch(error => (error instanceof CvError ? Effect.fail(new ValidationError({ message: error.message })) : Effect.die(error))));

/**
 * POST (add or change) and DELETE /api/player/photo, same origin. `user` is the player the request serves (the child, for a guardian). A read-only player (Paused or Completed) is
 * refused like every other profile write. The session, the read-only guard and the rate limit come before the body. Answers `{ photo }`: the address, or null.
 */
export function changePlayerPhotoRoute(request: Request, deps: Deps, user: PortalUser | null): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    if (!sameOrigin(request)) return yield* Effect.fail(new ForbiddenError({ message: "Not allowed." }));
    if (!user || user.status !== "active") return yield* Effect.fail(new UnauthorizedError());
    if (user.mustChangePassword || !can(user, "player.self")) return yield* Effect.fail(new ForbiddenError());
    const refused = yield* Effect.promise(() => readOnlyRefusal(deps.database, user.id));
    if (refused) return refused;
    const photos = yield* PlayerPhotos;
    /** The player may have been completed after the guard above: the write refused it, and the answer is the guard's. */
    const orReadOnly = <T>(change: Effect.Effect<T, ConflictError | UpstreamError>) => change.pipe(
      Effect.map(photo => Response.json({ photo: photo ?? null }, { headers: NO_STORE })),
      Effect.catchTag("ConflictError", error => Effect.promise(() => readOnlyRefusal(deps.database, user.id)).pipe(Effect.flatMap(late => (late ? Effect.succeed(late) : Effect.fail(error))))),
    );
    if (request.method === "DELETE") return yield* orReadOnly(photos.remove(user.id));
    if (!(yield* Effect.promise(() => withinRateLimit(deps.database, user.id, Date.now(), "player-photo", UPLOADS_PER_HOUR)))) return Response.json({ error: "Too many uploads. Try again later." }, { status: 429, headers: NO_STORE });
    const type = yield* checked(() => photoUploadType(request)), bytes = yield* checked(() => readPhotoUpload(request, type));
    if (!isCompleteImage(type.ext, bytes)) return yield* Effect.fail(new ValidationError({ message: PHOTO_MESSAGES.content }));
    return yield* orReadOnly(photos.replace(user.id, type, bytes));
  }).pipe(Effect.provideService(PlayerPhotos, playerPhotos(deps))), { event: "player_photo_change_failed" });
}

/**
 * The photo in the header of a contact's staff page: only the player's whose own contact it is (`ownContactSql`, issue #722: the login link decides; with none, the contact's own email). Never the
 * newest registration's account, which on a shared contact can be a sibling matched by the guardian. Null (none, or a failed read): the initials.
 */
export async function contactPlayerPhoto(database: D1Database, contactId: string): Promise<string | null> {
  try {
    const row = await database.prepare(`SELECT a.id FROM account a WHERE a.role = 'player' AND a.id IN (SELECT account_id FROM player_account_contacts WHERE contact_id = ?1
      UNION SELECT player_account_id FROM onboarding_submissions WHERE ghl_contact_id = ?1) AND ${ownContactSql("?1", "a.id")} LIMIT 1`).bind(contactId).first<{ id: string }>();
    return row && await readPlayerPhoto(database, row.id);
  } catch { console.error(JSON.stringify({ event: "player_photo_contact_failed" })); return null; }
}

/** Whether staff can open this player's page: one of the player's own contacts (the rule above) has a page, by the page's own check (`playerPageProfile`). A failed read is a no. */
async function hasPlayerPage(database: D1Database, accountId: string): Promise<boolean> {
  try {
    const { results } = await database.prepare(`SELECT c.contact_id FROM (SELECT contact_id FROM player_account_contacts WHERE account_id = ?1
      UNION SELECT ghl_contact_id FROM onboarding_submissions WHERE player_account_id = ?1 AND ghl_contact_id IS NOT NULL) c WHERE ${ownContactSql("c.contact_id", "?1")}`).bind(accountId).all<{ contact_id: string }>();
    for (const { contact_id } of results) if (await playerPageProfile(await ghlConfig(), database, contact_id)) return true;
  } catch { console.error(JSON.stringify({ event: "player_photo_access_failed" })); }
  return false;
}

/** Who gets a player's photo: the player, a guardian of theirs (whichever child is on screen) and staff who can open this player's page. Nobody else: no other player, closer or partner. */
export async function maySeePlayerPhoto(database: D1Database, portal: PortalResolution, accountId: string): Promise<boolean> {
  if (portal.kind === "signed_out") return false;
  const signedIn = portal.kind === "other" ? portal.user : portal.kind === "context" ? portal.context.actor : portal.actor;
  if (signedIn.status !== "active" || signedIn.mustChangePassword) return false;
  if (portal.kind === "other") return can(signedIn, "players.detail") && hasPlayerPage(database, accountId);
  return signedIn.id === accountId || portal.children.some(child => child.id === accountId);
}

/**
 * GET /api/player-photos/<account>/<file>: the current photo only; an older address is a 404. Who may see it is settled first, so a refusal says nothing about the photo. The browser may
 * keep the file but asks again each time (`no-cache` with an ETag), so access is checked on every load and an unchanged photo is not sent twice.
 */
export function playerPhotoRoute(request: Request, deps: Deps, portal: PortalResolution, accountId: string, file: string): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    if (portal.kind === "signed_out") return yield* Effect.fail(new UnauthorizedError());
    if (!(yield* Effect.promise(() => maySeePlayerPhoto(deps.database, portal, accountId)))) return yield* Effect.fail(new ForbiddenError());
    if (playerPhotoFile(accountId, yield* Effect.promise(() => readPlayerPhoto(deps.database, accountId))) !== file) return cvPhotoNotFound();
    const headers = { "cache-control": "private, no-cache", etag: `"${file}"` };
    if (request.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers });
    const response = yield* Effect.promise(() => serveCvPhoto(deps.files, playerPhotoPrefix(accountId) + file));
    if (response.ok) for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  }), { event: "player_photo_read_failed" });
}
