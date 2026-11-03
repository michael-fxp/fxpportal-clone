/** Redaction used by helium.ts (plan 0058): secret-looking URL query values and console text become [redacted]. */
export const REDACTED = "[redacted]";
const SECRET_PARAM = /token|key|secret|password|passwd|code|auth|session|signature|sig|credential|jwt/i;

export const redactUrl = (raw: string): string => {
  try {
    const url = new URL(raw);
    if (url.username || url.password) { url.username = ""; url.password = ""; }
    for (const name of [...url.searchParams.keys()]) if (SECRET_PARAM.test(name)) url.searchParams.set(name, REDACTED);
    return url.toString().replaceAll(encodeURIComponent(REDACTED), REDACTED);
  } catch { return raw.length > 300 ? `${raw.slice(0, 300)}...` : raw; }
};

export const redactText = (text: string): string =>
  text
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`)
    .replace(/\b(authorization|cookie|set-cookie|token|secret|password|api[_-]?key|access[_-]?token|refresh[_-]?token|session)(["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, `$1$2${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, REDACTED)
    .replace(/https?:\/\/[^\s"')]+/g, match => redactUrl(match));

