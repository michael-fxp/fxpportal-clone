import { getAuth } from "@/server/auth";
import { db } from "@/server/db";
import { adminPasswordReset } from "@/server/admin-password-reset";

/** Admin only: reset an Admin, Staff or Closer password. Body: `password`, write-only, the generated starting password (16 characters); it is never returned. Signs the user out. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return adminPasswordReset(await db(), await getAuth(), request, (await params).id);
}
