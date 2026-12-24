import { db } from "@/server/db";
import { playerApi } from "@/server/portal-context";
import { closeWelcomeVideo } from "@/server/welcome-video";

/** Issue #761: the signed-in person closes the welcome video on Home. */
export async function POST(request: Request) {
  return playerApi(request, async user => closeWelcomeVideo(request, await db(), user));
}
