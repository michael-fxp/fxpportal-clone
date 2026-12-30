import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Alert, Item, buttonClass } from "@fxp/design-system";
import { ReadOnlyNotice } from "@/components/read-only-notice";
import { SettleDateCard } from "@/components/settle-date-card";
import { ShortlistFormPage } from "@/components/shortlist-form";
import { ShortlistCards } from "@/components/shortlist-form-card";
import { CV_OWN_FILE } from "@/lib/cv";
import { SHORTLIST_NOT_OPEN } from "@/lib/shortlist-form";
import { youtubeFiles } from "@/lib/video-deliverables";
import { PLAYER_VIDEO_STEP, readOnlyLine } from "@/lib/migrated-access";
import { settleRemainingQuestion } from "@/lib/shortlist";
import { pageHeld } from "@/server/app-gate";
import { accountCompleted } from "@/server/migrated-access";
import { readCv } from "@/server/cv";
import { db } from "@/server/db";
import { ownPlayerContact } from "@/server/own-player-page";
import { envValue } from "@/server/runtime-env";
import { shortlistEnabled } from "@/server/shortlist";
import { VIDEO_FIRST, shortlistFormAccess, shortlistView } from "@/server/shortlist-form";
import { readPlayerVideo } from "@/server/videos";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Shortlist form · FUTXPERFORM" };

const wrap = (children: ReactNode) => <div className="admin-grid"><h1 className="sr-only">Shortlist form</h1>{children}</div>;

/**
 * Issue #702: the player's Shortlist form. 404 while `shortlist_v1` is off. The form shows only when `shortlistFormAccess` opens it (the same check as Home and the API): a player
 * gets it once they are paid in full (issue #897) and their footage is sent (issue #819) or they said they have too few clips (issue #822). Before the last payment is confirmed the page
 * has the locked card and what is left to pay, as on Home; an older member with no portal video and a balance gets the settle-date card. At the video's approval the form has that video's
 * files for YouTube. The contact is the session's own. A failed read of the form shows an error; the files are left out.
 */
export default async function PlayerShortlist() {
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page: read nothing.
  if (await pageHeld()) return null;
  const database = await db();
  if (!(await shortlistEnabled(database))) notFound();
  const { player, own } = await ownPlayerContact();
  if (own.status !== "ready") return wrap(<Alert tone="info">Your profile is being set up. Try again later.</Alert>);
  try {
    // Issue #793: a completed player's Shortlist answers are read only.
    if (await accountCompleted(database, player.id)) return wrap(<ReadOnlyNotice title="Shortlist form" line={readOnlyLine("completed")} />);
    const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || undefined;
    const access = await shortlistFormAccess({ database, zone }, player.id, own.contactId);
    if (access.reason === "off" || access.reason === "owner") notFound();
    if (access.reason === "video") {
      return wrap(<Item variant="outline" tone="warning" icon="video-camera" title="Send your footage first" description={VIDEO_FIRST}
        actions={<a className={buttonClass({ size: "small" })} href={PLAYER_VIDEO_STEP}>Go to your video</a>} />);
    }
    if (access.reason === "payment") return wrap(<ShortlistCards data={{ form: null, locked: true, ...(access.balance ? { balance: access.balance } : {}) }} />);
    if (access.reason === "settle") {
      const { next } = access;
      return wrap(next.card.canSet || next.card.agreedOn
        ? <SettleDateCard card={next.card} title={next.card.settleOn ? undefined : settleRemainingQuestion(next.owingMinor, next.currency)} />
        : <Alert tone="info">{SHORTLIST_NOT_OPEN}</Alert>);
    }
    if (!access.open) return wrap(<Alert tone="info">{SHORTLIST_NOT_OPEN}</Alert>);
    const cvUrl = (await readCv(database, own.contactId).catch(() => null))?.status === "approved" ? CV_OWN_FILE : own.player.cvUrl;
    const [view, video] = await Promise.all([
      shortlistView(database, own.contactId, player.id, access.video, own, cvUrl, undefined, "player", access.link),
      access.video?.status === "done" ? readPlayerVideo(database, own.contactId, player.id).catch(() => { console.error(JSON.stringify({ event: "shortlist_files_failed" })); return null; }) : null,
    ]);
    return <ShortlistFormPage view={view} files={video ? youtubeFiles(video.deliverables, video.finalUrl) : undefined} />;
  } catch {
    console.error(JSON.stringify({ event: "shortlist_page_failed" }));
    return wrap(<Alert tone="error">Your Shortlist form could not be loaded. Try again.</Alert>);
  }
}
