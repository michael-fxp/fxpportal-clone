/** Writes src/data/openapi.json from the API route files (src/lib/openapi.ts). Regenerated nightly at 11 PM; run `pnpm openapi` to refresh it sooner. */
import { writeFileSync } from "node:fs";
import { openApiFromDisk } from "./openapi-disk";

writeFileSync("src/data/openapi.json", `${JSON.stringify(openApiFromDisk(), null, 2)}\n`);
console.log("Wrote src/data/openapi.json");
