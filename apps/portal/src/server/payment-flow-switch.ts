/**
 * The new payment flow's switch (plan 0108, item 13), apart from payment-flow.ts so a caller that only reads the switch does not load the whole flow (issue #545).
 * The D1 setting or the env value `PAYMENT_FLOW_V2`; either one "on" turns new records to the new flow. Off on any read failure.
 */
export const FLOW_SETTING = "payment_flow_v2";
export async function newFlowEnabled(database: D1Database, envFlag: string | undefined): Promise<boolean> {
  if (envFlag?.trim().toLowerCase() === "on") return true;
  try { return (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(FLOW_SETTING).first<{ value: string }>())?.value === "on"; }
  catch { console.error(JSON.stringify({ event: "payment_flow_setting_failed" })); return false; }
}
