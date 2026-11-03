import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { templateModule } from "../src/embed";

/** Writes src/template-text.ts from src/welcome-template.md (the Worker bundles TypeScript, not Markdown). `pnpm run template:embed`; a test fails when the two differ. */
const source = readFileSync(resolve("src/welcome-template.md"), "utf8");
writeFileSync(resolve("src/template-text.ts"), templateModule(source));
console.log("src/template-text.ts written from src/welcome-template.md");
