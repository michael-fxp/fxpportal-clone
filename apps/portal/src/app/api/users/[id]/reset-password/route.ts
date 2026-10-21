import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { resetDefaultPassword } from "@/server/reset-default-password";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return resetDefaultPassword(await db(), await getAuth(), request, (await params).id);
}
