import { createAvatar } from "@dicebear/core";
import * as lorelei from "@dicebear/lorelei";

const cache = new Map<string, string>();

/**
 * The DiceBear Lorelei avatar for a seed (usually the person's email) as an SVG data URI. Drawn here, in the browser or on the server: the seed is never sent
 * to DiceBear or anywhere else. The seed is trimmed and lower-cased, so the same email always gives the same face.
 */
export function avatarArt(seed: string): string {
  const key = seed.trim().toLowerCase();
  let uri = cache.get(key);
  if (!uri) {
    uri = createAvatar(lorelei, { seed: key }).toDataUri();
    if (cache.size > 500) cache.clear();
    cache.set(key, uri);
  }
  return uri;
}

/** Lorelei artwork by Lisa Wischofsky (CC0 1.0) in its original colours, seeded with the stable account ID. */
export function playerAvatarArt(seed: string): string | undefined {
  try {
    return createAvatar(lorelei, { seed }).toDataUri();
  } catch {
    return undefined;
  }
}
