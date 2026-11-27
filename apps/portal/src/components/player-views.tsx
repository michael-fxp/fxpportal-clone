"use client";
import { useEffect, useState } from "react";
import { ActionMenu, Alert, Button, buttonClass, ConfirmModal, Icon, Modal, PromptModal, useToast } from "@fxp/design-system";
import type { ActionMenuEntry } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";

/**
 * Saved views of the Players list (issue #153, plan 0115 PR C): "Save view" stores the current query under a name; the "Saved views" menu opens one, and
 * "Manage saved views" renames or deletes them. Each admin sees only their own (`/api/players/views`). A view holds the list query without the page and never the selection.
 */
export type SavedView = { id: string; name: string; query: string };
const NAME_MAX = 60;
const send = (url: string, method: string, body?: unknown) => fetch(url, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const viewUrl = (id: string) => `/api/players/views/${encodeURIComponent(id)}`;

/** `current` is the page's query without the page (the form a view stores), so the menu can name the view that is open. */
export function PlayerViewsMenu({ current, onOpen }: { current: string; onOpen: (query: string) => void }) {
  const { toast } = useToast();
  const [views, setViews] = useState<SavedView[] | null>(null), [loadError, setLoadError] = useState("");
  const [prompt, setPrompt] = useState<{ mode: "save" } | { mode: "rename"; view: SavedView } | null>(null);
  const [managing, setManaging] = useState(false), [deleting, setDeleting] = useState<SavedView | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const response = await fetch("/api/players/views");
        if (!response.ok) throw new Error(await failureMessage(response, "Saved views could not be loaded."));
        const body = await response.json() as { views: SavedView[] };
        if (live) setViews(body.views);
      } catch (failure) { if (live) setLoadError(failure instanceof Error ? failure.message : "Saved views could not be loaded."); }
    })();
    return () => { live = false; };
  }, []);

  const byName = (list: SavedView[]) => [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const open = views?.find(view => view.query === current);

  async function submitName(name: string) {
    if (!prompt || busy) return;
    setBusy(true); setError("");
    try {
      const response = prompt.mode === "save" ? await send("/api/players/views", "POST", { name, query: current }) : await send(viewUrl(prompt.view.id), "PATCH", { name });
      if (!response.ok) throw new Error(await failureMessage(response, "The view could not be saved. Try again."));
      const { view } = await response.json() as { view: SavedView };
      setViews(list => byName([...(list ?? []).filter(item => item.id !== view.id), view]));
      toast(prompt.mode === "save" ? `View "${view.name}" saved` : `View renamed to "${view.name}"`);
      setPrompt(null);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The view could not be saved. Try again."); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!deleting || busy) return;
    setBusy(true); setError("");
    try {
      const response = await send(viewUrl(deleting.id), "DELETE");
      if (!response.ok && response.status !== 404) throw new Error(await failureMessage(response, "The view could not be deleted. Try again."));
      const gone = deleting;
      setViews(list => (list ?? []).filter(item => item.id !== gone.id));
      toast(`View "${gone.name}" deleted`); setDeleting(null);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The view could not be deleted. Try again."); }
    finally { setBusy(false); }
  }

  const items: ActionMenuEntry[] = views?.length
    ? [...views.map(view => ({ label: view === open ? `${view.name} (open)` : view.name, onSelect: () => onOpen(view.query) })), { divider: true }, { label: "Manage saved views", onSelect: () => setManaging(true) }]
    : [{ label: loadError || (views ? "No saved views yet" : "Loading saved views…"), onSelect: () => undefined, disabled: true }];
  const startPrompt = (next: NonNullable<typeof prompt>) => { setError(""); setPrompt(next); };

  return (
    <span className="players-views">
      <Button type="button" variant="secondary" size="small" icon="bookmark" onClick={() => startPrompt({ mode: "save" })}>Save view</Button>
      <ActionMenu label={`Saved views${views ? `, ${views.length}` : ""}${open ? `, ${open.name} open` : ""}`} items={items} className={buttonClass({ variant: "secondary", size: "small", className: "players-views__trigger" })}>
        <span className="players-views__name">{open ? open.name : "Saved views"}</span><Icon name="chevron" size={14} />
      </ActionMenu>
      {prompt && <PromptModal open title={prompt.mode === "save" ? "Save this view" : "Rename view"} label="View name" maxLength={NAME_MAX}
        description={prompt.mode === "save" ? "Saves the tab, search, filters, sort, page size, view and columns. Only you see your views." : undefined}
        initialValue={prompt.mode === "rename" ? prompt.view.name : ""} placeholder="For example EU strikers under 21" help={`Up to ${NAME_MAX} characters. You can save up to 20 views.`}
        confirmLabel={prompt.mode === "save" ? "Save view" : "Rename"} busy={busy} error={error} onSubmit={name => void submitName(name)} onClose={() => setPrompt(null)} />}
      {managing && !prompt && !deleting && <Modal open title="Saved views" description="Only you see these views." onClose={() => setManaging(false)}
        footer={<Button type="button" variant="secondary" onClick={() => setManaging(false)}>Done</Button>}>
        {views?.length ? <ul className="players-views__list">
          {views.map(view => <li key={view.id}>
            <span className="players-views__item">{view.name}</span>
            <Button type="button" variant="clear" size="small" onClick={() => { setManaging(false); onOpen(view.query); }}>Open<span className="sr-only"> {view.name}</span></Button>
            <Button type="button" variant="clear" size="small" icon="edit" onClick={() => startPrompt({ mode: "rename", view })}>Rename<span className="sr-only"> {view.name}</span></Button>
            <Button type="button" variant="clear" size="small" icon="trash" onClick={() => { setError(""); setDeleting(view); }}>Delete<span className="sr-only"> {view.name}</span></Button>
          </li>)}
        </ul> : <Alert tone="info">No saved views yet. Use Save view to keep the current list.</Alert>}
      </Modal>}
      {deleting && <ConfirmModal open tone="danger" title="Delete view" description={`Delete the view "${deleting.name}"? The players are not changed.`} confirmLabel="Delete view"
        busy={busy} error={error} onConfirm={() => void remove()} onClose={() => setDeleting(null)} />}
    </span>
  );
}
