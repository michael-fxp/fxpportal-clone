import { z } from "zod";
import { STORED_TIERS, currentLevel, tierChoiceOk } from "./levels";

/** Issue #815: a level in a request's body, by its name today: a form opened before the rename still sends the old name. */
export const anyLevelField = (message: string) => z.string({ message }).transform(currentLevel).pipe(z.enum(STORED_TIERS, { message }));
/** One of the seven tiers, or College or academy only where the record already holds it (`stored`). */
export const levelField = (message: string, stored?: string | null) => anyLevelField(message).refine(value => tierChoiceOk(value, stored), message);
