import { PriceBookEditor } from "@/components/price-book-editor";
import { db } from "@/server/db";
import { readPriceBook } from "@/server/price-book";
import { staffPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** The Price Book (issue #174): admins add and edit the price rows and assign each closer to a list. Everyone else goes to /forbidden; the API checks every request. */
export default async function PriceBookPage() {
  await staffPage("priceBook.manage");
  return <PriceBookEditor initial={await readPriceBook(await db())} />;
}
