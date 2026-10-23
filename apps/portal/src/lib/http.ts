/** Best readable error from a failed API response: JSON `{ error }`, plain text, or a generic fallback. */
export async function failureMessage(res: Response, fallback = "The request failed.") {
  const text = await res.text();
  try { return (JSON.parse(text) as { error?: string }).error || fallback; } catch {
    // An error page from the platform (Cloudflare HTML, for example) is never shown to the user.
    const plain = text.trim();
    return plain && plain.length <= 200 && !/<[a-z!][^>]*>/i.test(plain) ? plain : fallback;
  }
}
