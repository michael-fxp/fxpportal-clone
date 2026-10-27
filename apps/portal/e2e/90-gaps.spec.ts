import { test } from "@playwright/test";

/**
 * Requirements of the Construction doc that the portal does not meet yet (plan 0035). They are written as fixme so the report lists them without failing the run;
 * when one is built, turn it into a real test. The duplicate check against existing portal records is built (plan 0039) and is tested in 70-approval.spec.ts.
 */
test.describe("not built yet", () => {
  test.fixme("Next Payment Due shows the due date of the next installment", async () => {});
  test.fixme("Invoice Status shows Pending, Approved, Sent or Paid", async () => {});
  test.fixme("the closer sees their own commissions where the role allows it", async () => {});
  test.fixme("the suggestion list offers 'Create New Player' when no contact matches", async () => {});
  test.fixme("suggestions show a masked email or phone to tell similar names apart", async () => {});
  test.fixme("choosing a suggestion saves the GHL Contact ID on the submission", async () => {});
  test.fixme("a closer can edit a Pending submission (today only a returned one can be corrected)", async () => {});
  test.fixme("Registration Status uses Pending, Approved and Rejected only", async () => {});
});
