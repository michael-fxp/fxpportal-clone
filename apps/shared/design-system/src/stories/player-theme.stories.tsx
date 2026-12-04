import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { BankAccountTabs, Button, Card, ChoiceGroup, DeadlineCountdown, LockedTile, LockedTiles, JourneyTracker, NextStepCard, PlayerShell, PlayerTabBar, ProgressBar, ProgressRing, SegmentedControl, StatusBadge, StatusDot, StepBar, WaitingCard, WaitingCards } from "@fxp/design-system";

/** Issue #300: the shared pieces of the premium black-and-gold player theme, inside the player frame at 390px. Admin and closer screens do not change. */
const meta = {
  title: "Player/Theme pieces (#300)",
  parameters: { layout: "fullscreen", viewport: { defaultViewport: "mobile2" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 26, 10, 0, 0);
const tabs = <PlayerTabBar tabs={[{ label: "Home", href: "#home", icon: "home", current: true }, { label: "Market", href: "#market", icon: "globe" }, { label: "Profile", href: "#profile", icon: "user" }]} />;
// Issue #368: the one journey tracker, at "CV and footage" with its two sub-steps running at the same time.
const tracker = <JourneyTracker
  steps={[{ id: "payment", title: "Payment", state: "verifying", note: "Verifying", onSelect: () => undefined }, { id: "welcome", title: "Welcome", state: "done", onSelect: () => undefined }, { id: "details", title: "Your details", state: "done", onSelect: () => undefined },
    { id: "work", title: "CV and footage", state: "current", onSelect: () => undefined }, { id: "video", title: "Highlight video", state: "upcoming" }, { id: "live", title: "Live", state: "upcoming" }]}
  subSteps={[{ key: "cv", title: "CV", detail: "3 of 5 sections", state: "current", onSelect: () => undefined }, { key: "footage", title: "Footage", detail: "Clips · 1:24 of 2:00", state: "current", onSelect: () => undefined }]} />;

function Pieces() {
  const [currency, setCurrency] = useState("eur");
  const [passport, setPassport] = useState("eu");
  return (
    <div style={{ maxWidth: 390, margin: "0 auto" }}>{/* ds-allow-hardcode: the 390px phone frame the redesign is checked at */}
      <PlayerShell name="Alex Player" initials="AP" tracker={tracker} tabs={tabs}>
        <Card highlight>
          <p className="ds-eyebrow">Spot held until</p>
          <DeadlineCountdown variant="flip" deadlineMs={NOW + 2 * DAY + 4 * 3_600_000} initialNowMs={NOW} label="Time left" />
          <DeadlineCountdown variant="flip" size="inline" tone="urgent" deadlineMs={NOW + 5 * 3_600_000} initialNowMs={NOW} label="Offer ends in" />
          <DeadlineCountdown variant="units" deadlineMs={NOW + 7 * DAY + 15 * 3_600_000 + 26 * 60_000} initialNowMs={NOW} label="Held for" />
          <DeadlineCountdown variant="units" tone="urgent" deadlineMs={NOW + 15 * 3_600_000 + 26 * 60_000} initialNowMs={NOW} label="Offer ends in" />
          <Button icon="bolt" motion="zap">Secure my spot</Button>
        </Card>
        <Card>
          <p className="ds-eyebrow">What is waiting for you</p>
          <WaitingCards label="What is waiting for you">{[
            <WaitingCard key="cv" icon="file-doc" title="CV & Highlights Reel" line="Goes live to clubs once your CV and video are approved" locked onOpen={() => undefined} />,
            <WaitingCard key="opportunities" icon="opportunities" title="Opportunities" line="23 opportunities in Central Europe and Scandinavia in the last 90 days" locked onOpen={() => undefined} />,
            <WaitingCard key="like-you" icon="trophy" title="Players like you" line="FXP players on your route or at your level. Tap to watch." />,
          ]}</WaitingCards>
        </Card>
        <Card>
          <h2 className="ds-display">Glass card</h2>
          <p>Warm translucent glass with grain, a top sheen and an edge highlight.</p>
          <p><StatusBadge tone="success">Paid in full</StatusBadge> <StatusBadge tone="danger" icon="clock">Closes today</StatusBadge></p>
          <p><StatusDot tone="urgent" /> Deadline in 3 days · <StatusDot tone="positive" /> Live</p>
        </Card>
        <Card>
          <SegmentedControl label="Passport" value={passport} onChange={setPassport} options={[{ value: "eu", label: "EU" }, { value: "non-eu", label: "Non EU" }]} />
          <ChoiceGroup label="Currency" name="currency" value={currency} onChange={setCurrency} options={[{ value: "eur", label: "EUR" }, { value: "gbp", label: "GBP" }, { value: "usd", label: "USD" }]} />
          <BankAccountTabs reference="FXP-0042" accounts={[{ currency: "EUR", primary: true, amounts: ["€1,250.00"], rows: [{ label: "IBAN", value: "DE89 3704 0044 0532 0130 00" }] }, { currency: "GBP", amounts: ["£1,080.00"], rows: [{ label: "Account number", value: "12345678" }] }]} />
        </Card>
        <Card className="ds-story-stack">
          <ProgressRing done={60} total={100} size={120} caption="Window ready" label="Window ready, 60 of 100" />
          <StepBar total={4} current={1} />
          <ProgressBar value={2} max={3} label="Highlights uploaded" />
          <NextStepCard title="Upload your highlights" onSelect={() => undefined} />
        </Card>
        <LockedTiles label="Waiting for you inside">{[
          <LockedTile key="m" icon="globe" title="Market" line="Where clubs are looking" onOpen={() => undefined} />,
          <LockedTile key="o" icon="briefcase" title="Opportunities" line="Trials that fit you" onOpen={() => undefined} />,
        ]}</LockedTiles>
        <div style={{ display: "grid", gap: "var(--space-3)" }}>
          {(["pop:check-circle", "fly:paper-plane", "twinkle:sparkle", "nudge:arrow-circle-right", "nudge:door-open", "spin:refresh", "drop:download", "zap:crown"] as const).map(pair => {
            const [motion, icon] = pair.split(":") as [never, never];
            return <Button key={pair} icon={icon} motion={motion}>{`${motion} ${icon}`}</Button>;
          })}
          <Button disabled>Disabled</Button>
          <Button variant="secondary">Speak to the team</Button>
        </div>
      </PlayerShell>
    </div>
  );
}

export const AllPieces: Story = { name: "All pieces at 390px", render: () => <Pieces /> };

/** Issue #428: EUR paid two ways. The route tabs sit inside the EUR panel under the amount; a player outside the SEPA zone opens on SWIFT. Fictional details only. */
const SEPA_ROWS = [{ label: "Account name", value: "Example Payee Ltd" }, { label: "Bank", value: "Example SEPA Bank" }, { label: "IBAN or account number", value: "NL00 TEST 0000 0000 00" }, { label: "BIC, SWIFT, sort code, routing, BSB or transit", value: "TESTNL00" }];
const SWIFT_ROWS = [{ label: "Account name", value: "Example Payee Ltd" }, { label: "Bank", value: "Example Receiving Bank" }, { label: "IBAN or account number", value: "DK00 TEST 0000 0000 00" }, { label: "BIC, SWIFT, sort code, routing, BSB or transit", value: "TESTDK00" },
  { label: "Intermediary bank", value: "Example Intermediary SA" }, { label: "Intermediary BIC/SWIFT", value: "TESTLU00" }];
const eurRoutes = (route: string) => [{ currency: "EUR", primary: true, amounts: ["€1,250.00"], rows: SEPA_ROWS, route,
  routes: [{ value: "sepa", label: "From the EU (SEPA)", rows: SEPA_ROWS }, { value: "swift", label: "From outside the EU (SWIFT)", rows: SWIFT_ROWS }] }, { currency: "GBP", amounts: ["£1,080.00"], rows: [{ label: "Account number", value: "00000000" }, { label: "Sort code", value: "00-00-00" }] }];
export const EurSepaAndSwift: Story = {
  name: "EUR SEPA and SWIFT tabs (#428)",
  render: () => (
    <PlayerShell name="Alex Player" initials="AP" tabs={tabs}>
      <Card className="ds-story-stack">
        <BankAccountTabs id="story-us" reference="FXP-0042" referenceHelp="Opens on SWIFT (a player outside the SEPA zone)." accounts={eurRoutes("swift")} />
        <BankAccountTabs id="story-ie" reference="FXP-0043" referenceHelp="Opens on SEPA (a player in the SEPA zone)." accounts={eurRoutes("sepa")} />
      </Card>
    </PlayerShell>
  ),
};
