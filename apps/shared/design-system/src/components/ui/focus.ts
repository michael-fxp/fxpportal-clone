/** Focusable elements in document order that the Tab key would reach. Radix's invisible focus guards are not stops. */
function tabbables() {
  const all = [...document.querySelectorAll<HTMLElement>("a[href],button,input,select,textarea,[tabindex]")]
    .filter(element => element.tabIndex >= 0 && !element.matches(":disabled,[hidden] *,input[type=hidden],[data-radix-focus-guard]") && element.getClientRects().length > 0);
  // A group of named radios is one Tab stop: the checked radio, or the first one when none is checked.
  return all.filter(element => {
    if (!(element instanceof HTMLInputElement) || element.type !== "radio" || !element.name) return true;
    const group = all.filter(other => other instanceof HTMLInputElement && other.type === "radio" && other.name === element.name) as HTMLInputElement[];
    return element === (group.find(radio => radio.checked) ?? group[0]);
  });
}

/**
 * Tab and Shift+Tab out of a popover or menu. Radix keeps focus inside them; the design system's pickers and menus let
 * Tab move on (to the first stop after `after`, the trigger by default) and Shift+Tab go back to the trigger, closing on
 * the way. Pickers only leave from their last or first control (`anywhere: false`); a menu leaves from any item, as before.
 * Returns true when it handled the key; the caller then closes the popover.
 */
export function tabOutOf(event: { key: string; shiftKey: boolean; preventDefault: () => void }, content: HTMLElement | null, trigger: HTMLElement | null, { anywhere = false, after }: { anywhere?: boolean; after?: HTMLElement | null } = {}) {
  if (event.key !== "Tab" || !content || !trigger) return false;
  if (!anywhere) {
    const inside = tabbables().filter(element => content.contains(element));
    const edge = event.shiftKey ? inside[0] : inside[inside.length - 1];
    if (inside.length && document.activeElement !== edge) return false;
  }
  event.preventDefault();
  if (event.shiftKey) { trigger.focus(); return true; }
  const order = tabbables().filter(element => !content.contains(element)), end = after ?? trigger;
  const last = order.reduce((found, element, index) => (end === element || end.contains(element) ? index : found), order.indexOf(trigger));
  (order[last + 1] ?? trigger).focus();
  return true;
}

/** For a popover's `onCloseAutoFocus`: when focus has already moved on (Tab, or a dialog an item opened), do not pull it back to the trigger. */
export function keepMovedFocus(event: Event, content: HTMLElement | null) {
  const active = document.activeElement;
  if (active && active !== document.body && !content?.contains(active)) event.preventDefault();
}
