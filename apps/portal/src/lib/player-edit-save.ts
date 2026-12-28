import { failureMessage } from "./http";

/**
 * Issue #659: the Edit player modal's save, as one function (no React), so its order and its partial failures are tested. Up to three writes, GHL first:
 * the contact details (PATCH /api/players/<id>: GHL, then the D1 copy), the level range (issue #844, PUT /api/players/<id>/level: GHL, then D1) and then the partners
 * (PUT /api/players/<id>/partners: D1 only). A write with nothing to send is skipped.
 * A failure stops the save. What was already written stays written, and `EditSaveError` says which keys and labels, so the modal keeps them as saved and a retry sends the rest.
 */
export class EditSaveError extends Error {
  constructor(message: string, readonly savedKeys: string[] = [], readonly savedLabels: string[] = [], readonly errors: Record<string, string> = {}) { super(message); }
}

export type EditSaveInput = { contactId: string; contact: Record<string, string>; level?: { key: string; label: string; from: string; to: string }; partners?: { key: string; label: string; ids: string[] } };

/** Sends the changes; answers the labels and keys it saved. `request` is `fetch` (a test gives its own). */
export async function sendEdit({ contactId, contact, level, partners }: EditSaveInput, request: typeof fetch = fetch): Promise<{ labels: string[]; keys: string[] }> {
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
  /** One more write after the contact save: a failure keeps what was saved before it and names the field it was for. */
  async function put(path: string, body: unknown, field: { key: string; label: string }, what: string) {
    const unsent = (reason: string) => new EditSaveError(`${labels.length ? `Saved: ${labels.join(", ")}. ` : ""}${reason}`, [...keys], [...labels], { [field.key]: reason });
    const response = await request(`${url}/${path}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .catch(() => { throw unsent(`The ${what} could not be saved. Check the connection and try again.`); });
    if (!response.ok) throw unsent(await failureMessage(response, `The ${what} could not be saved. Try again.`));
    labels.push(field.label); keys.push(field.key);
  }
  // Issue #844: the level range (GHL takes the upper end, then D1 the range), then the partners (D1 only).
  if (level) await put("level", { from: level.from, to: level.to }, level, "level");
  if (partners) await put("partners", { partnerIds: partners.ids }, partners, "partners");
  return { labels, keys };
}
