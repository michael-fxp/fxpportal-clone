import type { EditKind, EditUpload, EditUploadStart } from "./video-files";

/**
 * The browser side of the editor's chunked uploads (plan 0094, five items since issue #699): start, send each part in order (each retried up to 3 times with a growing wait), then complete.
 * Cancel (the signal) or a refused part aborts the upload on the server, so nothing is stored. Parts already sent are not sent again while the page is open; a reload starts over.
 * `fetcher` and `wait` are parameters so the tests can drive it without a network or a clock.
 */
export const UPLOAD_FAILED = "The file could not be uploaded. Try again.";
export const UPLOAD_CANCELLED = "Upload cancelled.";
export const PART_TRIES = 3;
type Options = { onProgress?: (percent: number) => void; signal?: AbortSignal; fetcher?: typeof fetch; wait?: (ms: number) => Promise<void> };

async function problemOf(response: Response) {
  try { return ((await response.json()) as { error?: string }).error || UPLOAD_FAILED; } catch { return UPLOAD_FAILED; }
}

export async function uploadInParts(videoId: string, kind: EditKind, file: Blob & { name: string }, options: Options = {}): Promise<EditUpload> {
  const fetcher = options.fetcher ?? fetch, wait = options.wait ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const base = `/api/videos/${encodeURIComponent(videoId)}/files`, signal = options.signal;
  const json = { "content-type": "application/json" };
  const started = await fetcher(`${base}?kind=${kind}`, { method: "POST", headers: json, body: JSON.stringify({ size: file.size, name: file.name }), signal });
  if (!started.ok) throw new Error(await problemOf(started));
  const { id, uploadId, partSize } = (await started.json()) as EditUploadStart;
  // The ID alone cannot tell a final video from an IG Reel, so every later step names the item.
  const fileBase = `${base}/${encodeURIComponent(id)}`, query = `uploadId=${encodeURIComponent(uploadId)}&kind=${kind}`;
  const abort = () => fetcher(`${fileBase}?${query}`, { method: "DELETE" }).catch(() => undefined);
  const total = Math.max(1, Math.ceil(file.size / partSize)), parts: { partNumber: number; etag: string }[] = [];
  try {
    for (let partNumber = 1; partNumber <= total; partNumber++) {
      const body = file.slice((partNumber - 1) * partSize, Math.min(file.size, partNumber * partSize));
      for (let attempt = 1; ; attempt++) {
        if (signal?.aborted) throw new Error(UPLOAD_CANCELLED);
        let response: Response | undefined;
        try { response = await fetcher(`${fileBase}/parts/${partNumber}?${query}`, { method: "PUT", body, signal }); } catch (error) { if (signal?.aborted) throw new Error(UPLOAD_CANCELLED); void error; }
        if (response?.ok) { parts.push((await response.json()) as { partNumber: number; etag: string }); break; }
        // A refusal in words (wrong type, too large, not allowed) is final; a dropped connection or a server error is tried again.
        if (response && response.status < 500 && response.status !== 429) throw new Error(await problemOf(response));
        if (attempt >= PART_TRIES) throw new Error(response ? await problemOf(response) : UPLOAD_FAILED);
        await wait(1000 * 2 ** (attempt - 1));
      }
      options.onProgress?.(Math.round((partNumber / total) * 99));
    }
    const done = await fetcher(`${fileBase}/complete?kind=${kind}`, { method: "POST", headers: json, body: JSON.stringify({ uploadId, size: file.size, parts }), signal });
    if (!done.ok) throw new Error(await problemOf(done));
    options.onProgress?.(100);
    return (await done.json()) as EditUpload;
  } catch (error) {
    await abort();
    throw error instanceof Error && signal?.aborted ? new Error(UPLOAD_CANCELLED) : error;
  }
}
