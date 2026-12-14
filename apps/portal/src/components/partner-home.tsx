"use client";
import { NavLink } from "./nav-link";
import { useState } from "react";
import type { ReactNode } from "react";
import { ClubHighlight, EmptyPanel, FactStrip, Icon, Modal, RecordDataTable, SearchField, StatusBadge, ToneChip, buttonClass } from "@fxp/design-system";
import { useLocalTable } from "@/hooks/use-local-table";
import {
  PARTNER_COPY, partnerCvPath, partnerLevelTone, partnerPassportTone, partnerPlayerPath, partnerPlayerSearchText, partnerVideoPath,
} from "@/lib/partner-portal";
import type { PartnerPlayer } from "@/lib/partner-portal";
import { CvPartnerViewer } from "./cv-partner-viewer";

/**
 * The partner pages' body (issue #268). Issue #398: the sidebar, the top bar and the account menu (Sign out) come from the partner layout (`PartnerShell`), so this is
 * only the page's column; it no longer draws the player shell. Issue #473: full content width, as the redesigned staff pages.
 */
export function PartnerFrame({ children }: { children: ReactNode }) {
  return <div className="fxp-stack partner-page">{children}</div>;
}

/** "Position · 19 · EU · Tier 3": the player's facts that are known, in one line. */
export const partnerFacts = (player: PartnerPlayer) => [player.position, player.age === null ? "" : String(player.age), player.passport, player.level].filter(Boolean).join(" · ") || PARTNER_COPY.unknown;

/** The CV state of one player, in words (the tone never carries meaning alone). */
export const PartnerCvBadge = ({ player }: { player: PartnerPlayer }) =>
  <StatusBadge tone={player.cv ? "success" : "neutral"} icon={player.cv ? "file-text" : undefined}>{player.cv ? PARTNER_COPY.cvReady : PARTNER_COPY.cvMissing}</StatusBadge>;
/** The video state of one player, in words. */
export const PartnerVideoBadge = ({ player }: { player: PartnerPlayer }) =>
  <StatusBadge tone={player.video ? "success" : "neutral"} icon={player.video ? "film" : undefined}>{player.video ? PARTNER_COPY.videoReady : PARTNER_COPY.videoMissing}</StatusBadge>;

/** The CV and video states of one player, side by side. */
export function PartnerAssetBadges({ player }: { player: PartnerPlayer }) {
  return <span className="partner-page__badges"><PartnerCvBadge player={player} />{" "}<PartnerVideoBadge player={player} /></span>;
}

/**
 * Issue #473: one player as the modal and the direct page show it: the 4 facts on one strip, then the CV (the confirmed contact-free copy, through the partner route)
 * and the highlight video (through the partner route) side by side, stacked under 1024px, each with its empty state. Never a `/cv/…` or `/card/…` link.
 * The CV stays view-only (plan 0113; owner decision 7 Dec 2026, Brief §13.3: partners get the CV as a hosted link, so no Download CV).
 */
export function PartnerPlayerDetail({ player }: { player: PartnerPlayer }) {
  return (
    <div className="partner-player">
      <FactStrip aria-label={PARTNER_COPY.facts} facts={[
        { label: PARTNER_COPY.position, value: player.position || PARTNER_COPY.unknown },
        { label: PARTNER_COPY.age, value: player.age ?? PARTNER_COPY.unknown, figure: player.age !== null },
        { label: PARTNER_COPY.passport, value: player.passport || PARTNER_COPY.unknown },
        { label: PARTNER_COPY.level, value: player.level || PARTNER_COPY.unknown },
      ]} />
      <div className="partner-player__media">
        <section className="partner-media" aria-label={PARTNER_COPY.cvTitle}>
          <h3 className="ds-club-highlight__title"><Icon name="file-text" size={18} />{PARTNER_COPY.cvTitle}</h3>
          {player.cv ? <CvPartnerViewer src={partnerCvPath(player.ref)} />
            : <EmptyPanel icon="file-dashed" title={PARTNER_COPY.cvEmptyTitle}>{PARTNER_COPY.cvMissingText}</EmptyPanel>}
        </section>
        <div className="partner-media">
          {player.video ? <ClubHighlight title={PARTNER_COPY.videoTitle} src={partnerVideoPath(player.ref)} emptyText={PARTNER_COPY.videoMissingText} />
            : <section className="ds-club-highlight" aria-label={PARTNER_COPY.videoTitle}>
                <h3 className="ds-club-highlight__title"><Icon name="film" size={18} />{PARTNER_COPY.videoTitle}</h3>
                <EmptyPanel icon="video-slash" title={PARTNER_COPY.videoMissing}>{PARTNER_COPY.videoMissingText}</EmptyPanel>
              </section>}
        </div>
      </div>
    </div>
  );
}

