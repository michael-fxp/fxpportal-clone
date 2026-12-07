import path from "node:path";
import { fileURLToPath } from "node:url";
import { startStaticServer } from "./server-util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const REVEAL_DIR = path.join(ROOT, "node_modules", "reveal.js", "dist");
const FONTS_DIR = path.join(ROOT, "node_modules", "geist", "dist", "fonts");

const port = Number(process.env.DEMO_SLIDES_PORT ?? "4173");
const host = process.env.DEMO_SLIDES_HOST ?? "127.0.0.1";

const { url, close } = await startStaticServer({
  rootDir: ROOT,
  aliases: { "/reveal/": REVEAL_DIR, "/fonts/": FONTS_DIR },
  host,
  port,
});

console.log(`FXP onboarding slide deck running at ${url}`);
console.log("Use arrow keys to navigate, and press S to open speaker notes.");

const shutdown = async () => {
  await close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
