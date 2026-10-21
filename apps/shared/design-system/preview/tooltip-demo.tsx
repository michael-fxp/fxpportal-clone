import { Icon, IconButton, Tooltip } from "@fxp/design-system";

/** Dark and light tooltips; hover or focus the buttons. The last button is disabled and still shows its tooltip. */
export function TooltipDemo() {
  return (
    <div style={{ display: "flex", gap: 16, padding: "24px 8px" }}>
      <Tooltip content="Tooltip" shortcutIcon="command"><IconButton aria-label="Dark tooltip"><Icon name="copy" /></IconButton></Tooltip>
      <Tooltip content="Tooltip" shortcutIcon="command" tone="light"><IconButton aria-label="Light tooltip"><Icon name="eye" /></IconButton></Tooltip>
      <Tooltip content="Open" shortcut="O" placement="bottom"><IconButton aria-label="Below"><Icon name="check" /></IconButton></Tooltip>
      <Tooltip content="Coming soon"><IconButton aria-label="Disabled" disabled><Icon name="pause" /></IconButton></Tooltip>
    </div>
  );
}
