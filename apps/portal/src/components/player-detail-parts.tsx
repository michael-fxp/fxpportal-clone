"use client";
import { createContext, useContext } from "react";
import type { ComponentType } from "react";
import dynamic from "next/dynamic";
import { Skeleton } from "@fxp/design-system";
import type { ActivityLog, StaffActivity, StaffRecentActivity } from "./player-activity-log";
import type { CvAdminSummary, CvCard } from "./cv-card";
import type { GhlDetails } from "./player-ghl-details";
import type { PaymentsCard } from "./payments-card";
import type { PlayerEditModal } from "./player-edit-modal";
import type { PlayerPartnersEditor } from "./player-partners-editor";

/**
 * Issue #538 (PRD #535, AC 7): the parts of the Player Detail page that are behind a click (the inactive tabs' bodies, the Edit player and Edit partners modals, the CV
 * card with its PDF preview, the video board, the activity feed). `player-detail.tsx` never imports them: it takes them from this context, whose default loads each one's
 * code with `next/dynamic` only when it first renders (its tab, card or modal opened), with a fitted Skeleton meanwhile. Tests that render the markup with no bundler give
 * the same components eagerly (`tests/player-detail-eager-parts.ts`).
 */
export type DetailParts = {
  PlayerEditModal: ComponentType<Parameters<typeof PlayerEditModal>[0]>;
  PlayerPartnersEditor: ComponentType<Parameters<typeof PlayerPartnersEditor>[0]>;
  PlayerVideoBoard: ComponentType;
  CvCard: ComponentType<Parameters<typeof CvCard>[0]>;
  CvAdminSummary: ComponentType<Parameters<typeof CvAdminSummary>[0]>;
  PaymentsCard: ComponentType<Parameters<typeof PaymentsCard>[0]>;
  ActivityLog: ComponentType<Parameters<typeof ActivityLog>[0]>;
  StaffActivity: ComponentType<Parameters<typeof StaffActivity>[0]>;
  StaffRecentActivity: ComponentType<Parameters<typeof StaffRecentActivity>[0]>;
  GhlDetails: ComponentType<Parameters<typeof GhlDetails>[0]>;
};

const block = (height: number, label = "Loading") => function Loading() { return <Skeleton height={height} label={label} />; };
const rows = (count: number, label: string) => function Loading() { return <Skeleton variant="table-rows" rows={count} columns={1} rowHeight={52} label={label} />; };

/** The default: every part loaded on first render. A modal shows nothing while its code loads (it opens a moment later); a section shows a placeholder of its size. */
export const lazyParts: DetailParts = {
  PlayerEditModal: dynamic(() => import("./player-edit-modal").then(module => module.PlayerEditModal), { loading: () => null }),
  PlayerPartnersEditor: dynamic(() => import("./player-partners-editor").then(module => module.PlayerPartnersEditor), { loading: () => null }),
  PlayerVideoBoard: dynamic(() => import("./player-video-board").then(module => module.PlayerVideoBoard), { loading: block(480, "Loading the video board") }),
  CvCard: dynamic(() => import("./cv-card").then(module => module.CvCard), { loading: block(320, "Loading the CV") }),
  CvAdminSummary: dynamic(() => import("./cv-card").then(module => module.CvAdminSummary), { loading: block(160, "Loading the CV") }),
  PaymentsCard: dynamic(() => import("./payments-card").then(module => module.PaymentsCard), { loading: block(360, "Loading the payments") }),
  ActivityLog: dynamic(() => import("./player-activity-log").then(module => module.ActivityLog), { loading: rows(6, "Loading the activity") }),
  StaffActivity: dynamic(() => import("./player-activity-log").then(module => module.StaffActivity), { loading: rows(6, "Loading the activity") }),
  StaffRecentActivity: dynamic(() => import("./player-activity-log").then(module => module.StaffRecentActivity), { loading: rows(5, "Loading the latest events") }),
  GhlDetails: dynamic(() => import("./player-ghl-details").then(module => module.GhlDetails), { loading: block(480, "Loading the GHL fields") }),
};

export const DetailPartsContext = createContext<DetailParts>(lazyParts);
export const useDetailParts = () => useContext(DetailPartsContext);
