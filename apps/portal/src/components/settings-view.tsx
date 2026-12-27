"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { Button, Card, DashboardHeader, SectionCard, SectionCards, ThemeSelector } from "@fxp/design-system";
import type { GhlSyncState } from "@/lib/ghl-write-gate";
import type { WelcomePackVersion } from "@/lib/welcome-pack";
import type { R3Settings } from "@/lib/r3-settings";
import type { PaymentSettings } from "@/server/payment-flow";
import { GhlSyncCard } from "./ghl-sync-card";
import { ContactSyncCronCard } from "./contact-sync-cron-card";
import { CvAiCard } from "./cv-ai-card";
import type { CvAiState } from "@/server/cv-ai-setting";
import { OpportunityVideoCard } from "./opportunity-video-card";
import type { OpportunityVideoState } from "@/server/opportunity-video";
import type { ContactSyncCronState } from "@/server/contact-sync-cron";
import { NotificationSettingsCard } from "./notification-settings-card";
import { PaymentSettingsCard } from "./payment-settings-card";
import { R3SettingsCard } from "./r3-settings-card";
import { SettingsPasswordForm } from "./settings-password-form";
import { SignInSessions } from "./sign-in-sessions";
import { WelcomePackCard } from "./welcome-pack-card";

export type SettingsSectionFlags = { payment: boolean; packs: boolean; ghlSync: boolean; contactSyncCron?: boolean; cvAi?: boolean; opportunityVideo?: boolean; programRules?: boolean };

/** Ordered collapsible section keys visible on Settings for the current viewer's role and environment. */
export function settingsSectionIds(flags: SettingsSectionFlags): string[] {
  return [
    "password",
    ...(flags.payment ? ["payment"] : []),
    ...(flags.programRules ? ["program-rules"] : []),
    ...(flags.packs ? ["welcome-pack"] : []),
    ...(flags.ghlSync ? ["ghl-sync"] : []),
    ...(flags.contactSyncCron ? ["contact-sync-cron"] : []),
    ...(flags.cvAi ? ["cv-ai"] : []),
    ...(flags.opportunityVideo ? ["opportunity-video"] : []),
    "sessions",
  ];
}

/** Default open collapsible sections: Payment settings when visible, otherwise all collapsed. */
export function defaultOpenSections(flags: Pick<SettingsSectionFlags, "payment">): string[] {
  return flags.payment ? ["payment"] : [];
}

/** Computes the next open section list when pressing "Expand all" / "Collapse all". */
export function nextToggleAllSections(current: readonly string[], all: readonly string[]): string[] {
  const allExpanded = all.length > 0 && all.every(id => current.includes(id));
  return allExpanded ? [] : [...all];
}

const DOM_IDS: Record<string, string> = {
  password: "settings-password",
  payment: "settings-payment",
  "program-rules": "settings-program-rules",
  "welcome-pack": "settings-welcome-pack",
  "ghl-sync": "settings-ghl-sync",
  "contact-sync-cron": "settings-contact-sync-cron",
  "cv-ai": "settings-cv-ai",
  "opportunity-video": "settings-opportunity-video",
  sessions: "settings-sessions",
};

/**
 * Settings layout: visible header with Expand/Collapse all, unified Preferences card (Appearance + Notification sounds),
 * role-conditional collapsible SectionCards (Payment settings open by default), and player-only cards in the same centred stack.
 */
export function SettingsView({
  sound,
  payment,
  rules = null,
  approver,
  packs,
  ghlSync,
  contactSyncCron = null,
  cvAi = null,
  opportunityVideo = null,
  guardian,
  privacy,
  note,
  initialOpen,
}: {
  sound: boolean | null;
  payment: PaymentSettings | null;
  /** Issue #592: the R3 settings, for funds reviewers (the same viewers as `payment`). */
  rules?: R3Settings | null;
  approver: boolean;
  packs: WelcomePackVersion[] | null;
  ghlSync: GhlSyncState | null;
  contactSyncCron?: ContactSyncCronState | null;
  /** Issue #817: the AI reading switch, for admins. */
  cvAi?: CvAiState | null;
  /** Issue #825: the video on the Opportunities page, for admins. */
  opportunityVideo?: OpportunityVideoState | null;
  guardian?: ReactNode;
  privacy?: ReactNode;
  /** Issue #605: a line above the sections for a guardian (these settings are their own login's, not the player's). */
  note?: string;
  /** Optional override for initial open sections (used in tests). */
  initialOpen?: string[];
}) {
  const flags: SettingsSectionFlags = { payment: payment !== null, packs: packs !== null, ghlSync: ghlSync !== null, contactSyncCron: contactSyncCron !== null, cvAi: cvAi !== null, opportunityVideo: opportunityVideo !== null, programRules: rules !== null };
  const sectionIds = settingsSectionIds(flags);
  const [open, setOpen] = useState<string[]>(() => initialOpen ?? defaultOpenSections(flags));
  const allExpanded = sectionIds.length > 0 && sectionIds.every(id => open.includes(id));
  const subtitle = payment || packs || ghlSync || contactSyncCron || cvAi || opportunityVideo
    ? "Appearance, security, payments, assets, and sync."
    : "Appearance, security, and account preferences.";

  return (
    <>
      <DashboardHeader
        title="Settings"
        subtitle={subtitle}
        aside={
          <Button
            type="button"
            variant="secondary"
            icon={allExpanded ? "collapse-all" : "expand-all"}
            aria-controls={sectionIds.map(id => DOM_IDS[id]).join(" ")}
            onClick={() => setOpen(current => nextToggleAllSections(current, sectionIds))}
          >
            {allExpanded ? "Collapse all" : "Expand all"}
          </Button>
        }
      />

      <Card className="settings-preferences-card">
        <div className="settings-pref-row">
          <div className="settings-pref-row__main">
            <h2 id="heading-appearance" className="settings-pref-row__title">Appearance</h2>
            <ThemeSelector variant="segmented" labelledBy="heading-appearance" />
          </div>
        </div>
        {sound !== null && <NotificationSettingsCard initialSound={sound} embedded />}
      </Card>

      {guardian}

      {note && <p className="muted settings-guardian-note">{note}</p>}

      <SectionCards className="settings-sections" value={open} onValueChange={setOpen}>
        <SectionCard
          id="settings-password"
          value="password"
          className="settings-password-card"
          title={<span id="change-password-title">Change password</span>}
          description="8–256 characters. Signs out other sessions."
        >
          <SettingsPasswordForm />
        </SectionCard>
        {payment && <PaymentSettingsCard initial={payment} approver={approver} sectionValue="payment" />}
        {rules && <R3SettingsCard initial={rules} approver={approver} sectionValue="program-rules" />}
        {packs && <WelcomePackCard initial={packs} sectionValue="welcome-pack" />}
        {ghlSync && <GhlSyncCard initial={ghlSync} sectionValue="ghl-sync" />}
        {contactSyncCron && <ContactSyncCronCard initial={contactSyncCron} sectionValue="contact-sync-cron" />}
        {cvAi && <CvAiCard initial={cvAi} sectionValue="cv-ai" />}
        {opportunityVideo && <OpportunityVideoCard initial={opportunityVideo} sectionValue="opportunity-video" />}
        {/* Issue #539 (AC 7): the sign-in history is read when the section first opens. */}
        <SignInSessions sectionValue="sessions" open={open.includes("sessions")} />
      </SectionCards>

      {privacy}
    </>
  );
}
