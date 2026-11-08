import { redirect } from "next/navigation";
import { VideoAdminBoard } from "@/components/video-boards";
import { canManageVideos } from "@/lib/video";
import { session } from "@/server/auth";

export const dynamic = "force-dynamic";

/** Video Highlights admin board (plan 0076): every video, for admins only. Anyone else goes to /forbidden; the API checks every request. */
export default async function VideoPage() {
  const current = await session();
  if (!current?.user || !canManageVideos(current.user)) redirect("/forbidden");
  return (
    <div className="admin-grid">
      <div className="page-title"><p className="muted">Check footage, assign an editor and check the finished video.</p><h1>Videos</h1></div>
      <VideoAdminBoard />
    </div>
  );
}
