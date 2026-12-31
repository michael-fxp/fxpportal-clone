import { ActionCard, HomeGreeting, HomeHeader, HomeResultRow, HomeSection, SampleBlock, StatTile, StatTiles, StatusCard, UnlockCard, actionCardButtonClass } from "@fxp/design-system";
import { UNLOCK_TITLE } from "@/lib/migrated-access";
import type { ReactNode } from "react";
import { PLAYER_OPPORTUNITIES, STAGE_TOTAL } from "@/lib/player-stage";
import type { HomeWelcomeVideo } from "@/lib/player-tasks";
import type { PaidHome } from "@/server/paid-home";
import { SettleDateCard } from "./settle-date-card";
import { ShortlistCards } from "./shortlist-form-card";
import { WelcomeVideoCard } from "./welcome-video";
import { PayRestCard } from "./pay-rest-card";
import { NextWindowCard } from "./next-window-card";

/**
 * The live player's Home (issue #229, Premium Directions screen 08): "Good morning JORDAN", YOUR STATUS (stage, "Stage x of 5 · updated today", dots), the gold ONE THING TODAY card,
 * the two stat tiles (days to the window, new opportunities that fit) and one result FROM THE FXP NETWORK. A block with no data is hidden. Markup only: the page passes the data.
 * Issue #272: in the portal preview (`preview`) the blocks that hold made-up content (`sample`) carry the "Sample" tag, and the opportunities tile links to `href` (the payment step).
 */
export type PaidHomeBlock = "status" | "oneThing" | "result";
export function PaidHomeView({ home, preview, header, welcomeVideo = null }: { home: PaidHome; welcomeVideo?: HomeWelcomeVideo | null; preview?: { sample: readonly PaidHomeBlock[]; href: string };
  /** Screen 08 on a live screen (the shell has no top bar there): the one header row (logo, the player's `avatar` (issue #906), greeting and name, the bell in `actions`) in place of the greeting. */
  header?: { avatar?: ReactNode; actions?: ReactNode; brand?: (logo: ReactNode) => ReactNode } }) {
  const mark = (block: PaidHomeBlock, node: ReactNode) => (preview?.sample.includes(block) ? <SampleBlock>{node}</SampleBlock> : node);
  return (
    <div className="ds-home">
      {header ? <HomeHeader greeting={home.greeting} name={home.name} avatar={header.avatar} actions={header.actions} brand={header.brand} /> : <HomeGreeting greeting={home.greeting} name={home.name} />}
      {home.status && mark("status", <StatusCard dot="positive" eyebrow="Your status" title={home.status.title} meta={home.status.meta} stage={home.status.stage} total={STAGE_TOTAL} />)}
      {home.unpaidLine && <p className="ds-home-greeting__line">{home.unpaidLine}</p>}
      <WelcomeVideoCard video={welcomeVideo} />
      {/* Issue #762: not in the portal preview, which shows made-up data. */}
      {!preview && <PayRestCard pay={home.payRest ?? null} />}
      {/* Issue #297: while the settle-date question is open it is the one thing today (one gold Save); an agreed due date shows under the card. */}
      {home.oneThing && mark("oneThing", home.settle?.canSet
        ? <SettleDateCard card={home.settle} eyebrow="One thing today" title={home.oneThing.title} />
        : <ActionCard eyebrow="One thing today" title={home.oneThing.title} alert={home.oneThing.alert} action={<a className={actionCardButtonClass} href={home.oneThing.action.href}>{home.oneThing.action.label}</a>} />)}
      {home.nextWindow && <NextWindowCard card={home.nextWindow} />}
      {home.settle && !home.settle.canSet && <SettleDateCard card={home.settle} />}
      {/* Issues #702 and #897: the Shortlist form and, while it is locked, what is left to pay. */}
      {home.shortlist && <ShortlistCards data={home.shortlist} />}
      {/* Issue #502: a migrated player's "To unlock Apply" card: only the missing items (approved CV, linked video), each with its link. */}
      {home.unlock && home.unlock.length > 0 && <UnlockCard eyebrow={UNLOCK_TITLE} items={home.unlock} note={home.unlockNote} />}
      {(home.window || home.opportunities !== null) && (
        <StatTiles>
          {home.window && <StatTile value={home.window.days} label={home.window.label} tone="urgent" />}
          {home.opportunities !== null && <StatTile value={home.opportunities} label="New opportunities that fit you" href={preview?.href ?? PLAYER_OPPORTUNITIES} tone="gold" />}
        </StatTiles>
      )}
      {home.result && (
        <HomeSection title="From the FXP network">
          {mark("result", <HomeResultRow title={`${home.result.label} · ${home.result.outcome}`} description={`${home.result.country} · ${home.result.level} · ${home.result.month}`} />)}
        </HomeSection>
      )}
    </div>
  );
}
