import { canManageVideos, canUseEditingBoard } from "@/lib/video";
import { getAuth } from "@/server/auth";
import { cvFiles } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { resolveOwnContact } from "@/server/own-contact";
import { workOpenFor } from "@/server/invoice-details";
import { footageKeyFor, footageNotFound, serveFootage } from "@/server/video-files";
import type { FootageViewer } from "@/server/video-files";
import { can } from "@/lib/permissions";

/**
 * Opens an uploaded photo or clip (issue #88). The owning player (from the session's contact, never the URL), an admin, or the video's assigned editor; everyone else, signed out included,
 * gets the same 404 as a missing file, so a file ID tells nothing.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = (await (await getAuth()).api.getSession({ headers: request.headers }))?.user;
    if (!user || user.status !== "active" || user.mustChangePassword) return footageNotFound();
    const database = await db();
    let viewer: FootageViewer | undefined;
    if (can(user, "player.self")) {
      // Issue #176: footage opens only when the first funds are confirmed and the invoice details are in.
      if (!(await workOpenFor(database, user.id))) return footageNotFound();
      const own = await resolveOwnContact(await ghlConfig(), database, user);
      if (own.status === "ready") viewer = { kind: "player", contactId: own.contactId };
    } else if (canManageVideos(user)) viewer = { kind: "admin" };
    else if (canUseEditingBoard(user)) viewer = { kind: "editor", id: user.id };
    if (!viewer) return footageNotFound();
    return await serveFootage(await cvFiles(), await footageKeyFor(database, viewer, (await params).id), request);
  } catch {
    console.error(JSON.stringify({ event: "video_file_failed" }));
    return footageNotFound();
  }
}
