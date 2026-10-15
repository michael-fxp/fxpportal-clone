/* Production file store backed by private Cloudflare R2 via authenticated Worker routes. */

function getSession() {
  try { return JSON.parse(sessionStorage.getItem("fxp_session") || "null"); } catch { return null; }
}

function fileEndpoint(key) {
  const session = getSession();
  const encoded = encodeURIComponent(key);
  if (session?.role === "team") return `/team/api/files/${encoded}`;
  if (session?.role === "player") return `/api/player/files/${encoded}`;
  throw new Error("This account cannot access portal files.");
}

export async function savePortalFile(key, file) {
  if (!key || !(file instanceof Blob)) throw new Error("A valid file is required.");
  const endpoint = fileEndpoint(key);
  const response = await fetch(endpoint, {
    method: "PUT",
    credentials: "same-origin",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "X-FXP-File-Name": encodeURIComponent(file.name || "document.pdf")
    },
    body: file
  });
  const data = await response.json();
  if (!response.ok || !data.success) throw new Error(data.error || "Unable to save the portal file.");
  return { key, blob: file, name: file.name || data.name || "document.pdf", type: file.type || "application/octet-stream", size: file.size, updatedAt: new Date().toISOString() };
}

export async function getPortalFile(key) {
  if (!key) return null;
  const response = await fetch(fileEndpoint(key), { credentials: "same-origin" });
  if (response.status === 404) return null;
  if (!response.ok) {
    let message = "Unable to load the portal file.";
    try { message = (await response.json()).error || message; } catch {}
    throw new Error(message);
  }
  const blob = await response.blob();
  const name = decodeURIComponent(response.headers.get("X-FXP-File-Name") || "document.pdf");
  return { key, blob, name, type: blob.type, size: blob.size, updatedAt: "" };
}

export async function deletePortalFile(key) {
  if (!key) return;
  const session = getSession();
  if (session?.role !== "team") throw new Error("Only staff can delete portal files.");
  const response = await fetch(fileEndpoint(key), { method: "DELETE", credentials: "same-origin" });
  if (!response.ok) throw new Error("Unable to delete the portal file.");
}
