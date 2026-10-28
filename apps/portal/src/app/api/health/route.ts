import { healthBody } from "@/lib/version";
import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";

export async function GET() {
  const environment = await appEnvironment();
  try { await (await db()).prepare("SELECT 1").first(); return Response.json(healthBody(true, environment)); }
  catch { return Response.json(healthBody(false, environment), { status: 503 }); }
}
