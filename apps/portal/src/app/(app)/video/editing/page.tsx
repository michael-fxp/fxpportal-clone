import { redirect } from "next/navigation";
import { VideoEditorBoard } from "@/components/video-boards";
import { canUseEditingBoard } from "@/lib/video";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Video Highlights editor board (plan 0076): admins, and staff with the Highlight Editors hub, who see only the videos assigned to them. Anyone else goes to /forbidden; the API checks every request. */
export default async function VideoEditingPage() {
  const current = await session();
  if (!current?.user || !canUseEditingBoard(current.user)) redirect("/forbidden");
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Editor&apos;s Task Board</h1>
      <VideoEditorBoard />
    </div>
  );
}
