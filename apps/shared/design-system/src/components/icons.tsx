/**
 * `<Icon name>`: a Phosphor icon by name (add new ones to ./icon-map.ts). Issue #660: `#icon` (package.json `imports`) picks one of 3 builds of it so the 87 KB map
 * reaches the browser only where it is needed:
 * - server components (`react-server`): ./icon.server.tsx draws from the full map on the server;
 * - client components: ./icon.browser.tsx (and ./icon.node.tsx for their server render and tests) draw from `IconMapContext`, which holds the 20 core icons
 *   (./icon-core.ts) unless a `FullIconMap` (./full-icon-map.tsx) gives the full map. Any other name draws from the full map, loaded as its own chunk in the browser.
 * This module imports no "use client" module: a server component that imports it would make that module (and its chunks) part of the page's client JavaScript.
 */
export { Icon } from "#icon";
export type { IconName } from "./icon-map";
