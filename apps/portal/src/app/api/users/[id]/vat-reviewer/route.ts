import { db } from "@/server/db";
import { setVatReviewer } from "@/server/invoices";
import { sessionUser } from "@/server/payment-flow-runtime";

/** A funds reviewer grants or removes the VAT reviewer permission (issue #176). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return setVatReviewer(request, await db(), await sessionUser(request), (await params).id);
}
