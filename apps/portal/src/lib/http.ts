/** Best readable error from a failed API response: JSON `{ error }`, plain text, or a generic fallback. */
export async function failureMessage(res: Response, fallback = "The request failed.") {
  const text = await res.text();
  try { return (JSON.parse(text) as { error?: string }).error || fallback; } catch { return text.trim() || fallback; }
}
