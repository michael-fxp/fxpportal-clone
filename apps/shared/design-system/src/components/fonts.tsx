/** Geist latin, the font of every first paint (#647). It is the file base.css declares, so the bundler gives both one hashed URL. */
const geistLatin = new URL("../assets/fonts/geist-latin.woff2", import.meta.url).href;

/** Preloads Geist latin so it arrives with the stylesheet and text paints once, in Geist. Render it once, in the root layout. A font preload needs `crossOrigin`. */
export function GeistPreload() {
  return <link rel="preload" as="font" type="font/woff2" href={geistLatin} crossOrigin="anonymous" />;
}
