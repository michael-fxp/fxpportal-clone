import { z } from "zod";
import { STORED_TIERS, tierChoiceOk } from "./levels";

/** Issue #815: a level in a form's body: one of the six tiers, or College or academy only where the record already holds it (`stored`). */
export const levelField = (message: string, stored?: string | null) => z.enum(STORED_TIERS, { message }).refine(value => tierChoiceOk(value, stored), message);
