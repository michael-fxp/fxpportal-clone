import { failureMessage } from "./http";

/**
 * Issue #659: the Edit player modal's save, as one function (no React), so its order and its partial failures are tested. Up to two writes, GHL first:
 * the contact details (PATCH /api/players/<id>: GHL, then the D1 copy) and then the partners (PUT /api/players/<id>/partners: D1 only). A write with nothing to send is skipped.
 * A failure stops the save. What was already written stays written, and `EditSaveError` says which keys and labels, so the modal keeps them as saved and a retry sends the rest.
 */
export class EditSaveError extends Error {
  constructor(message: string, readonly savedKeys: string[] = [], readonly savedLabels: string[] = [], readonly errors: Record<string, string> = {}) { super(message); }
}

export type EditSaveInput = { contactId: string; contact: Record<string, string>; partners?: { key: string; label: string; ids: string[] } };

/** Sends the changes; answers the labels and keys it saved. `request` is `fetch` (a test gives its own). */
export async function sendEdit({ contactId, contact, partners }: EditSaveInput, request: typeof fetch = fetch): Promise<{ labels: string[]; keys: string[] }> {
  const url = `/api/players/${encodeURIComponent(contactId)}`, labels: string[] = [], keys: string[] = [];
  if (Object.keys(contact).length) {
    const response = await request(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ changes: contact }) })
      .catch(() => { throw new EditSaveError("The player could not be saved. Check the connection and try again."); });
    if (!response.ok) {
      const body = await response.clone().json().catch(() => ({})) as { errors?: Record<string, string> };
      throw new EditSaveError(await failureMessage(response, "The player could not be saved. Try again."), [], [], body.errors ?? {});
    }
    labels.push(...((await response.json()) as { fields: string[] }).fields); keys.push(...Object.keys(contact));
  }
  if (partners) {
    const unsent = (reason: string) => new EditSaveError(`${labels.length ? `Saved: ${labels.join(", ")}. ` : ""}${reason}`, keys, labels, { [partners.key]: reason });
    const response = await request(`${url}/partners`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ partnerIds: partners.ids }) })
      .catch(() => { throw unsent("The partners could not be saved. Check the connection and try again."); });
    if (!response.ok) {
      throw unsent(await failureMessage(response, "The partners could not be saved. Try again."));
    }
    labels.push(partners.label); keys.push(partners.key);
  }
  return { labels, keys };
}
