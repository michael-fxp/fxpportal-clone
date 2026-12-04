import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PUBLISH_HEADER, signPublish, signingKey } from "@fxp/portal-chat/signing";
import type { Delivery } from "@fxp/portal-chat/protocol";
import { MESSAGES_V2_SETTING } from "@/lib/messages";
import { appEnvironment } from "./environment";
import { envValue } from "./runtime-env";

/**
 * Issue #375: the portal's side of live messages. D1 stays the only record: a write is stored first, then published to the portal-chat Worker (service binding CHAT),
 * which pushes it to the open sockets of the conversation. A publish that fails changes nothing stored: it logs `chat_publish_failed` (the event name only) and clients
 * catch up on their next reload. Everything here is behind the `messages_v2` switch.
 */
const log = (event: string) => console.error(JSON.stringify({ event }));

/** The switch: the env value MESSAGES_V2=on, or the D1 setting `messages_v2` = "on" (the `payment_flow_v2` pattern). Off on any read failure. */
export async function messagesV2On(database: D1Database, envFlag: string | undefined): Promise<boolean> {
  if (envFlag?.trim().toLowerCase() === "on") return true;
  try { return (await database.prepare("SELECT value FROM portal_settings WHERE key = ?").bind(MESSAGES_V2_SETTING).first<{ value: string }>())?.value === "on"; }
  catch { log("messages_v2_setting_failed"); return false; }
}
export async function messagesV2Enabled(database: D1Database): Promise<boolean> {
  return messagesV2On(database, await envValue("MESSAGES_V2").catch(() => undefined));
}

/** CHAT_SIGNING_KEY, or the constant development key on a local run only. Undefined on staging or production without the key: no socket is signed. */
export async function chatSigningKey(): Promise<string | undefined> {
  return signingKey(await envValue("CHAT_SIGNING_KEY").catch(() => undefined), await appEnvironment());
}

/** Sends deliveries to the chat Worker. Never throws. */
export type Publisher = (deliveries: Delivery[]) => Promise<void>;
const PUBLISH_URL = "https://portal-chat/publish";

/** A publisher over a binding and a key. Without either, or on any failure or timeout, it logs `chat_publish_failed` and returns. */
export function chatPublisher(binding: Pick<Fetcher, "fetch"> | undefined, key: string | undefined, { timeoutMs = 3000, now = Date.now }: { timeoutMs?: number; now?: () => number } = {}): Publisher {
  return async deliveries => {
    const useful = deliveries.filter(delivery => delivery.events.length);
    if (!useful.length) return;
    try {
      if (!binding || !key) throw new Error("unconfigured");
      const body = JSON.stringify({ deliveries: useful });
      const response = await binding.fetch(PUBLISH_URL, { method: "POST", headers: { "content-type": "application/json", [PUBLISH_HEADER]: await signPublish(key, body, now()) }, body, signal: AbortSignal.timeout(timeoutMs) });
      await response.body?.cancel();
      if (!response.ok) throw new Error("refused");
    } catch { log("chat_publish_failed"); }
  };
}

/** The Worker's publisher: the CHAT binding and the signing key. When the switch is off nothing is published (callers pass no publisher). */
export async function runtimePublisher(): Promise<Publisher> {
  const env = (await getCloudflareContext({ async: true })).env as unknown as { CHAT?: Fetcher };
  return chatPublisher(env.CHAT, await chatSigningKey());
}

/** The messaging routes' deps: with the switch on, a publisher and group counts; off, the database alone (#266 as it was). A failed switch read counts as off. */
export async function liveMessageDeps(database: D1Database): Promise<{ database: D1Database; publish?: Publisher; groups?: boolean }> {
  return await messagesV2Enabled(database) ? { database, publish: await runtimePublisher(), groups: true } : { database };
}

/** The group routes' deps (issue #375): the switch, and while it is on a publisher, the ticket key and, for adding players, the mailer for the one guardian email. */
export async function groupRouteDeps(database: D1Database, request: Request, { mail = false }: { mail?: boolean } = {}) {
  const enabled = await messagesV2Enabled(database);
  if (!enabled) return { database, enabled };
  const { approvalMailer, appBaseUrl } = await import("./approval-notice-runtime");
  const [publish, signingKey, mailer, baseUrl] = await Promise.all([runtimePublisher(), chatSigningKey(), mail ? approvalMailer().catch(() => undefined) : undefined, mail ? appBaseUrl() : undefined]);
  return { database, enabled, publish, signingKey, mailer, baseUrl: baseUrl ?? new URL(request.url).origin };
}