/**
 * Issue #268, slice B: the partner's landing page, every player assigned to the partner (owner decision 3). Issue #473: a search and one paged table (20 rows a page);
 * Open shows the player in a modal that keeps the search and the page (the URL does not change; `/partner/players/<ref>` stays for direct links, from the name).
 * `name` is kept for the callers; the page no longer greets.
 */
export function PartnerHome({ players }: { name?: string; players: PartnerPlayer[] }) {
  const table = useLocalTable(players, { text: partnerPlayerSearchText, pageSizes: [20, 10, 50] });
  const [open, setOpen] = useState<PartnerPlayer | null>(null);
  return (
    <PartnerFrame>
      <div className="partner-toolbar">
        <SearchField className="partner-toolbar__search" variant="outline" label={PARTNER_COPY.search} placeholder={PARTNER_COPY.search} shortcut={null} value={table.search} onChange={table.onSearchChange} />
      </div>
      <RecordDataTable label={PARTNER_COPY.playersTitle} rows={table.rows} rowKey={player => player.ref} recordNoun={["player", "players"]} stackOnMobile paginationVariant="compact"
        page={table.page} pages={table.pages} total={table.total} onPageChange={table.onPageChange} pageSize={table.pageSize} pageSizeOptions={[10, 20, 50]} onPageSizeChange={table.onPageSizeChange}
        emptyMessage={players.length ? PARTNER_COPY.noMatch : PARTNER_COPY.noPlayers}
        columns={[
          { key: "player", header: "Player", render: player => (
            <span className="partner-person">
              <span className="partner-person__avatar" aria-hidden="true"><Icon name="user" size={18} /></span>
              <span className="partner-person__text"><NavLink href={partnerPlayerPath(player.ref)}>{player.name}</NavLink><small>{player.position || PARTNER_COPY.unknown}</small></span>
            </span>
          ) },
          { key: "age", header: PARTNER_COPY.age, className: "fxp-figure", render: player => player.age ?? PARTNER_COPY.unknown },
          { key: "passport", header: PARTNER_COPY.passport, render: player => player.passport ? <ToneChip tone={partnerPassportTone(player.passport)}>{player.passport}</ToneChip> : <span className="muted">{PARTNER_COPY.unknown}</span> },
          { key: "level", header: PARTNER_COPY.level, render: player => player.level ? <ToneChip tone={partnerLevelTone(player.level)}>{player.level}</ToneChip> : <span className="muted">{PARTNER_COPY.unknown}</span> },
          { key: "cv", header: PARTNER_COPY.cvTitle, render: player => <PartnerCvBadge player={player} /> },
          { key: "video", header: "Video", render: player => <PartnerVideoBadge player={player} /> },
        ]}
        rowActions={player => (
          <button type="button" className={buttonClass({ variant: "secondary", size: "small" })} aria-label={`${PARTNER_COPY.open} ${player.name}`} onClick={() => setOpen(player)}>{PARTNER_COPY.open}</button>
        )} />
      <p className="muted">{PARTNER_COPY.support}</p>
      {open && (
        <Modal open size="2xl" title={open.name} onClose={() => setOpen(null)} className="partner-player-modal">
          <PartnerPlayerDetail player={open} />
        </Modal>
      )}
    </PartnerFrame>
  );
}
