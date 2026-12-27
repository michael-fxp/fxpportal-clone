import type { Meta, StoryObj } from "@storybook/react-vite";
import { ClubCard, ClubHighlight, Icon, PlayerShell, PublicLayout, buttonClass } from "@fxp/design-system";
import type { ClubCardFact, ClubCardTile } from "@fxp/design-system";

/** Issue #384: the player card (trading card, screen 11) in every form it takes, at 375px: Me, the public share page, the Me fallback face and the player shell's hero. */
const meta = {
  title: "Player/Club card (#384)",
  parameters: { layout: "fullscreen", viewport: { defaultViewport: "mobile1" } },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const position = { code: "ST", name: "Striker" };
const facts: ClubCardFact[] = [{ label: "Age", value: "21" }, { label: "Height", value: "185 cm" }, { label: "Preferred foot", value: "Right foot" }, { label: "Nationality", value: "USA" }];
const tiles: ClubCardTile[] = [
  { label: "Now", icon: "t-shirt", title: "College D1", detail: "Amateur" },
  { label: "Target", icon: "target", title: "Semi Pro EU", detail: "Scandinavia", highlight: true },
  { label: "Passport", icon: "globe", title: "Non-EU" },
];
const frame = { maxWidth: 375, margin: "0 auto" }; // ds-allow-hardcode: the 375px phone the card is checked at

export const Me: Story = {
  name: "Me: How clubs see you",
  render: () => (
    <div style={frame}>
      <PlayerShell name="Jordan Hale" card={false}>
        <ClubCard heading="How clubs see you" headerAside={<a href="#membership"><Icon name="membership" size={16} />Membership</a>} nameAs="h1" name="Jordan Hale" position={position} facts={facts} tiles={tiles}
          highlight={<ClubHighlight emptyText="Your highlight video shows here when it is ready" aside={<a href="#contact">Contact via FXP</a>} />}
          actions={<><a className={buttonClass()} href="#cv">Download CV</a><button type="button" className={buttonClass({ variant: "secondary" })}>Share card</button></>} />
      </PlayerShell>
    </div>
  ),
};

export const Public: Story = {
  name: "Public share page: one Contact via FXP",
  render: () => (
    <PublicLayout brandLabel="Player card" brandHref="#" playerTheme>
      <div style={{ ...frame, width: "100%" }}>
        <ClubCard heading="Player card" nameAs="h1" name="Jordan Hale" position={position} facts={facts} tiles={tiles}
          highlight={<ClubHighlight emptyText="No highlight video yet" />} actions={<a className={buttonClass()} href="#contact"><Icon name="whatsapp" size={18} />Contact via FXP</a>} />
      </div>
    </PublicLayout>
  ),
};

export const Face: Story = {
  name: "Me fallback: the card face only",
  render: () => (
    <div style={frame}>
      <PlayerShell name="Jordan Hale" card={false}>
        <ClubCard face heading="How clubs see you" nameAs="h1" name="Jordan Hale" position={position} facts={[{ label: "Age", value: "21" }, { label: "Nationality", value: "USA" }]} />
      </PlayerShell>
    </div>
  ),
};

export const ShellHero: Story = {
  name: "Player shell hero: the card face",
  render: () => (
    <div style={frame}>
      <PlayerShell name="Jordan Hale" position={position} countries={[{ code: "US", name: "USA" }]}><p>Page body</p></PlayerShell>
    </div>
  ),
};
