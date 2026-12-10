import { canManageVideos, canUseEditingBoard } from "@/lib/video";
import { getAuth } from "@/server/auth";
import { cvFiles } from "@/server/cv-routes";
import { db } from "@/server/db";
import { ghlConfig } from "@/server/ghl";
import { ownContactFromD1, resolveOwnContact } from "@/server/own-contact";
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
      // Issue #510: D1 decides when it can (no GHL read per file); only when it cannot, one `resolveOwnContact` check for this request, as before.
      const fast = await ownContactFromD1(database, user);
      const contactId = fast.status === "owned" ? fast.contactId : fast.status === "undecided" ? await resolveOwnContact(await ghlConfig(), database, user).then(own => (own.status === "ready" ? own.contactId : undefined)) : undefined;
      if (contactId) viewer = { kind: "player", contactId };
    } else if (canManageVideos(user)) viewer = { kind: "admin" };
    else if (canUseEditingBoard(user)) viewer = { kind: "editor", id: user.id };
    if (!viewer) return footageNotFound();
    return await serveFootage(await cvFiles(), await footageKeyFor(database, viewer, (await params).id), request);
  } catch {
    console.error(JSON.stringify({ event: "video_file_failed" }));
    return footageNotFound();
  }
}
