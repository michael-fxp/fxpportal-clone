import { Context, Effect } from "effect";
import { can } from "@/lib/permissions";
import { PLAYER_PHOTO_COPY, playerPhotoFile, playerPhotoPrefix, playerPhotoUrl } from "@/lib/player-photo";
import { PHOTO_MESSAGES } from "@/lib/video-files";
import type { FootageType } from "@/lib/video-files";
import { CvError } from "./cv";
import { cvPhotoNotFound, newPhotoId, photoUploadType, readPhotoUpload, serveCvPhoto } from "./cv-answers";
import { ConflictError, ForbiddenError, UnauthorizedError, UpstreamError, ValidationError, runEffectRoute } from "./effect-http";
import { readOnlyRefusal } from "./migrated-access";
import { withinRateLimit } from "./onboarding";
import type { PortalResolution, PortalUser } from "./portal-context";
import { requireSameOrigin } from "./security";

/*
 * Issue #906: the player's profile photo. One file per account in the private bucket (`player-photos/<account>/<random>.<ext>`), its address in `account.image`. The old file is
 * deleted before the address moves on, so a failed delete changes nothing and no file is left that nothing points to; Anonymise empties the folder. Logs carry an event name only.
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
  /** Deletes the current photo. With none, nothing happens. */
  readonly remove: (accountId: string) => Effect.Effect<void, ConflictError | UpstreamError>;
}>()("PlayerPhotos") {}

export function playerPhotos({ database, files }: Deps) {
  const storage = (message: string) => new UpstreamError({ service: "player photo storage", status: 503, message });
  const bucket = files ? Effect.succeed(files) : Effect.fail(storage(PHOTO_MESSAGES.unavailable));
  /** Moves the address from the one that was read (`from`) to `next`; a photo changed meanwhile is a conflict. A disabled (anonymised) account takes none. */
  const move = (accountId: string, from: string | null, next: string | null) => Effect.gen(function* () {
    const moved = yield* Effect.promise(() => database.prepare("UPDATE account SET image = ?1, updatedAt = ?2 WHERE id = ?3 AND role = 'player' AND status <> 'disabled' AND image IS ?4")
      .bind(next, new Date().toISOString(), accountId, from).run());
    if (moved.meta.changes !== 1) return yield* Effect.fail(new ConflictError({ message: PLAYER_PHOTO_COPY.changed }));
  });
  /** Deletes the file of the address `image`, if it is this account's photo. */
  const drop = (store: R2Bucket, accountId: string, image: string | null, message: string) => {
    const file = playerPhotoFile(accountId, image);
    return file ? Effect.tryPromise({ try: () => store.delete(playerPhotoPrefix(accountId) + file), catch: () => storage(message) }) : Effect.void;
  };
  return PlayerPhotos.of({
    replace: (accountId, type, bytes) => Effect.gen(function* () {
      const store = yield* bucket, before = yield* Effect.promise(() => storedImage(database, accountId)), file = newPhotoId(type), next = playerPhotoUrl(accountId, file);
      yield* Effect.tryPromise({ try: () => store.put(playerPhotoPrefix(accountId) + file, bytes, { httpMetadata: { contentType: type.mime } }), catch: () => storage(PLAYER_PHOTO_COPY.saveFailed) });
      yield* drop(store, accountId, before, PLAYER_PHOTO_COPY.saveFailed).pipe(
        Effect.andThen(move(accountId, before, next)),
        // The address did not move to the new file, so nothing points to it.
        Effect.onError(() => drop(store, accountId, next, PLAYER_PHOTO_COPY.saveFailed).pipe(Effect.catch(() => Effect.sync(() => console.error(JSON.stringify({ event: "player_photo_cleanup_failed" })))))),
      );
      return next;
    }),
    remove: accountId => Effect.gen(function* () {
      const store = yield* bucket, before = yield* Effect.promise(() => storedImage(database, accountId));
      if (!before) return;
      yield* drop(store, accountId, before, PLAYER_PHOTO_COPY.removeFailed);
      yield* move(accountId, before, null);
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
    if (request.method === "DELETE") { yield* photos.remove(user.id); return Response.json({ photo: null }, { headers: NO_STORE }); }
    if (!(yield* Effect.promise(() => withinRateLimit(deps.database, user.id, Date.now(), "player-photo", UPLOADS_PER_HOUR)))) return Response.json({ error: "Too many uploads. Try again later." }, { status: 429, headers: NO_STORE });
    const type = yield* checked(() => photoUploadType(request)), bytes = yield* checked(() => readPhotoUpload(request, type));
    return Response.json({ photo: yield* photos.replace(user.id, type, bytes) }, { headers: NO_STORE });
  }).pipe(Effect.provideService(PlayerPhotos, playerPhotos(deps))), { event: "player_photo_change_failed" });
}

/** Who gets a player's photo: the player, a guardian of theirs (whichever child is on screen) and staff who may open a player's page. Nobody else: no other player, closer or partner. */
export function maySeePlayerPhoto(portal: PortalResolution, accountId: string): boolean {
  if (portal.kind === "signed_out") return false;
  const signedIn = portal.kind === "other" ? portal.user : portal.kind === "context" ? portal.context.actor : portal.actor;
  if (signedIn.status !== "active" || signedIn.mustChangePassword) return false;
  if (portal.kind === "other") return can(signedIn, "players.detail");
  return signedIn.id === accountId || portal.children.some(child => child.id === accountId);
}

/**
 * GET /api/player-photos/<account>/<file>: the current photo only; an older address is a 404. Who may see it is settled before anything is read, so a refusal says nothing about the
 * player. The browser may keep the file but asks again each time (`no-cache` with an ETag), so access is checked on every load and an unchanged photo is not sent twice.
 */
export function playerPhotoRoute(request: Request, deps: Deps, portal: PortalResolution, accountId: string, file: string): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    if (portal.kind === "signed_out") return yield* Effect.fail(new UnauthorizedError());
    if (!maySeePlayerPhoto(portal, accountId)) return yield* Effect.fail(new ForbiddenError());
    if (playerPhotoFile(accountId, yield* Effect.promise(() => readPlayerPhoto(deps.database, accountId))) !== file) return cvPhotoNotFound();
    const headers = { "cache-control": "private, no-cache", etag: `"${file}"` };
    if (request.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers });
    const response = yield* Effect.promise(() => serveCvPhoto(deps.files, playerPhotoPrefix(accountId) + file));
    if (response.ok) for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  }), { event: "player_photo_read_failed" });
}
