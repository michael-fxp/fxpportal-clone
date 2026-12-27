import { Effect } from "effect";
import { z } from "zod";
import { CV_PDF_REF } from "@/lib/cv";
import type { CvReview } from "@/lib/cv";
import { CV_RECORD_NOT_NEEDED, CV_RECORD_STALE } from "@/lib/cv-player-approval";
import { can } from "@/lib/permissions";
import { migratedContactSql } from "@/lib/player-stage";
import { contactAnonymisedSql } from "./anonymised-contact";
import { cvPdfRef, readStaffCv } from "./cv";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError, parseWithZod, runEffectRoute } from "./effect-http";
import { CONTACT_ID } from "./own-contact";
import { requireSameOrigin } from "./security";
import type { sessionUser } from "./session-user";

/*
 * Issue #819: an editor is assigned only when the player approved the CV. Staff can also bring a CV to Approved (attach, import, an older check), which is not the player's decision.
 * The player's own is in the event log: the newest approval left "Sent to Player". For the others an admin records it here, for the one PDF that is on file.
 */

/** SQL, true when the CV `c` is approved and has its PDF. Anonymise deletes the PDF and keeps the status and the events, so an approval never counts without one. */
export const approvedPdfSql = (c: string) => `(${c}.status = 'approved' AND coalesce(${c}.file_key, '') <> '')`;
/** SQL, true when the player approved the CV `c` (a `player_cvs` alias) that is on file: in the portal, or as an admin recorded for this PDF. */
export const approvedByPlayerSql = (c: string) => `(${approvedPdfSql(c)} AND (
    coalesce((SELECT ok.from_status = 'ready_for_player' FROM player_cv_events ok WHERE ok.contact_id = ${c}.contact_id AND ok.to_status = 'approved' ORDER BY ok.created_at DESC, ok.rowid DESC LIMIT 1), 0)
    OR EXISTS (SELECT 1 FROM cv_player_approvals rec WHERE rec.contact_id = ${c}.contact_id AND rec.file_key = ${c}.file_key)))`;

/** SQL, true when the approved CV `c` still needs the record: not the player's decision, not a migrated player's CV on file, and not an anonymised player's. */
const NEEDS_RECORD = `(${approvedPdfSql("c")} AND NOT ${approvedByPlayerSql("c")}
  AND NOT EXISTS (SELECT 1 FROM player_contacts mc WHERE mc.contact_id = c.contact_id AND ${migratedContactSql("mc")})
  AND NOT ${contactAnonymisedSql("c.contact_id", "(SELECT lower(pc.email) FROM player_contacts pc WHERE pc.contact_id = c.contact_id)")})`;

/**
 * For the review page: the PDF an approval can be recorded for (null when none is needed), and the records so far, with who and when. The PDF is always the one `review` was read
 * with, the one the page shows: when another one is on file by now, nothing is offered.
 */
export async function readPlayerApproval(database: D1Database, { contactId, pdfRef }: Pick<CvReview, "contactId" | "pdfRef">) {
  const [needed, { results }] = await Promise.all([
    database.prepare(`SELECT c.file_key FROM player_cvs c WHERE c.contact_id = ? AND ${NEEDS_RECORD}`).bind(contactId).first<{ file_key: string }>(),
    database.prepare("SELECT r.rowid AS id, r.recorded_at, a.name FROM cv_player_approvals r LEFT JOIN account a ON a.id = r.recorded_by WHERE r.contact_id = ? ORDER BY r.recorded_at DESC").bind(contactId).all<{ id: number; recorded_at: string; name: string | null }>(),
  ]);
  return { pdfRef: needed && pdfRef && await cvPdfRef(needed.file_key) === pdfRef ? pdfRef : null, records: results.map(row => ({ id: String(row.id), at: row.recorded_at, actorName: row.name })) };
}

type Deps = { database: () => Promise<D1Database>; now?: () => string };
const bodySchema = z.object({ pdfRef: z.string().regex(CV_PDF_REF) }).strict();
const sameOrigin = (request: Request) => { try { requireSameOrigin(request); return true; } catch { return false; } };

/**
 * POST /api/cv-review/[id]/player-approval `{ pdfRef }`, admins only (`cv.playerApproval`), same origin. Records who and when. The CV, its version, its link and its partner copy do not
 * change, and nobody is told. 409 when the PDF is not the one the page showed, here and again inside the write. A second click answers `{ changed: false }`.
 */
export function recordPlayerApprovalRoute(request: Request, deps: Deps, user: Awaited<ReturnType<typeof sessionUser>>, contactId: string): Promise<Response> {
  return runEffectRoute(Effect.gen(function* () {
    if (!sameOrigin(request)) return yield* Effect.fail(new ForbiddenError({ message: "Not allowed." }));
    if (!user || user.status !== "active") return yield* Effect.fail(new UnauthorizedError());
    if (user.mustChangePassword || !can(user, "cv.playerApproval")) return yield* Effect.fail(new ForbiddenError());
    if (!CONTACT_ID.test(contactId)) return yield* Effect.fail(new NotFoundError({ message: "CV not found." }));
    const { pdfRef } = yield* parseWithZod(bodySchema, yield* Effect.promise(() => request.json().catch(() => undefined))).pipe(Effect.mapError(() => new ValidationError({ message: CV_RECORD_STALE })));
    const database = yield* Effect.promise(deps.database), row = yield* Effect.promise(() => readStaffCv(database, contactId));
    if (!row) return yield* Effect.fail(new NotFoundError({ message: "CV not found." }));
    const key = row.file_key ?? "";
    if (row.status !== "approved" || !key || (yield* Effect.promise(() => cvPdfRef(key))) !== pdfRef) return yield* Effect.fail(new ConflictError({ message: CV_RECORD_STALE }));
    const written = yield* Effect.promise(() => database.prepare(`INSERT INTO cv_player_approvals (contact_id, file_key, recorded_by, recorded_at)
      SELECT c.contact_id, c.file_key, ?, ? FROM player_cvs c WHERE c.contact_id = ? AND c.file_key = ? AND ${NEEDS_RECORD}`).bind(user.id, deps.now?.() ?? new Date().toISOString(), contactId, key).run());
    const changed = written.meta.changes === 1;
    if (!changed && !(yield* Effect.promise(() => database.prepare("SELECT 1 FROM cv_player_approvals WHERE contact_id = ? AND file_key = ?").bind(contactId, key).first()))) {
      return yield* Effect.fail(new ConflictError({ message: CV_RECORD_NOT_NEEDED }));
    }
    return Response.json({ changed }, { headers: { "cache-control": "no-store" } });
  }), { event: "cv_player_approval_failed" });
}
