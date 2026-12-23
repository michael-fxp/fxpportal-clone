/**
 * Issue #696: the Highlight Editor of the next video, by true round robin through the active editors in a fixed order (their account IDs, ascending).
 * `last` is the editor the previous round-robin Assign gave a video to (null before the first one). The next video goes to the first editor whose ID comes after it, and after the
 * last editor in the list the rotation wraps to the first. `last` need not be in the list any more: an editor who was disabled or lost the hub is skipped, and one who was added
 * joins at the place their ID sorts to. Null when there are no editors. Pure: the same list and pointer always give the same editor.
 */
export function nextInRotation(editorIds: readonly string[], last: string | null): string | null {
  const order = [...editorIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return order.find(id => last === null || id > last) ?? order[0] ?? null;
}
