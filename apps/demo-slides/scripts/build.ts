import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PKG_ROOT = path.resolve(HERE, "..");

/** The font files theme.css loads, relative to geist/dist/fonts. */
export const DECK_FONTS = ["geist-sans/Geist-Variable.woff2", "geist-mono/GeistMono-Variable.woff2"];

export function buildDeck(rootDir = PKG_ROOT): string {
  const distDir = path.join(rootDir, "dist");
  const revealDistSrc = path.join(rootDir, "node_modules", "reveal.js", "dist");

  if (!existsSync(revealDistSrc)) {
    throw new Error(`reveal.js dist not found at ${revealDistSrc}. Run pnpm install first.`);
  }

  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  cpSync(path.join(rootDir, "index.html"), path.join(distDir, "index.html"));
  cpSync(path.join(rootDir, "theme.css"), path.join(distDir, "theme.css"));

  const shotsSrc = path.join(rootDir, "shots");
  if (existsSync(shotsSrc)) {
    cpSync(shotsSrc, path.join(distDir, "shots"), { recursive: true });
  }

  cpSync(revealDistSrc, path.join(distDir, "reveal"), { recursive: true });

  // The portal's fonts, Geist and Geist Mono, so the offline deck and the PDF use them too.
  const fontsSrc = path.join(rootDir, "node_modules", "geist", "dist", "fonts");
  for (const file of DECK_FONTS) cpSync(path.join(fontsSrc, file), path.join(distDir, "fonts", file));

  return distDir;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const distDir = buildDeck();
  console.log(`Built offline slide deck to ${distDir}`);
}
