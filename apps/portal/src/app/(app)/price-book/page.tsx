import { redirect } from "next/navigation";
import { PriceBookEditor } from "@/components/price-book-editor";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { readPriceBook } from "@/server/price-book";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** The Price Book (issue #174): admins add and edit the price rows and assign each closer to a list. Everyone else goes to /forbidden; the API checks every request. */
export default async function PriceBookPage() {
  const current = await session();
  if (!current || !can(current.user, "priceBook.manage")) redirect("/forbidden");
  return (
    <>
      <h1 className="sr-only">Price Book</h1>
      <PriceBookEditor initial={await readPriceBook(await db())} />
    </>
  );
}
