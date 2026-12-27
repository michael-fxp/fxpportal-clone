import { db } from "@/server/db";
import { opportunityVideoRoute } from "@/server/opportunity-video";
import { portalAddress, staticVideoFile } from "@/server/opportunity-video-runtime";
import { sessionUser } from "@/server/session-user";

/** Issue #825: the link of the video on the Opportunities page, for admins, on every environment. */
export async function PUT(request: Request) {
  return opportunityVideoRoute(request, { database: db, staticVideo: staticVideoFile, portalAddress }, await sessionUser(request));
}
