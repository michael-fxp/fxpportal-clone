import { cvAiSettingRoute } from "@/server/cv-ai-setting";
import { db } from "@/server/db";
import { sessionUser } from "@/server/session-user";

/** Issue #817: the "Read CVs with AI" switch in Settings, for admins, on every environment. */
export async function PUT(request: Request) {
  return cvAiSettingRoute(request, { database: db }, await sessionUser(request));
}
