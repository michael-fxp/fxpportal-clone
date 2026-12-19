import { Suspense, useContext } from "react";
import { IconMapContext } from "./icon-context";
import { icons } from "./icon-map";
import { renderIcon } from "./icon-render";
import type { IconProps } from "./icon-render";

function FullMapIcon(props: IconProps) {
  return renderIcon(icons[props.name], props);
}

/** `<Icon>` when a client component renders on the server (and in tests): the same tree as in the browser (./icon.browser.tsx), with the full map at hand. */
export function Icon(props: IconProps) {
  const Glyph = useContext(IconMapContext)[props.name];
  return Glyph ? renderIcon(Glyph, props) : <Suspense fallback={null}><FullMapIcon {...props} /></Suspense>;
}
