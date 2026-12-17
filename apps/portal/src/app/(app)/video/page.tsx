import { redirect } from "next/navigation";
import { VideoAdminBoard } from "@/components/video-boards";
import { canManageVideos } from "@/lib/video";
import { appPage } from "@/server/staff-page";

export const dynamic = "force-dynamic";

/** Video Highlights admin board (plan 0076): every video, for admins only. Anyone else goes to /forbidden; the API checks every request. */
export default async function VideoPage() {
  const user = await appPage();
  if (!canManageVideos(user)) redirect("/forbidden");
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Videos</h1>
      <VideoAdminBoard />
    </div>
  );
}
