import { createElement } from "react";
import { DetailPartsContext } from "../src/components/player-detail-parts";
import type { DetailParts } from "../src/components/player-detail-parts";
import { PlayerDetailView } from "../src/components/player-detail";
import { ActivityLog, StaffActivity, StaffRecentActivity } from "../src/components/player-activity-log";
import { CvAdminSummary, CvCard } from "../src/components/cv-card";
import { GhlDetails } from "../src/components/player-ghl-details";
import { PaymentsCard } from "../src/components/payments-card";
import { PlayerEditModal } from "../src/components/player-edit-modal";
import { PlayerPartnersEditor } from "../src/components/player-partners-editor";
import { PlayerVideoBoard } from "../src/components/player-video-board";

/*
 * Issue #538 (AC 7): in the app the Player Detail page's parts behind a click load with `next/dynamic` (`lazyParts`), which renders a placeholder until the code arrives.
 * Markup tests have no bundler and render once, so they give the same components eagerly through the same context. Only tests import this file.
 */
export const eagerParts: DetailParts = { PlayerEditModal, PlayerPartnersEditor, PlayerVideoBoard, CvCard, CvAdminSummary, PaymentsCard, ActivityLog, StaffActivity, StaffRecentActivity, GhlDetails };

/** `PlayerDetailView` with every part given eagerly. */
export const EagerPlayerDetailView = ((props: Parameters<typeof PlayerDetailView>[0]) =>
  createElement(DetailPartsContext.Provider, { value: eagerParts }, createElement(PlayerDetailView, props))) as typeof PlayerDetailView;
