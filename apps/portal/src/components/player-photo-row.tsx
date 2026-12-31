"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { ActionStack, Alert, Avatar, Button, FileButton, Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle, useConfirm } from "@fxp/design-system";
import { PLAYER_PHOTO_API, PLAYER_PHOTO_COPY as COPY } from "@/lib/player-photo";
import { PHOTO_ACCEPT, photoProblem } from "@/lib/video-files";
import { failureMessage } from "@/lib/http";

/**
 * Issue #906: Me's Profile photo row: the photo, else the initials, with Add photo, or Change and Remove (which asks first). The photo shows here at once; the refresh brings it to the
 * rest of the page. `locked` is why a read-only player cannot change it: the row then has no buttons.
 */
export function PlayerPhotoRow({ name, photo: saved, locked }: { name: string; photo: string | null; locked?: string }) {
  const router = useRouter(), askConfirm = useConfirm();
  const [photo, setPhoto] = useState(saved), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function send(init: RequestInit, done: string, failed: string) {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch(PLAYER_PHOTO_API, init);
      if (!response.ok) { setNotice({ tone: "error", text: await failureMessage(response, failed) }); return; }
      setPhoto((await response.json() as { photo: string | null }).photo);
      setNotice({ tone: "success", text: done });
      router.refresh();
    } catch { setNotice({ tone: "error", text: "Unable to connect. Please try again." }); }
    finally { setBusy(false); }
  }
  const upload = (file: File) => send({ method: "POST", headers: { "content-type": file.type }, body: file }, COPY.saved, COPY.saveFailed);
  async function remove() {
    if (await askConfirm({ title: COPY.removeTitle, body: COPY.removeBody, confirmLabel: COPY.removeConfirm, tone: "danger" })) await send({ method: "DELETE" }, COPY.removed, COPY.removeFailed);
  }
  return (
    <ActionStack notice={notice && <Alert tone={notice.tone}>{notice.text}</Alert>}>
      <Item variant="outline">
        <ItemMedia><Avatar key={photo} name={name} src={photo ?? undefined} size="lg" decorative /></ItemMedia>
        <ItemContent>
          <ItemTitle>{COPY.title}</ItemTitle>
          <ItemDescription>{COPY.who} {locked ?? COPY.help}</ItemDescription>
        </ItemContent>
        {!locked && <ItemActions>
          <FileButton accept={PHOTO_ACCEPT} disabled={busy} validate={photoProblem} onReject={text => setNotice({ tone: "error", text })} onFile={file => void upload(file)} aria-label={photo ? "Change profile photo" : undefined}>{photo ? "Change" : "Add photo"}</FileButton>
          {photo && <Button type="button" size="small" variant="secondary" icon="trash" disabled={busy} aria-label="Remove profile photo" onClick={() => void remove()}>Remove</Button>}
        </ItemActions>}
      </Item>
    </ActionStack>
  );
}
