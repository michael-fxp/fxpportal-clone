import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { setPlayerApprover } from "@/server/user-admin";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setPlayerApprover({ database: await db(), auth: await getAuth() }, request, (await params).id);
}
