/** Issue #268, slice B: the signed-in partner of a partner API request (`allowPartner`); null for no session. Any other role is refused by the route's `can()` check. */
export async function partnerSessionUser(request: Request) {
  const { getAuth } = await import("./auth");
  return (await (await getAuth()).api.getSession({ headers: request.headers, allowPartner: true }))?.user ?? null;
}
