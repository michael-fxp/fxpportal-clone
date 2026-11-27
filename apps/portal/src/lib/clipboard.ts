/**
 * Copy text that is still being fetched (issue #153, plan 0115 PR C: the bulk Copy). Safari drops the click's user activation across an `await`, so
 * `await fetch(); await navigator.clipboard.writeText()` fails there. Instead the click calls `navigator.clipboard.write` at once with a `ClipboardItem` whose
 * text is the fetch's promise. Where `ClipboardItem` is missing, or the browser refuses that write, the text is written with `writeText` after the fetch.
 * A failed fetch rejects with its own error, so the caller shows its message; a refused clipboard rejects with `ClipboardRefused`.
 */
export class ClipboardRefused extends Error { constructor() { super("Could not copy"); } }

type ItemConstructor = new (items: Record<string, Blob | Promise<Blob>>) => unknown;
export type ClipboardDeps = {
  clipboard?: { write?: (items: never[]) => Promise<void>; writeText?: (text: string) => Promise<void> };
  Item?: ItemConstructor;
};
const browser = (): ClipboardDeps => ({
  clipboard: typeof navigator === "undefined" ? undefined : navigator.clipboard as ClipboardDeps["clipboard"],
  Item: typeof ClipboardItem === "undefined" ? undefined : ClipboardItem as unknown as ItemConstructor,
});

/** Call it synchronously inside the click handler, with the fetch already started. Resolves with the text that was written. */
export async function copyFetched(text: Promise<string>, deps: ClipboardDeps = browser()): Promise<string> {
  const { clipboard, Item } = deps;
  // A rejection is read below; this keeps it from being reported as unhandled meanwhile.
  text.catch(() => undefined);
  if (clipboard?.write && Item) {
    try {
      const blob = text.then(value => new Blob([value], { type: "text/plain" }));
      blob.catch(() => undefined);
      await clipboard.write([new Item({ "text/plain": blob }) as never]);
      return await text;
    } catch {
      // The fetch failed: its error wins. Otherwise the browser refused this write (no promise support, or no permission): try writeText below.
      await text;
    }
  }
  const value = await text;
  if (!clipboard?.writeText) throw new ClipboardRefused();
  try { await clipboard.writeText(value); } catch { throw new ClipboardRefused(); }
  return value;
}
