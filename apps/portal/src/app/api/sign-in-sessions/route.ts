import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { signInHistory } from "@/server/sign-in-sessions";

export async function GET(request: Request) {
  return signInHistory(await db(), await getAuth(), request);
}
