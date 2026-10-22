import { useId } from "react";
import { channelIcons } from "../data/channel-icons";
import { Icon } from "./icons";
import { cx } from "./utils";

/** Keys `ChannelLogo` can draw: the brand marks in `data/channel-icons.ts`, plus the generic `bank`. */
export const channelLogoNames = Object.keys(channelIcons).filter(name => name !== "arrow-square-out");

// Gradient and reference ids inside a logo must be unique per instance (the trigger and the open list can show the same logo twice).
const scopeIds = (svg: string, id: string) => svg
  .replace(/id="([^"]+)"/g, (_, key) => `id="${id}-${key}"`)
  .replace(/url\(#([^)]+)\)/g, (_, key) => `url(#${id}-${key})`)
  .replace(/href="#([^"]+)"/g, (_, key) => `href="#${id}-${key}"`);

/**
 * Payment-provider mark by key ("zoho", "shopify", "wise", "revolut", "airwallex", "bank"). Brand marks are the supplied logos (exempt from the
 * Phosphor rule); the generic bank mark is the Phosphor `bank` icon. Decorative: pair it with the provider's name. Returns nothing for an unknown key.
 */
export function ChannelLogo({ name, className }: { name: string; className?: string }) {
  const id = "logo" + useId().replaceAll(":", "");
  if (name === "bank") return <i className={cx("channel-logo", "channel-logo-bank", className)}><Icon name="bank" size={16} /></i>;
  const svg = channelIcons[name];
  if (!svg || name === "arrow-square-out") return null;
  return <i className={cx("channel-logo", "channel-logo-" + name, className)} dangerouslySetInnerHTML={{ __html: scopeIds(svg, id) }} />;
}
