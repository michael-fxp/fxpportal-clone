import { createContext } from "react";
import { coreIcons } from "./icon-core";
import type { IconGlyphs } from "./icon-map";

/** The glyphs client `<Icon>`s draw from: the core set, or the full map under `FullIconMap`. */
export const IconMapContext = createContext<IconGlyphs>(coreIcons);
