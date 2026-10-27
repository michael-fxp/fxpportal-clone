/**
 * The identity of every record a run writes (plan 0035): easy to recognise and to clean up. The run id is fixed for one run, so the form, the table
 * search and the cleanup all use the same values. Never a real player's data.
 */
const runId = (process.env.E2E_RUN_ID ??= Date.now().toString(36));

export const testPlayer = {
  runId,
  firstName: "PWTest",
  lastName: `Run${runId}`,
  email: `chpecson+pwtest-${runId}@gmail.com`,
  guardianEmail: `chpecson+pwtest-${runId}-parent@gmail.com`,
  parentName: "PWTest Parent",
  whatsapp: "917 123 4567",
  program: "Single Window",
  currency: "USD",
  totalPrice: "1200.00",
  amountPaid: "500.00",
  remaining: "700",
};
/** Submissions written by these tests all have an email that starts with this prefix (the cleanup matches on it). */
export const TEST_EMAIL_PREFIX = "chpecson+pwtest-";

/** A 1x1 PNG, valid for the receipt checks (extension, declared type and first bytes agree). */
export const receipt = {
  name: "pwtest-receipt.png",
  mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
};
