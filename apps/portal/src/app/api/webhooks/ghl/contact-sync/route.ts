/** Receives a GHL outbound contact webhook and echoes its JSON payload. */
export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  return Response.json(payload);
}
