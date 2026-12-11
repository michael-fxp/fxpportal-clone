import { z } from "zod";
import { LARK_TABS, PLAYER_STATUSES } from "./player-import";

const text = z.string().trim().max(200);
/**
 * The workbook as the browser read it (issue #532): Sheet1's headers and rows (the contact ID, the names and every other cell as text by header), and each status-tab
 * row's name, status (null when blank or unknown), VSL only mark and detail note. Shared by the apply route.
 */
export const larkBody = z.object({
  headers: z.array(z.string().trim().min(1).max(200)).max(200),
  sheet1: z.array(z.object({ contactId: z.string().trim().min(1).max(120), firstName: text, lastName: text, values: z.record(z.string().max(200), z.string().max(2000)) }).strict()).max(5000),
  rows: z.array(z.object({
    tab: z.enum(LARK_TABS), name: text.min(1), status: z.enum(PLAYER_STATUSES).nullable(), vslOnly: z.boolean().optional(), statusText: z.string().max(60).optional(), details: z.string().max(1000).optional(),
  }).strict()).max(5000),
}).strict();
