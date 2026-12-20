import { icons } from "./icon-map";
import { renderIcon } from "./icon-render";
import type { IconProps } from "./icon-render";

/** `<Icon>` in a server component (the `react-server` condition of `#icon`): the full map, drawn on the server, so it costs no client JavaScript. */
export function Icon(props: IconProps) {
  return renderIcon(icons[props.name], props);
}
