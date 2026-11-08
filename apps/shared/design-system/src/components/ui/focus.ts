/** Focusable elements in document order that the Tab key would reach. */
function tabbables() {
  const all = [...document.querySelectorAll<HTMLElement>("a[href],button,input,select,textarea,[tabindex]")]
    .filter(element => element.tabIndex >= 0 && !element.matches(":disabled,[hidden] *,input[type=hidden]") && element.getClientRects().length > 0);
  // A group of named radios is one Tab stop: the checked radio, or the first one when none is checked.
  return all.filter(element => {
    if (!(element instanceof HTMLInputElement) || element.type !== "radio" || !element.name) return true;
    const group = all.filter(other => other instanceof HTMLInputElement && other.type === "radio" && other.name === element.name) as HTMLInputElement[];
    return element === (group.find(radio => radio.checked) ?? group[0]);
  });
}

/**
 * Tab and Shift+Tab out of a popover's content. Radix keeps focus looping inside a popover; the design system's pickers
 * let Tab leave the last control and Shift+Tab leave the first one, closing the popover on the way. Returns true when it
 * handled the key (the caller closes the popover).
 */
export function tabOutOf(event: KeyboardEvent | { key: string; shiftKey: boolean; preventDefault: () => void }, content: HTMLElement | null, trigger: HTMLElement | null) {
  if (event.key !== "Tab" || !content || !trigger) return false;
  const inside = tabbables().filter(element => content.contains(element));
  const edge = event.shiftKey ? inside[0] : inside[inside.length - 1];
  if (inside.length && document.activeElement !== edge) return false;
  event.preventDefault();
  if (event.shiftKey) { trigger.focus(); return true; }
  const order = tabbables().filter(element => !content.contains(element));
  (order[order.indexOf(trigger) + 1] ?? trigger).focus();
  return true;
}
