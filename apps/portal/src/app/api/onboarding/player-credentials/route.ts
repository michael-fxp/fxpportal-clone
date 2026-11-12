import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";
import { getPlayerContact, ghlConfig } from "@/server/ghl";
import { createStagingPlayerCredentials } from "@/server/staging-player-credentials";

export async function POST(request: Request) {
  const environment = await appEnvironment();
  if (environment !== "staging") return new Response("Not found", { status: 404 });
  return createStagingPlayerCredentials(request, {
    environment, database: await db(),
    session: async req => (await (await getAuth()).api.getSession({ headers: req.headers }))?.user ?? null,
    contact: async id => (await getPlayerContact(await ghlConfig(), id))?.contact,
  });
}
