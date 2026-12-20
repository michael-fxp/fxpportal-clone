import { lazy, Suspense, useContext } from "react";
import { IconMapContext } from "./icon-context";
import { renderIcon } from "./icon-render";
import type { IconProps } from "./icon-render";

/** The full map as its own chunk, loaded only when a client `<Icon>` draws a name outside the context's map. */
const FullMapIcon = lazy(async () => {
  const { icons } = await import("./icon-map");
  return { default: (props: IconProps) => renderIcon(icons[props.name], props) };
});

/** `<Icon>` in the browser: the context's glyph, or the full map's in a Suspense boundary, the same tree as on the server (./icon.node.tsx), so hydration matches. */
export function Icon(props: IconProps) {
  const Glyph = useContext(IconMapContext)[props.name];
  return Glyph ? renderIcon(Glyph, props) : <Suspense fallback={null}><FullMapIcon {...props} /></Suspense>;
}
